// Workaegis — webhook do Google Chat.
// Recebe eventos do Google Chat app (modelo "HTTP endpoint URL", NÃO add-on),
// valida o JWT Bearer assinado pelo Google (issuer chat@system.gserviceaccount.com,
// audience = a URL deste endpoint) e cria tarefas no Workaegis.
//
// Fluxos:
//  - Mensagem/menção com texto (+ print anexado) → cria task no sistema
//    'triagem' da org; baixa o anexo via Chat Media API e sobe no Storage.
//  - Slash command /task (commandId=1) → abre um dialog com dropdown de
//    sistemas, título e descrição.
//  - Submit do dialog → cria task no sistema escolhido.
//
// O solicitante do Chat quase nunca é usuário do app: a task é atribuída ao
// owner da org e o email do solicitante fica registrado no prompt.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// audience esperado no JWT do Google = a URL pública desta função
const ENDPOINT_URL = Deno.env.get("GCHAT_ENDPOINT_URL") ??
  "https://udljbavgkwtikshrejei.supabase.co/functions/v1/gchat-webhook";
// Org de destino das tarefas. Sem hardcode: configurável por GCHAT_ORG_ID ou
// GCHAT_ORG_SLUG. Se nenhum for setado e existir exatamente UMA org, usa ela.
const ORG_ID = Deno.env.get("GCHAT_ORG_ID") ?? "";
const ORG_SLUG = Deno.env.get("GCHAT_ORG_SLUG") ?? "";
const SA_KEY_RAW = Deno.env.get("GCHAT_SA_KEY") ?? "";
const BUCKET = "task-attachments";

const CHAT_ISSUER = "chat@system.gserviceaccount.com";
const JWK_URL = `https://www.googleapis.com/service_accounts/v1/jwk/${CHAT_ISSUER}`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function admin() {
  return createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ---------- base64url helpers ----------
function b64urlToBytes(part: string): Uint8Array {
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/")
    .padEnd(Math.ceil(part.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJwtPart(part: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
}

function bytesToB64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function strToB64url(str: string): string {
  return bytesToB64url(new TextEncoder().encode(str));
}

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

// ---------- verificação do JWT de entrada (Google) ----------
let jwkCache: { keys: Record<string, unknown>[]; fetchedAt: number } | null = null;

async function googleJwks(): Promise<Record<string, unknown>[]> {
  if (jwkCache && Date.now() - jwkCache.fetchedAt < 60 * 60 * 1000) {
    return jwkCache.keys;
  }
  const res = await fetch(JWK_URL);
  const data = await res.json();
  jwkCache = { keys: data.keys ?? [], fetchedAt: Date.now() };
  return jwkCache.keys;
}

async function verifyGoogleJwt(token: string, audience: string) {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) throw new Error("malformed_token");
  const header = decodeJwtPart(h) as { kid?: string; alg?: string };
  if (header.alg !== "RS256") throw new Error("bad_alg");

  const jwks = await googleJwks();
  const jwk = jwks.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error("kid_not_found");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk as JsonWebKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error("bad_signature");

  const payload = decodeJwtPart(p) as { iss?: string; aud?: string; exp?: number };
  if (payload.iss !== CHAT_ISSUER) throw new Error("bad_issuer");
  if (payload.aud !== audience) throw new Error("bad_audience");
  if (!payload.exp || payload.exp * 1000 < Date.now()) throw new Error("expired");
  return payload;
}

// ---------- access token da service account (p/ baixar anexo) ----------
let tokenCache: { token: string; exp: number } | null = null;

async function saAccessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp - 60_000 > Date.now()) return tokenCache.token;
  if (!SA_KEY_RAW) throw new Error("missing_GCHAT_SA_KEY");
  const sa = JSON.parse(SA_KEY_RAW) as {
    client_email: string;
    private_key: string;
    token_uri?: string;
  };
  const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/chat.bot",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${strToB64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${strToB64url(JSON.stringify(claim))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)),
  );
  const assertion = `${unsigned}.${bytesToB64url(sig)}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("token_exchange_failed");
  tokenCache = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return tokenCache.token;
}

// ---------- org / sistema / task ----------
async function resolveOrg(sb: ReturnType<typeof admin>) {
  let org: { id: string } | null = null;
  if (ORG_ID) {
    org = (await sb.from("orgs").select("id").eq("id", ORG_ID).maybeSingle()).data;
  } else if (ORG_SLUG) {
    org = (await sb.from("orgs").select("id").eq("slug", ORG_SLUG).maybeSingle()).data;
  } else {
    // sem configuração: só resolve se existir exatamente uma org
    const { data: all } = await sb.from("orgs").select("id")
      .order("created_at", { ascending: true }).limit(2);
    if (!all || all.length === 0) throw new Error("no_org");
    if (all.length > 1) throw new Error("multiple_orgs_configure_GCHAT_ORG_ID");
    org = all[0];
  }
  if (!org) throw new Error("org_not_found");
  const { data: owner } = await sb.from("org_members")
    .select("user_id").eq("org_id", org.id).eq("role", "owner")
    .order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (!owner) throw new Error("owner_not_found");
  return { orgId: org.id as string, ownerId: owner.user_id as string };
}

async function listSystems(sb: ReturnType<typeof admin>, orgId: string) {
  const { data } = await sb.from("systems").select("id, name").eq("org_id", orgId).order("name");
  return (data ?? []) as { id: string; name: string }[];
}

async function ensureTriageSystem(sb: ReturnType<typeof admin>, orgId: string, ownerId: string) {
  const { data: existing } = await sb.from("systems")
    .select("id").eq("org_id", orgId).eq("slug", "triagem").maybeSingle();
  if (existing) return existing.id as string;
  const { data: created, error } = await sb.from("systems").insert({
    org_id: orgId,
    user_id: ownerId,
    name: "Triagem",
    slug: "triagem",
    description: "Tarefas recebidas via Google Chat, aguardando classificação de sistema.",
  }).select("id").single();
  if (error) throw error;
  return created.id as string;
}

async function createTask(sb: ReturnType<typeof admin>, args: {
  orgId: string; ownerId: string; systemId: string;
  title: string; body: string; requester: string;
}) {
  const prompt = `Solicitado por ${args.requester} via Google Chat.\n\n${args.body}`;
  const { data, error } = await sb.from("tasks").insert({
    org_id: args.orgId,
    user_id: args.ownerId,
    system_id: args.systemId,
    title: args.title.slice(0, 200),
    prompt,
  }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

// deno-lint-ignore no-explicit-any
async function attachPrints(sb: ReturnType<typeof admin>, args: {
  orgId: string; ownerId: string; taskId: string; attachments: any[];
}) {
  let token: string;
  try {
    token = await saAccessToken();
  } catch (_e) {
    return; // sem SA key configurada: cria a task mesmo assim, sem o print
  }
  for (const att of args.attachments) {
    const resourceName = att?.attachmentDataRef?.resourceName;
    if (att?.source !== "UPLOADED_CONTENT" || !resourceName) continue; // ignora Drive
    const res = await fetch(
      `https://chat.googleapis.com/v1/media/${resourceName}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) continue;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const fileName = (att.contentName as string) || "print.png";
    const path = `${args.orgId}/${args.taskId}/${fileName}`;
    const up = await sb.storage.from(BUCKET).upload(path, bytes, {
      upsert: true,
      contentType: (att.contentType as string) || "application/octet-stream",
    });
    if (up.error) continue;
    await sb.from("task_attachments").insert({
      task_id: args.taskId,
      org_id: args.orgId,
      user_id: args.ownerId,
      file_name: fileName,
      storage_path: path,
      mime_type: (att.contentType as string) ?? null,
      size_bytes: bytes.length,
    });
  }
}

// ---------- respostas de dialog (Card v2) ----------
function taskDialog(systems: { id: string; name: string }[]) {
  return {
    actionResponse: {
      type: "DIALOG",
      dialogAction: {
        dialog: {
          body: {
            sections: [{
              widgets: [
                { textInput: { name: "title", label: "Título" } },
                {
                  selectionInput: {
                    name: "system_id",
                    label: "Sistema",
                    type: "DROPDOWN",
                    items: systems.map((s) => ({ text: s.name, value: s.id, selected: false })),
                  },
                },
                { textInput: { name: "description", label: "Descrição", type: "MULTIPLE_LINE" } },
              ],
            }],
            fixedFooter: {
              primaryButton: {
                text: "Criar tarefa",
                onClick: { action: { function: "submit_task" } },
              },
            },
          },
        },
      },
    },
  };
}

function dialogStatus(code: "OK" | "INVALID_ARGUMENT", message: string) {
  return {
    actionResponse: {
      type: "DIALOG",
      dialogAction: { actionStatus: { statusCode: code, userFacingMessage: message } },
    },
  };
}

// ---------- handler ----------
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  try {
    await verifyGoogleJwt(token, ENDPOINT_URL);
  } catch (e) {
    return json({ error: "unauthorized", detail: String(e) }, 401);
  }

  // deno-lint-ignore no-explicit-any
  const event: any = await req.json().catch(() => ({}));
  const sb = admin();

  let orgId: string, ownerId: string;
  try {
    ({ orgId, ownerId } = await resolveOrg(sb));
  } catch (e) {
    return json({ text: `Configuração pendente: ${String(e)}` });
  }

  // submit do dialog do /task
  if (event.type === "CARD_CLICKED" && event.dialogEventType === "SUBMIT_DIALOG") {
    const inputs = event.common?.formInputs ?? {};
    const systemId = inputs.system_id?.stringInputs?.value?.[0];
    const title = inputs.title?.stringInputs?.value?.[0] || "Tarefa via Chat";
    const description = inputs.description?.stringInputs?.value?.[0] || "";
    if (!systemId) return json(dialogStatus("INVALID_ARGUMENT", "Selecione um sistema."));
    await createTask(sb, {
      orgId, ownerId, systemId, title,
      body: description || title,
      requester: event.user?.email || "desconhecido",
    });
    return json(dialogStatus("OK", `Tarefa criada: ${title}`));
  }

  if (event.type === "MESSAGE") {
    const msg = event.message ?? {};
    const cmdId = String(msg.slashCommand?.commandId ?? "");
    const isTaskCmd = cmdId === "1" ||
      (msg.annotations ?? []).some((a: { type?: string; slashCommand?: { commandId?: unknown } }) =>
        a.type === "SLASH_COMMAND" && String(a.slashCommand?.commandId ?? "") === "1");

    if (isTaskCmd) {
      const systems = await listSystems(sb, orgId);
      return json(taskDialog(systems));
    }

    // mensagem comum → sistema 'triagem'
    const text = String(msg.argumentText ?? msg.text ?? "").trim();
    const attachments = msg.attachment ?? [];
    if (!text && attachments.length === 0) {
      return json({
        text: "Me manda o que precisa (texto + print) que eu crio a tarefa, ou use */task* pra escolher o sistema.",
      });
    }
    const systemId = await ensureTriageSystem(sb, orgId, ownerId);
    const title = (text.split("\n")[0] || "Tarefa via Chat").slice(0, 120);
    const taskId = await createTask(sb, {
      orgId, ownerId, systemId, title,
      body: text || "(sem descrição)",
      requester: msg.sender?.email || "desconhecido",
    });
    if (attachments.length) {
      await attachPrints(sb, { orgId, ownerId, taskId, attachments });
    }
    return json({
      text: `✅ Tarefa criada em *Triagem*: \`${title}\`.${attachments.length ? " Print anexado." : ""} Um admin vai classificar o sistema.`,
    });
  }

  if (event.type === "ADDED_TO_SPACE") {
    return json({
      text: "Opa! Me mencione com o que precisa (pode mandar print) que eu crio uma tarefa no Workaegis. Ou use */task* pra escolher o sistema.",
    });
  }

  return json({}); // demais eventos: ignora
});

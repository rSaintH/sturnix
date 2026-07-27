// Workaegis — verificação de posse de domínio por email (Resend).
//
// Fluxo:
//   1. Admin cadastra o domínio na tela da org (INSERT direto em `org_domains`,
//      protegido por RLS + trigger; nasce sempre não verificado).
//   2. Admin chama { action: "send_challenge" } escolhendo uma caixa de FUNÇÃO
//      do próprio domínio (postmaster@, admin@, ...). Só esse conjunto fixo é
//      aceito: um email qualquer do domínio permitiria a qualquer funcionário
//      reivindicar o domínio inteiro da empresa.
//   3. Quem recebe clica no link -> GET /verify?token=... -> marca verificado.
//      Um domínio verificado é exclusivo de uma org (índice único parcial).
//
// Só esta função (service role) escreve `verified_at` e o hash do desafio.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "";
const SITE_ORIGIN = Deno.env.get("SITE_ORIGIN") ?? "";

// RFC 2142 + praxe de validação de domínio por email (CA/Browser Forum).
const ROLE_MAILBOXES = ["admin", "administrator", "hostmaster", "postmaster", "webmaster"];
const CHALLENGE_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};

function sb() {
  return createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string,
  );
}

function htmlPage(title: string, body: string, status = 200) {
  const back = SITE_ORIGIN
    ? `<p><a href="${escapeHtml(SITE_ORIGIN)}">Abrir o Workaegis</a></p>`
    : "";
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:480px;padding:2rem;text-align:center}a{color:#8ab4f8}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${body}</p>${back}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function requireOrgAdmin(db: ReturnType<typeof sb>, req: Request, orgId: string) {
  const accessToken = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!accessToken) return null;
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return null;
  const { data: membership } = await db
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (!membership || (membership.role !== "admin" && membership.role !== "owner")) return null;
  return authData.user;
}

async function sendEmail(to: string, subject: string, html: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: RESEND_FROM, to: [to], subject, html }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`resend_error: ${response.status} ${detail.slice(0, 300)}`);
  }
}

// POST { action: "send_challenge", org_id, domain_id, mailbox }
async function sendChallenge(req: Request) {
  if (!RESEND_API_KEY || !RESEND_FROM) return json({ error: "resend_not_configured" }, 503);

  let body: { org_id?: string; domain_id?: string; mailbox?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id || !body.domain_id) return json({ error: "org_id_and_domain_id_required" }, 400);

  const mailbox = (body.mailbox ?? "postmaster").toLowerCase().trim();
  if (!ROLE_MAILBOXES.includes(mailbox)) return json({ error: "mailbox_not_allowed" }, 400);

  const db = sb();
  const user = await requireOrgAdmin(db, req, body.org_id);
  if (!user) return json({ error: "forbidden" }, 403);

  const { data: row } = await db
    .from("org_domains")
    .select("id, org_id, domain, verified_at, challenge_sent_at")
    .eq("id", body.domain_id)
    .eq("org_id", body.org_id)
    .maybeSingle();
  if (!row) return json({ error: "domain_not_found" }, 404);
  if (row.verified_at) return json({ error: "already_verified" }, 409);

  // Domínio já verificado por outra org não pode nem receber desafio.
  const { data: taken } = await db
    .from("org_domains")
    .select("org_id")
    .eq("domain", row.domain)
    .not("verified_at", "is", null)
    .maybeSingle();
  if (taken) return json({ error: "domain_taken_by_another_org" }, 409);

  if (
    row.challenge_sent_at &&
    Date.now() - new Date(row.challenge_sent_at).getTime() < RESEND_COOLDOWN_MS
  ) {
    return json({ error: "challenge_recently_sent" }, 429);
  }

  const token = randomToken();
  const target = `${mailbox}@${row.domain}`;
  const link = `${SUPABASE_URL}/functions/v1/org-domain/verify?token=${token}`;
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  const { data: org } = await db.from("orgs").select("name").eq("id", row.org_id).maybeSingle();
  const orgName = org?.name ?? "uma organização";

  const { error: updateError } = await db
    .from("org_domains")
    .update({
      challenge_email: target,
      challenge_token_hash: await sha256Hex(token),
      challenge_sent_at: new Date().toISOString(),
      challenge_expires_at: expiresAt.toISOString(),
    })
    .eq("id", row.id);
  if (updateError) return json({ error: updateError.message }, 500);

  try {
    await sendEmail(
      target,
      `Verificação do domínio ${row.domain} no Workaegis`,
      `<p><strong>${escapeHtml(orgName)}</strong> pediu para verificar a posse do domínio
       <strong>${escapeHtml(row.domain)}</strong> no Workaegis.</p>
       <p>Pedido feito por ${escapeHtml(user.email ?? "um administrador")}.</p>
       <p>Confirmar a posse permite que a organização restrinja convites a este domínio e,
       se ativar a opção, que contas com email verificado <em>@${escapeHtml(row.domain)}</em>
       entrem automaticamente nela.</p>
       <p><a href="${link}">Confirmar posse de ${escapeHtml(row.domain)}</a></p>
       <p>O link expira em 24 horas. Se você não reconhece este pedido, ignore este email —
       nada acontece sem o clique.</p>`,
    );
  } catch (error) {
    // Não deixa desafio pendente se o envio falhou.
    await db
      .from("org_domains")
      .update({
        challenge_token_hash: null,
        challenge_sent_at: null,
        challenge_expires_at: null,
      })
      .eq("id", row.id);
    return json({ error: String(error) }, 502);
  }

  return json({ sent_to: target, expires_at: expiresAt.toISOString() });
}

// GET /verify?token=...
async function verify(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!token) return htmlPage("Link inválido", "Token ausente.", 400);

  const db = sb();
  const { data: row } = await db
    .from("org_domains")
    .select("id, org_id, domain, verified_at, challenge_email, challenge_expires_at")
    .eq("challenge_token_hash", await sha256Hex(token))
    .maybeSingle();

  if (!row) return htmlPage("Link inválido", "Este link de verificação não existe mais.", 404);
  if (row.verified_at)
    return htmlPage("Domínio já verificado", `${escapeHtml(row.domain)} já está confirmado.`);
  if (!row.challenge_expires_at || new Date(row.challenge_expires_at).getTime() < Date.now()) {
    return htmlPage(
      "Link expirado",
      "Peça um novo email de verificação na tela da organização.",
      410,
    );
  }

  const { error } = await db
    .from("org_domains")
    .update({
      verified_at: new Date().toISOString(),
      verified_email: row.challenge_email,
      challenge_token_hash: null,
      challenge_expires_at: null,
    })
    .eq("id", row.id)
    .is("verified_at", null);

  if (error) {
    // 23505 = índice único parcial: outra org verificou este domínio antes.
    if (error.code === "23505") {
      return htmlPage(
        "Domínio indisponível",
        "Este domínio já foi verificado por outra organização.",
        409,
      );
    }
    return htmlPage("Falha na verificação", escapeHtml(error.message), 500);
  }

  return htmlPage(
    "Domínio verificado",
    `Posse de <strong>${escapeHtml(row.domain)}</strong> confirmada.`,
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/verify")) return verify(req);

  if (req.method === "POST") {
    const clone = req.clone();
    let action = "";
    try {
      action = ((await clone.json()) as { action?: string }).action ?? "";
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (action === "send_challenge") return sendChallenge(req);
    return json({ error: "unknown_action" }, 400);
  }

  return json({ error: "not_found" }, 404);
});

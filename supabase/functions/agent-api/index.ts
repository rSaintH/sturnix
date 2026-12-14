// Sturnix — API pública para agentes de IA.
// Autenticação via header X-API-Key. Todas as queries usam service role
// mas SEMPRE são filtradas por org_id resolvido a partir da chave.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import jwt from "npm:jsonwebtoken@9.0.2";
import { claudeRef, sturnixMd } from "../_shared/sturnix-templates.ts";
import { sendTaskCompletionNotification } from "../_shared/task-notifications.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "task-attachments";
const API_BASE = (Deno.env.get("PUBLIC_API_BASE") ?? "https://sturnix.run/api").replace(/\/+$/, "");
const SITE_ORIGIN = (Deno.env.get("SITE_ORIGIN") ?? "https://sturnix.run").replace(/\/+$/, "");
const TRUSTED_KEYS_FILE = "sturnix.trusted-keys.json";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-api-key, X-API-Key",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

const TITLE_MAX = 200;
const PROMPT_MAX = 100_000;
const PRIORITY_MAX = 10;
// "Not started yet": the only states an agent may delete a task from.
const DELETABLE_STATUSES = ["awaiting_approval", "pending"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function admin() {
  return createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const githubHeaders = (token?: string) => ({
  Accept: "application/vnd.github+json",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  "User-Agent": "Sturnix",
  "X-GitHub-Api-Version": "2022-11-28",
});

type TrustedKeysDocument = {
  version?: number;
  keys?: Array<{ key_id?: string; public_key?: string }>;
  untrusted?: string[];
};

async function githubAppJwt(sb: ReturnType<typeof admin>) {
  const [{ data: app }, { data: secrets }] = await Promise.all([
    sb.from("github_app").select("app_id").eq("id", 1).maybeSingle(),
    sb.from("github_app_secrets").select("pem").eq("id", 1).maybeSingle(),
  ]);
  if (!app?.app_id || !secrets?.pem) return null;
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign({ iat: now - 60, exp: now + 9 * 60 }, secrets.pem, {
    algorithm: "RS256",
    issuer: String(app.app_id),
  });
}

async function installationToken(appJwt: string, installationId: number) {
  const response = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    { method: "POST", headers: githubHeaders(appJwt) },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { token?: string };
  return body.token ?? null;
}

// Loads the trust anchor from the repository default branch. A queue key can
// never supply or update this data: only an authenticated developer sync can
// change what the server accepts before releasing a task prompt.
async function trustedKeysFromDefaultBranch(
  sb: ReturnType<typeof admin>,
  orgId: string,
  repo: string | null,
): Promise<{ doc?: TrustedKeysDocument; reason?: string }> {
  const [owner, repository, ...extra] = String(repo ?? "").split("/");
  if (!owner || !repository || extra.length) return { reason: "repository_not_configured" };
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
  const { data: installations } = await sb
    .from("github_installations")
    .select("installation_id")
    .eq("org_id", orgId)
    .order("installed_at");

  let token: string | undefined;
  const appJwt = await githubAppJwt(sb);
  if (appJwt) {
    for (const installation of installations ?? []) {
      const candidate = await installationToken(appJwt, installation.installation_id as number);
      if (!candidate) continue;
      const probe = await fetch(base, { headers: githubHeaders(candidate) });
      if (probe.ok) {
        token = candidate;
        break;
      }
    }
  }

  // Public repositories can still be verified without an installation.
  const repoResponse = await fetch(base, { headers: githubHeaders(token) });
  if (!repoResponse.ok) return { reason: "repository_not_accessible" };
  const repoInfo = (await repoResponse.json()) as { default_branch?: string };
  if (!repoInfo.default_branch) return { reason: "default_branch_not_found" };

  const fileResponse = await fetch(
    `${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}?ref=${encodeURIComponent(repoInfo.default_branch)}`,
    { headers: githubHeaders(token) },
  );
  if (!fileResponse.ok) {
    return {
      reason:
        fileResponse.status === 404 ? "trusted_keys_not_approved" : "trusted_keys_not_accessible",
    };
  }
  const file = (await fileResponse.json()) as { content?: string };
  try {
    const raw = new TextDecoder().decode(b64ToBytes(String(file.content ?? "").replace(/\s/g, "")));
    const doc = JSON.parse(raw) as TrustedKeysDocument;
    if (doc.version !== 1 || !Array.isArray(doc.keys) || !Array.isArray(doc.untrusted)) {
      return { reason: "trusted_keys_invalid" };
    }
    return { doc };
  } catch {
    return { reason: "trusted_keys_invalid" };
  }
}

// Payload canônico — DEVE bater byte a byte com src/lib/signing.ts e o CLI.
function canonicalPayload(fields: {
  org_id: string;
  system_id: string;
  title: string;
  nonce: string;
  prompt: string;
}): string {
  return JSON.stringify([
    "sturnix-task-v1",
    fields.org_id,
    fields.system_id,
    fields.title,
    fields.nonce,
    fields.prompt,
  ]);
}

async function verifyEd25519(spkiB64: string, payload: string, sigB64: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      b64ToBytes(spkiB64),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      b64ToBytes(sigB64),
      new TextEncoder().encode(payload),
    );
  } catch {
    return false;
  }
}

// Verificação de assinatura no servidor contra o pin aprovado na branch padrão
// e, como defesa em profundidade, contra o estado atual da chave na organização:
// - sem assinatura: recusa só se o system exige assinado;
// - com assinatura: a pública precisa estar no arquivo aprovado pelo dev,
//   registrada, não revogada/comprometida, e a assinatura precisa bater.
// Retorna { ok } ou { ok:false, reason }.
async function verifyTaskSignatureServer(
  sb: ReturnType<typeof admin>,
  orgId: string,
  task: {
    org_id: string;
    system_id: string;
    title: string;
    prompt: string;
    prompt_sig: string | null;
    signer_key_id: string | null;
    sig_nonce: string | null;
    require_signed: boolean;
    repo: string | null;
  },
): Promise<{ ok: boolean; reason?: string }> {
  if (!task.prompt_sig || !task.signer_key_id || !task.sig_nonce) {
    if (task.require_signed) return { ok: false, reason: "signature_required" };
    return { ok: true };
  }
  const trusted = await trustedKeysFromDefaultBranch(sb, orgId, task.repo);
  if (!trusted.doc) {
    return { ok: false, reason: trusted.reason ?? "trusted_keys_developer_action_required" };
  }
  if (trusted.doc.untrusted?.includes(task.signer_key_id)) {
    return { ok: false, reason: "untrusted_signer" };
  }
  const pinned = trusted.doc.keys?.find((key) => key.key_id === task.signer_key_id);
  if (!pinned?.public_key) return { ok: false, reason: "signer_not_approved_in_repository" };

  // The same key must still be active and owned by a current organization member.
  const { data: keyRow } = await sb
    .from("user_signing_keys")
    .select("public_key, user_id")
    .eq("key_id", task.signer_key_id)
    .is("revoked_at", null)
    .is("compromised_at", null)
    .maybeSingle();
  if (!keyRow?.public_key || keyRow.public_key !== pinned.public_key) {
    return { ok: false, reason: "untrusted_signer" };
  }
  // O dono da chave tem que ser membro da org da task.
  const { data: member } = await sb
    .from("org_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("user_id", keyRow.user_id as string)
    .maybeSingle();
  if (!member) return { ok: false, reason: "untrusted_signer" };
  const payload = canonicalPayload({
    org_id: task.org_id,
    system_id: task.system_id,
    title: task.title,
    nonce: task.sig_nonce,
    prompt: task.prompt,
  });
  const good = await verifyEd25519(pinned.public_key, payload, task.prompt_sig);
  return good ? { ok: true } : { ok: false, reason: "invalid_signature" };
}

async function resolveUserFromKey(req: Request) {
  const key = req.headers.get("x-api-key") || req.headers.get("X-API-Key");
  if (!key) return { error: json({ error: "missing_api_key" }, 401) };
  const hash = await sha256Hex(key);
  const sb = admin();
  const { data, error } = await sb
    .from("api_keys")
    .select("id, user_id, org_id, revoked")
    .eq("key_hash", hash)
    .maybeSingle();
  if (error || !data || data.revoked) {
    return { error: json({ error: "invalid_api_key" }, 401) };
  }
  await sb.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return {
    userId: data.user_id as string,
    orgId: data.org_id as string,
    keyId: data.id as string,
    sb,
  };
}

// Distingue 404 (task não existe / não é da org) de 409 (estado inválido).
async function taskStateError(
  sb: ReturnType<typeof admin>,
  taskId: string,
  orgId: string,
  conflictError: string,
) {
  const { data } = await sb
    .from("tasks")
    .select("id")
    .eq("id", taskId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!data) return json({ error: "not_found" }, 404);
  return json({ error: conflictError }, 409);
}

// Email do criador da task (provenance) — service role lê auth.users.
async function emailForUser(sb: ReturnType<typeof admin>, userId: string | null | undefined) {
  if (!userId) return null;
  const { data } = await sb.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

async function attachmentsFor(sb: ReturnType<typeof admin>, taskId: string, orgId: string) {
  const { data: rows } = await sb
    .from("task_attachments")
    .select("id, file_name, storage_path, mime_type, size_bytes, kind")
    .eq("task_id", taskId)
    .eq("org_id", orgId);
  if (!rows) return [];
  return await Promise.all(
    rows.map(
      async (r: {
        id: string;
        file_name: string;
        storage_path: string;
        mime_type: string | null;
        size_bytes: number | null;
        kind: string;
      }) => {
        const { data: signed } = await sb.storage
          .from(BUCKET)
          .createSignedUrl(r.storage_path, 60 * 60);
        return {
          id: r.id,
          file_name: r.file_name,
          mime_type: r.mime_type,
          size_bytes: r.size_bytes,
          kind: r.kind,
          signed_url: signed?.signedUrl ?? null,
        };
      },
    ),
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const url = new URL(req.url);
  // Strip both /agent-api and /functions/v1/agent-api prefixes.
  let path = url.pathname.replace(/^\/functions\/v1/, "");
  path = path.replace(/^\/agent-api/, "") || "/";

  const auth = await resolveUserFromKey(req);
  if ("error" in auth) return auth.error;
  const { userId, orgId, keyId, sb } = auth;

  try {
    // GET /whoami — identity bound to the API key. The CLI uses this to build
    // its global keyring without trusting labels supplied by the user.
    if (req.method === "GET" && path === "/whoami") {
      const { data: org, error } = await sb
        .from("orgs")
        .select("id, name, slug")
        .eq("id", orgId)
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (!org) return json({ error: "organization_not_found" }, 404);
      return json({
        organization: org,
        api_key: { id: keyId },
      });
    }

    // GET /systems
    if (req.method === "GET" && path === "/systems") {
      const { data: systems, error } = await sb
        .from("systems")
        .select("id, name, slug, description")
        .eq("org_id", orgId)
        .order("created_at", { ascending: true });
      if (error) return json({ error: error.message }, 500);
      const withCounts = [] as Array<Record<string, unknown>>;
      for (const s of systems ?? []) {
        const { count } = await sb
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .eq("system_id", s.id)
          .eq("org_id", orgId)
          .eq("status", "pending");
        withCounts.push({ ...s, pending_tasks: count ?? 0 });
      }
      return json({ systems: withCounts });
    }

    // GET /setup-template?system=<slug>
    // Used by the `sturnix init` CLI. Returns the files to write into the repo,
    // with API_BASE already filled in. project_config=v2 opts into config stored
    // outside the docs; older published CLIs keep receiving their legacy template.
    if (req.method === "GET" && path === "/setup-template") {
      const slugParam = url.searchParams.get("system");
      const projectConfigV2 = url.searchParams.get("project_config") === "v2";
      let system: {
        slug: string;
        name: string;
        repo: string | null;
        require_pr: boolean;
      } | null = null;
      if (slugParam) {
        const { data } = await sb
          .from("systems")
          .select("slug, name, repo, require_pr")
          .eq("org_id", orgId)
          .eq("slug", slugParam)
          .maybeSingle();
        system = data ?? null;
      }
      return json({
        api_base: API_BASE,
        system,
        system_matched: !!system,
        files: {
          "docs/STURNIX.md": sturnixMd({
            apiBase: API_BASE,
            systemSlug: system?.slug,
            projectConfig: projectConfigV2,
          }),
          claude_ref: claudeRef(),
        },
      });
    }

    // GET /tasks
    if (req.method === "GET" && path === "/tasks") {
      const status = url.searchParams.get("status") ?? "pending";
      const systemSlug = url.searchParams.get("system");
      let query = sb
        .from("tasks")
        .select(
          "id, status, priority, created_at, system_id, prompt_sig, systems!inner(slug, require_signed_task)",
        )
        .eq("org_id", orgId)
        .eq("status", status)
        .order("priority", { ascending: false })
        .order("created_at", { ascending: true });
      if (systemSlug) query = query.eq("systems.slug", systemSlug);
      const { data, error } = await query;
      if (error) return json({ error: error.message }, 500);
      const tasks = [] as Array<Record<string, unknown>>;
      for (const t of data ?? []) {
        const { count } = await sb
          .from("task_attachments")
          .select("id", { count: "exact", head: true })
          .eq("task_id", t.id)
          .eq("org_id", orgId);
        const sys = (
          t as {
            systems?: { slug?: string; require_signed_task?: boolean };
          }
        ).systems;
        tasks.push({
          id: t.id,
          status: t.status,
          priority: t.priority,
          system_slug: sys?.slug ?? null,
          created_at: t.created_at,
          has_attachments: (count ?? 0) > 0,
          is_signed: !!t.prompt_sig,
          requires_signed_task: sys?.require_signed_task === true,
        });
      }
      return json({ tasks });
    }

    // POST /tasks — an agent creates a task. Body: { system, title, prompt,
    // priority? }. The task is owned by the key's user, tagged with the key
    // (created_by_api_key_id) and is ALWAYS born awaiting_approval (DB trigger):
    // a human reviews it, signs and approves it in the UI before any agent can
    // claim it. The response never echoes title/prompt.
    if (req.method === "POST" && path === "/tasks") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") return json({ error: "invalid_json" }, 400);
      const systemSlug = String(body.system ?? "").trim();
      const title = String(body.title ?? "").trim();
      const prompt = String(body.prompt ?? "").trim();
      const priority = body.priority == null ? 0 : Number(body.priority);
      if (!systemSlug) return json({ error: "system_required" }, 400);
      if (!title) return json({ error: "title_required" }, 400);
      if (title.length > TITLE_MAX) {
        return json({ error: "title_too_long", max_length: TITLE_MAX }, 400);
      }
      if (!prompt) return json({ error: "prompt_required" }, 400);
      if (prompt.length > PROMPT_MAX) {
        return json({ error: "prompt_too_long", max_length: PROMPT_MAX }, 400);
      }
      if (!Number.isInteger(priority) || priority < 0 || priority > PRIORITY_MAX) {
        return json({ error: "invalid_priority", min: 0, max: PRIORITY_MAX }, 400);
      }

      const { data: system, error: sysErr } = await sb
        .from("systems")
        .select("id, slug, require_signed_task")
        .eq("org_id", orgId)
        .eq("slug", systemSlug)
        .maybeSingle();
      if (sysErr) return json({ error: sysErr.message }, 500);
      if (!system) return json({ error: "system_not_found" }, 404);

      const { data: created, error: insErr } = await sb
        .from("tasks")
        .insert({
          org_id: orgId,
          system_id: system.id,
          user_id: userId,
          title,
          prompt,
          priority,
          created_by_api_key_id: keyId,
        })
        .select("id, status, priority, created_at")
        .single();
      if (insErr) return json({ error: insErr.message }, 500);

      // Fail closed: if the approval gate is missing (migration not applied),
      // remove the task before any agent can claim it.
      if (created.status !== "awaiting_approval") {
        await sb.from("tasks").delete().eq("id", created.id).eq("org_id", orgId);
        return json({ error: "approval_gate_unavailable" }, 500);
      }

      await sb.from("task_events").insert({
        task_id: created.id,
        event: "created_by_agent",
        detail: { api_key_id: keyId },
      });

      return json(
        {
          task: {
            id: created.id,
            status: created.status,
            priority: created.priority,
            system_slug: system.slug,
            created_at: created.created_at,
            requires_signed_task: system.require_signed_task === true,
            review_url: `${SITE_ORIGIN}/task/${created.id}`,
          },
        },
        201,
      );
    }

    // Task-specific routes
    const taskMatch = path.match(/^\/tasks\/([0-9a-f-]{36})(\/[a-z-]+)?$/i);
    if (taskMatch) {
      const taskId = taskMatch[1];
      const action = taskMatch[2] ?? "";

      // GET /tasks/:id
      if (req.method === "GET" && !action) {
        const { data: task, error } = await sb
          .from("tasks")
          .select(
            "id, title, prompt, status, priority, pr_url, branch, base_commit_sha, created_at, started_at, completed_at, org_id, system_id, prompt_sig, signer_key_id, sig_nonce, systems(slug, repo, require_pr, require_signed_task)",
          )
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!task) return json({ error: "not_found" }, 404);
        const sys = (
          task as {
            systems?: {
              slug?: string;
              repo?: string | null;
              require_pr?: boolean;
              require_signed_task?: boolean;
            };
          }
        ).systems;

        // Detail is metadata-only. Attachments are made available only after a
        // successful claim and a fresh server-side signature check. Title and
        // prompt are exclusively delivered by POST /claim.
        let attachments: Awaited<ReturnType<typeof attachmentsFor>> = [];
        let contentAccess = "claim_required";
        if (["in_progress", "in_review"].includes(task.status as string)) {
          const verdict = await verifyTaskSignatureServer(sb, orgId, {
            org_id: task.org_id as string,
            system_id: task.system_id as string,
            title: task.title as string,
            prompt: task.prompt as string,
            prompt_sig: (task.prompt_sig as string | null) ?? null,
            signer_key_id: (task.signer_key_id as string | null) ?? null,
            sig_nonce: (task.sig_nonce as string | null) ?? null,
            require_signed: sys?.require_signed_task === true,
            repo: sys?.repo ?? null,
          });
          if (verdict.ok) {
            attachments = await attachmentsFor(sb, taskId, orgId);
            contentAccess = "claimed_and_server_verified";
          } else {
            contentAccess = "signature_verification_failed";
          }
        }
        return json({
          task: {
            id: task.id,
            status: task.status,
            priority: task.priority,
            pr_url: task.pr_url,
            branch: task.branch,
            base_commit_sha: task.base_commit_sha,
            created_at: task.created_at,
            started_at: task.started_at,
            completed_at: task.completed_at,
            org_id: task.org_id,
            system_id: task.system_id,
            is_signed: !!task.prompt_sig,
            content_access: contentAccess,
            systems: {
              slug: sys?.slug ?? null,
              repo: sys?.repo ?? null,
              require_pr: sys?.require_pr === true,
              require_signed_task: sys?.require_signed_task === true,
            },
            attachments,
          },
        });
      }

      // DELETE /tasks/:id — removes a task that has not started yet
      // (awaiting_approval or pending), whoever created it. Running, in-review
      // and finished tasks are history and stay. Attachment files are removed
      // from storage; rows in task_attachments/task_events cascade.
      if (req.method === "DELETE" && !action) {
        const { data: files } = await sb
          .from("task_attachments")
          .select("storage_path")
          .eq("task_id", taskId)
          .eq("org_id", orgId);
        const { data: deleted, error } = await sb
          .from("tasks")
          .delete()
          .eq("id", taskId)
          .eq("org_id", orgId)
          .in("status", DELETABLE_STATUSES)
          .select("id, status")
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!deleted) return await taskStateError(sb, taskId, orgId, "task_already_started");
        const paths = (files ?? []).map((f: { storage_path: string }) => f.storage_path);
        if (paths.length) {
          const { error: rmErr } = await sb.storage.from(BUCKET).remove(paths);
          if (rmErr) console.error("task attachment cleanup failed", { task_id: taskId });
        }
        return json({ ok: true, deleted: { id: deleted.id, status: deleted.status } });
      }

      const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

      // POST /tasks/:id/claim
      if (req.method === "POST" && action === "/claim") {
        const agentName = String(body?.agent_name ?? "unknown");
        // HEAD do repo no momento do claim — base para rewind por outro agente.
        const baseSha = body?.base_commit_sha
          ? String(body.base_commit_sha).trim().slice(0, 64)
          : null;
        // Preserva o base_commit_sha ORIGINAL: em re-claim (task voltou pra fila),
        // não regrava com o HEAD atual — que pode já estar poluído por um run ruim.
        // Assim o ponto limpo de partida da task nunca é perdido.
        const { data: pre } = await sb
          .from("tasks")
          .select(
            "base_commit_sha, org_id, system_id, title, prompt, prompt_sig, signer_key_id, sig_nonce, systems(repo, require_signed_task)",
          )
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        if (!pre) return json({ error: "not_found" }, 404);

        // Verificação server-side da assinatura (defesa em profundidade — o CLI
        // continua verificando contra o pin do repo). Recusa ANTES de reivindicar
        // e NÃO entrega o prompt.
        const sys = (pre as { systems?: { repo?: string | null; require_signed_task?: boolean } })
          .systems;
        const verdict = await verifyTaskSignatureServer(sb, orgId, {
          org_id: pre.org_id as string,
          system_id: pre.system_id as string,
          title: pre.title as string,
          prompt: pre.prompt as string,
          prompt_sig: (pre.prompt_sig as string | null) ?? null,
          signer_key_id: (pre.signer_key_id as string | null) ?? null,
          sig_nonce: (pre.sig_nonce as string | null) ?? null,
          require_signed: !!sys?.require_signed_task,
          repo: sys?.repo ?? null,
        });
        if (!verdict.ok) {
          const developerActionReasons = new Set([
            "repository_not_configured",
            "repository_not_accessible",
            "default_branch_not_found",
            "trusted_keys_not_approved",
            "trusted_keys_not_accessible",
            "trusted_keys_invalid",
            "signer_not_approved_in_repository",
          ]);
          return json(
            {
              error: developerActionReasons.has(verdict.reason ?? "")
                ? "trusted_keys_developer_action_required"
                : "signature_verification_failed",
              reason: verdict.reason,
              message: developerActionReasons.has(verdict.reason ?? "")
                ? "An organization admin must use 'Sync keys' in Sturnix Security and complete the organization's configured sync flow before this task can be claimed. Agents must not create or modify the trusted-keys file themselves."
                : undefined,
            },
            422,
          );
        }

        const existingBase = pre?.base_commit_sha as string | null | undefined;
        const effectiveBase = existingBase || baseSha;
        const claimUpdate: Record<string, unknown> = {
          status: "in_progress",
          agent_name: agentName,
          started_at: new Date().toISOString(),
        };
        if (baseSha && !existingBase) claimUpdate.base_commit_sha = baseSha;
        const { data: updated, error } = await sb
          .from("tasks")
          .update(claimUpdate)
          .eq("id", taskId)
          .eq("org_id", orgId)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!updated) {
          return await taskStateError(sb, taskId, orgId, "task_already_claimed");
        }
        // Evento de execução ao vivo (best-effort)
        await sb.from("task_events").insert({
          task_id: taskId,
          event: "claimed",
          detail: {
            agent_name: agentName,
            base_commit_sha: effectiveBase ?? null,
            api_key_id: keyId,
          },
        });
        const { data: task } = await sb
          .from("tasks")
          .select(
            "id, title, prompt, status, priority, agent_name, started_at, base_commit_sha, org_id, system_id, user_id, prompt_sig, signer_key_id, sig_nonce, systems(slug, name, repo, require_pr, require_signed_task)",
          )
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        const attachments = await attachmentsFor(sb, taskId, orgId);
        const createdByEmail = await emailForUser(
          sb,
          (task as { user_id?: string } | null)?.user_id,
        );
        return json({ task: { ...task, created_by_email: createdByEmail, attachments } });
      }

      // POST /tasks/:id/complete
      if (req.method === "POST" && action === "/complete") {
        const notes = String(body?.result_notes ?? "");
        const prUrl = body?.pr_url ? String(body.pr_url).trim() : null;

        // pr_url precisa ser a URL de um PR REAL (.../pull/{número}); rejeita o
        // link de "criar PR" (.../pull/new/...) e páginas de compare, senão o
        // webhook do merge nunca casa e a task fica presa em in_review.
        if (
          prUrl &&
          !/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+(?:[/?#].*)?$/.test(prUrl)
        ) {
          return json(
            {
              error: "invalid_pr_url",
              message:
                "pr_url must be a real PR URL like https://github.com/{owner}/{repo}/pull/{number} — not a '/pull/new/...' create-PR link. Open the PR first, then send its URL.",
            },
            422,
          );
        }

        const { data: current, error: fetchErr } = await sb
          .from("tasks")
          .select(
            "id, title, user_id, started_at, status, notify_on_completion, completion_notification_mode, systems(require_pr, repo)",
          )
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        if (fetchErr) return json({ error: fetchErr.message }, 500);
        if (!current) return json({ error: "not_found" }, 404);
        if (current.status !== "in_progress") {
          return json({ error: "invalid_state" }, 409);
        }

        const sysInfo = (
          current as unknown as {
            systems: { require_pr: boolean; repo: string | null } | null;
          }
        ).systems;
        const requirePr = sysInfo?.require_pr === true;
        if (requirePr && !prUrl) {
          return json(
            {
              error: "pr_required",
              message:
                "This system requires a PR: create the sturnix/{short_task_id} branch, open the PR and send pr_url on complete.",
            },
            422,
          );
        }

        // Com PR num sistema que exige PR, a tarefa entra em revisão;
        // o webhook do GitHub conclui quando o PR for mergeado.
        const goesToReview = requirePr && !!prUrl;
        const update: Record<string, unknown> = {
          status: goesToReview ? "in_review" : "completed",
          result_notes: notes,
          pr_url: prUrl,
          branch: body?.branch ? String(body.branch) : null,
        };
        if (!goesToReview) update.completed_at = new Date().toISOString();

        // Métricas de execução (todas opcionais)
        if (body?.git_diff_stat) update.git_diff_stat = String(body.git_diff_stat);
        if (body?.commit_sha) update.commit_sha = String(body.commit_sha);
        if (body?.model) update.model = String(body.model);
        if (body?.reasoning_effort) update.reasoning_effort = String(body.reasoning_effort);
        if (body?.tokens_used != null && Number.isFinite(Number(body.tokens_used))) {
          update.tokens_used = Math.round(Number(body.tokens_used));
        }
        if (body?.duration_seconds != null && Number.isFinite(Number(body.duration_seconds))) {
          update.duration_seconds = Math.round(Number(body.duration_seconds));
        }
        if (Array.isArray(body?.files_touched)) {
          update.files_touched = body.files_touched.map((f: unknown) => String(f)).slice(0, 500);
        }

        const { data: updated, error } = await sb
          .from("tasks")
          .update(update)
          .eq("id", taskId)
          .eq("org_id", orgId)
          .eq("status", "in_progress")
          .select("id, status")
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!updated) {
          return await taskStateError(sb, taskId, orgId, "invalid_state");
        }
        if (goesToReview) {
          await sb.from("task_events").insert({
            task_id: taskId,
            event: "pr_submitted",
            detail: { pr_url: prUrl, branch: update.branch, api_key_id: keyId },
          });
        } else {
          // Evento de execução ao vivo: task concluída sem loop de PR
          await sb.from("task_events").insert({
            task_id: taskId,
            event: "completed",
            detail: {
              tokens_used: update.tokens_used ?? null,
              duration_seconds: update.duration_seconds ?? null,
              files_touched: update.files_touched ?? null,
              api_key_id: keyId,
            },
          });
        }
        const shouldNotify =
          current.notify_on_completion === true &&
          (!goesToReview || current.completion_notification_mode === "pr_opened");
        const notification = shouldNotify
          ? await sendTaskCompletionNotification(
              sb,
              {
                id: taskId,
                title: current.title as string,
                user_id: current.user_id as string,
                started_at: (current.started_at as string | null) ?? null,
                pr_url: prUrl,
              },
              goesToReview ? "pr_opened" : "completed",
            )
          : {
              sent: false,
              reason:
                current.notify_on_completion === true
                  ? "notification_deferred_until_merge"
                  : "notification_disabled",
            };
        if (
          !notification.sent &&
          !["notification_deferred_until_merge", "notification_disabled"].includes(
            notification.reason ?? "",
          )
        ) {
          console.error("task completion email failed", {
            task_id: taskId,
            reason: notification.reason,
          });
        }
        return json({ ok: true, status: updated.status, notification });
      }

      // POST /tasks/:id/fail
      if (req.method === "POST" && action === "/fail") {
        const errMsg = String(body?.error_message ?? "");
        const { data: updated, error } = await sb
          .from("tasks")
          .update({
            status: "failed",
            error_message: errMsg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", taskId)
          .eq("org_id", orgId)
          .eq("status", "in_progress")
          .select("id")
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!updated) {
          return await taskStateError(sb, taskId, orgId, "invalid_state");
        }
        // Evento de execução ao vivo (best-effort)
        await sb.from("task_events").insert({
          task_id: taskId,
          event: "failed",
          detail: { error_message: errMsg },
        });
        return json({ ok: true });
      }

      // POST /tasks/:id/output-attachment
      // Body JSON: { file_name, content_base64, mime_type? }
      // Sobe arquivo gerado pelo agente (ex.: .patch do git diff) e registra
      // em task_attachments com kind='output'.
      if (req.method === "POST" && action === "/output-attachment") {
        const { data: task } = await sb
          .from("tasks")
          .select("id, status")
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        if (!task) return json({ error: "not_found" }, 404);
        if (!["in_progress", "in_review"].includes(task.status)) {
          return json({ error: "invalid_state" }, 409);
        }

        const rawName = String(body?.file_name ?? "");
        // basename apenas — sem path traversal
        const fileName = rawName.split(/[/\\]/).pop()?.trim() ?? "";
        if (!fileName) return json({ error: "file_name_required" }, 400);
        const contentB64 = String(body?.content_base64 ?? "");
        if (!contentB64) return json({ error: "content_base64_required" }, 400);

        let bytes: Uint8Array;
        try {
          const bin = atob(contentB64);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        } catch {
          return json({ error: "invalid_base64" }, 400);
        }
        if (bytes.length > 20 * 1024 * 1024) {
          return json({ error: "file_too_large", max_bytes: 20971520 }, 413);
        }

        const mimeType = body?.mime_type ? String(body.mime_type) : "text/plain";
        const storagePath = `${orgId}/${taskId}/output/${fileName}`;
        const { error: upErr } = await sb.storage
          .from(BUCKET)
          .upload(storagePath, bytes, { contentType: mimeType, upsert: true });
        if (upErr) return json({ error: upErr.message }, 500);

        // re-upload do mesmo arquivo substitui o registro anterior
        await sb.from("task_attachments").delete().eq("storage_path", storagePath);
        const { data: row, error: insErr } = await sb
          .from("task_attachments")
          .insert({
            task_id: taskId,
            user_id: userId,
            org_id: orgId,
            file_name: fileName,
            storage_path: storagePath,
            mime_type: mimeType,
            size_bytes: bytes.length,
            kind: "output",
          })
          .select("id")
          .single();
        if (insErr) return json({ error: insErr.message }, 500);
        return json({ ok: true, attachment_id: row.id, storage_path: storagePath }, 201);
      }

      // POST /tasks/:id/release
      if (req.method === "POST" && action === "/release") {
        // Guarda o agente que estava executando p/ compor a timeline do release.
        const { data: pre } = await sb
          .from("tasks")
          .select("agent_name")
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        const { data: updated, error } = await sb
          .from("tasks")
          .update({
            status: "pending",
            agent_name: null,
            started_at: null,
          })
          .eq("id", taskId)
          .eq("org_id", orgId)
          .eq("status", "in_progress")
          .select("id")
          .maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!updated) {
          return await taskStateError(sb, taskId, orgId, "invalid_state");
        }
        // Evento de volta à fila — fecha o ciclo do claim daquela key na timeline.
        await sb.from("task_events").insert({
          task_id: taskId,
          event: "released",
          detail: { agent_name: pre?.agent_name ?? null, api_key_id: keyId },
        });
        return json({ ok: true });
      }

      // POST /tasks/:id/event — progresso da execução (stream ao vivo)
      // Best-effort do lado do agente; só aceito enquanto a task está in_progress.
      if (req.method === "POST" && action === "/event") {
        const { data: task } = await sb
          .from("tasks")
          .select("id, status")
          .eq("id", taskId)
          .eq("org_id", orgId)
          .maybeSingle();
        if (!task) return json({ error: "not_found" }, 404);
        if (task.status !== "in_progress") {
          return json({ error: "invalid_state" }, 409);
        }

        const message = String(body?.message ?? "").slice(0, 2000);
        if (!message) return json({ error: "message_required" }, 400);

        const detail: Record<string, unknown> = { message };
        if (body?.phase) detail.phase = String(body.phase).slice(0, 200);
        if (body?.tokens_used != null && Number.isFinite(Number(body.tokens_used))) {
          detail.tokens_used = Math.round(Number(body.tokens_used));
        }
        if (Array.isArray(body?.files_touched)) {
          detail.files_touched = body.files_touched
            .map((f: unknown) => String(f).slice(0, 500))
            .slice(0, 500);
        }
        if (body?.step != null && Number.isFinite(Number(body.step))) {
          detail.step = Math.round(Number(body.step));
        }
        if (body?.of != null && Number.isFinite(Number(body.of))) {
          detail.of = Math.round(Number(body.of));
        }

        const { error: insErr } = await sb.from("task_events").insert({
          task_id: taskId,
          event: "progress",
          detail,
        });
        if (insErr) return json({ error: insErr.message }, 500);
        return json({ ok: true });
      }
    }

    return json({ error: "not_found" }, 404);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

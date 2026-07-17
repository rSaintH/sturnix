// AgentQueue — webhook do GitHub para o loop de PR.
// Valida X-Hub-Signature-256 (HMAC SHA-256). O secret vem do GitHub App
// registrado (github_app_secrets) ou, como fallback, do secret
// GITHUB_WEBHOOK_SECRET (webhooks manuais por repositório).
// pull_request closed+merged  → tarefa 'in_review' vira 'completed'.
// pull_request closed sem merge → tarefa volta para 'pending' (fila).
// Idempotente via X-GitHub-Delivery gravado em task_events.github_delivery.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ENV_WEBHOOK_SECRET = Deno.env.get("GITHUB_WEBHOOK_SECRET") ?? "";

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

async function hmacHex(secret: string, rawBody: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return (
    "sha256=" +
    Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifySignature(
  sb: ReturnType<typeof admin>,
  rawBody: string,
  signature: string | null,
) {
  if (!signature?.startsWith("sha256=")) return false;
  const secrets: string[] = [];
  const { data } = await sb
    .from("github_app_secrets")
    .select("webhook_secret")
    .eq("id", 1)
    .maybeSingle();
  if (data?.webhook_secret) secrets.push(data.webhook_secret);
  if (ENV_WEBHOOK_SECRET) secrets.push(ENV_WEBHOOK_SECRET);
  for (const secret of secrets) {
    if (timingSafeEqual(await hmacHex(secret, rawBody), signature)) return true;
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const sb = admin();
  const rawBody = await req.text();
  const ok = await verifySignature(sb, rawBody, req.headers.get("x-hub-signature-256"));
  if (!ok) return json({ error: "invalid_signature" }, 401);

  const event = req.headers.get("x-github-event") ?? "";
  const delivery = req.headers.get("x-github-delivery") ?? crypto.randomUUID();

  type WebhookPayload = {
    action?: string;
    installation?: {
      id?: number;
      app_id?: number;
      app_slug?: string;
      account?: { login?: string };
    };
    pull_request?: { html_url?: string; number?: number; merged?: boolean };
    repository?: { full_name?: string };
  };
  let payload: WebhookPayload = {};
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
  }

  // Atualiza somente installations já vinculadas a uma organização pelo setup.
  const inst = payload.installation;
  if (event === "installation" && payload.action === "deleted") {
    if (inst?.id) {
      await sb.from("github_installations").delete().eq("installation_id", inst.id);
    }
    return json({ ok: true, installation: "deleted" });
  }
  if (inst?.id) {
    await sb
      .from("github_installations")
      .update({ account_login: inst.account?.login ?? null })
      .eq("installation_id", inst.id);
  }

  if (event === "ping") return json({ ok: true, pong: true });
  if (event === "installation") return json({ ok: true, installation: payload.action });
  if (event !== "pull_request") return json({ ok: true, ignored: event });

  if (!inst?.id) return json({ ok: true, ignored: "unknown_installation" });
  const { data: installation } = await sb
    .from("github_installations")
    .select("org_id")
    .eq("installation_id", inst.id)
    .maybeSingle();
  if (!installation) return json({ ok: true, ignored: "unknown_installation" });
  const orgId = installation.org_id as string;

  const pr = payload.pull_request;
  const repoFullName = payload.repository?.full_name;
  const action = String(payload.action ?? "");
  if (!pr?.html_url) return json({ ok: true, ignored: "no_pull_request" });

  const htmlUrl = String(pr.html_url);
  const prNumber = pr.number;

  // Localiza a tarefa pelo pr_url; fallback: URL construída de repo + número.
  let { data: task } = await sb
    .from("tasks")
    .select("id, status")
    .eq("org_id", orgId)
    .eq("pr_url", htmlUrl)
    .maybeSingle();
  if (!task && repoFullName && prNumber) {
    const constructed = `https://github.com/${repoFullName}/pull/${prNumber}`;
    const res = await sb
      .from("tasks")
      .select("id, status")
      .eq("org_id", orgId)
      .eq("pr_url", constructed)
      .maybeSingle();
    task = res.data;
  }
  if (!task) return json({ ok: true, ignored: "task_not_found" });

  // Idempotência: um X-GitHub-Delivery só processa uma vez.
  const { error: evErr } = await sb.from("task_events").insert({
    task_id: task.id,
    event: action === "closed" ? (pr.merged ? "pr_merged" : "pr_closed") : `pr_${action}`,
    detail: { pr_url: htmlUrl, repo: repoFullName, number: prNumber, action },
    github_delivery: delivery,
  });
  if (evErr) {
    // 23505 = unique_violation → evento repetido, já processado.
    if (evErr.code === "23505") return json({ ok: true, duplicate: true });
    return json({ error: evErr.message }, 500);
  }

  if (action === "closed" && pr.merged) {
    await sb
      .from("tasks")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", task.id)
      .eq("org_id", orgId)
      .eq("status", "in_review");
    return json({ ok: true, transition: "completed" });
  }

  if (action === "closed" && !pr.merged) {
    // PR fechado sem merge: recoloca a tarefa na fila.
    await sb
      .from("tasks")
      .update({
        status: "pending",
        agent_name: null,
        started_at: null,
        pr_url: null,
        branch: null,
      })
      .eq("id", task.id)
      .eq("org_id", orgId)
      .eq("status", "in_review");
    return json({ ok: true, transition: "requeued" });
  }

  return json({ ok: true, recorded: action });
});

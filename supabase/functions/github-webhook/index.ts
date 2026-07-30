// Sturnix — webhook do GitHub para o loop de PR e deployments da Vercel.
// Valida X-Hub-Signature-256 (HMAC SHA-256). O secret vem do GitHub App
// registrado (github_app_secrets) ou, como fallback, do secret
// GITHUB_WEBHOOK_SECRET (webhooks manuais por repositório).
// pull_request closed+merged  → TODAS as tarefas 'in_review' da PR viram 'completed'.
// pull_request closed sem merge → todas voltam para 'pending' (fila).
// Uma PR pode fechar várias tarefas (várias tasks, um único commit/PR).
// Idempotente por (task_id, X-GitHub-Delivery) em task_events.
// deployment_status failure/error → dispara o trigger 'deployment_failed' do
// sistema, que cria a tarefa de correção. Idempotente por
// (trigger_id, dedupe_key) em trigger_firings.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendTaskCompletionNotification } from "../_shared/task-notifications.ts";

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

const FAILED_DEPLOYMENT_STATES = new Set(["failure", "error"]);

function renderTemplate(template: string, vars: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}

type DeploymentTriggerContext = {
  orgId: string;
  systemIds: string[];
  repoFullName: string;
  delivery: string;
  deploymentId: string;
  state: string;
  environment: string | null;
  commitSha: string | null;
  gitRef: string | null;
  description: string | null;
  logUrl: string | null;
  environmentUrl: string | null;
};

// Cria a tarefa de correção para cada sistema do repositório que tenha o trigger
// ligado. A tarefa nasce SEM assinatura: a chave privada de assinatura nunca sai
// do browser do autor (docs/PROMPT-SIGNING.md), então o servidor não pode
// assinar por ele. Em sistemas com require_signed_task o claim recusa, o que é o
// comportamento correto; a aprovação humana é o controle desse fluxo.
async function fireDeploymentFailureTriggers(
  sb: ReturnType<typeof admin>,
  ctx: DeploymentTriggerContext,
) {
  const { data: triggers, error } = await sb
    .from("system_triggers")
    .select(
      "id, system_id, environments, title_template, prompt_template, priority, created_by, systems(name, slug)",
    )
    .eq("org_id", ctx.orgId)
    .eq("kind", "deployment_failed")
    .eq("enabled", true)
    .in("system_id", ctx.systemIds);
  if (error) {
    console.error("trigger lookup failed", { reason: error.message });
    return { fired: 0 };
  }
  if (!triggers?.length) return { fired: 0 };

  const dedupeKey = `deployment:${ctx.deploymentId}`;
  let fired = 0;

  for (const trigger of triggers) {
    const environments = (trigger.environments as string[] | null) ?? null;
    if (environments?.length) {
      const current = (ctx.environment ?? "").toLowerCase();
      if (!environments.some((value) => value.toLowerCase() === current)) continue;
    }

    // A linha de firing é o lock: a mesma entrega (ou um segundo status do mesmo
    // deployment) colide na unique e não cria uma segunda tarefa.
    const { data: firing, error: firingError } = await sb
      .from("trigger_firings")
      .insert({
        org_id: ctx.orgId,
        trigger_id: trigger.id,
        dedupe_key: dedupeKey,
        status: "created",
        detail: {
          github_delivery: ctx.delivery,
          repo: ctx.repoFullName,
          state: ctx.state,
          environment: ctx.environment,
          commit_sha: ctx.commitSha,
          log_url: ctx.logUrl,
        },
      })
      .select("id")
      .single();
    if (firingError) {
      // 23505 = unique_violation → deployment já processado por este trigger.
      if (firingError.code !== "23505") {
        console.error("trigger firing insert failed", { reason: firingError.message });
      }
      continue;
    }

    const failFiring = async (reason: string) => {
      await sb.from("trigger_firings").update({ status: "skipped", reason }).eq("id", firing.id);
    };

    // O dono da tarefa recebe o email de conclusão e responde por ela na org.
    // Se saiu da organização, o trigger para em vez de gerar tarefa órfã.
    const { data: member } = await sb
      .from("org_members")
      .select("user_id")
      .eq("org_id", ctx.orgId)
      .eq("user_id", trigger.created_by)
      .maybeSingle();
    if (!member) {
      await failFiring("trigger_owner_not_org_member");
      continue;
    }

    const system = trigger.systems as { name?: string; slug?: string } | null;
    const vars: Record<string, string> = {
      repo: ctx.repoFullName,
      system: system?.name ?? system?.slug ?? "",
      state: ctx.state,
      environment: ctx.environment ?? "unknown",
      commit_sha: ctx.commitSha ?? "",
      short_sha: (ctx.commitSha ?? "").slice(0, 7),
      git_ref: ctx.gitRef ?? "",
      description: ctx.description ?? "",
      log_url: ctx.logUrl ?? "",
      environment_url: ctx.environmentUrl ?? "",
    };

    const title = renderTemplate(trigger.title_template, vars).trim().slice(0, 200);
    const prompt = renderTemplate(trigger.prompt_template, vars).trim();
    if (!title || !prompt) {
      await failFiring("empty_rendered_template");
      continue;
    }

    // O status inicial vem de system_triggers.requires_approval, aplicado pelo
    // trigger set_task_initial_access_rules no banco.
    const { data: task, error: taskError } = await sb
      .from("tasks")
      .insert({
        org_id: ctx.orgId,
        system_id: trigger.system_id,
        user_id: trigger.created_by,
        trigger_id: trigger.id,
        title,
        prompt,
        priority: trigger.priority ?? 0,
      })
      .select("id, status")
      .single();
    if (taskError) {
      await sb
        .from("trigger_firings")
        .update({ status: "error", reason: taskError.message.slice(0, 300) })
        .eq("id", firing.id);
      console.error("trigger task insert failed", { reason: taskError.message });
      continue;
    }

    await sb.from("trigger_firings").update({ task_id: task.id }).eq("id", firing.id);
    await sb.from("task_events").insert({
      task_id: task.id,
      event: "trigger_fired",
      detail: {
        trigger_id: trigger.id,
        kind: "deployment_failed",
        repo: ctx.repoFullName,
        state: ctx.state,
        environment: ctx.environment,
        commit_sha: ctx.commitSha,
        log_url: ctx.logUrl,
        initial_status: task.status,
      },
      github_delivery: ctx.delivery,
    });
    fired += 1;
  }

  return { fired };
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
      account?: { login?: string; type?: "Organization" | "User" };
    };
    pull_request?: { html_url?: string; number?: number; merged?: boolean };
    repository?: { full_name?: string };
    deployment?: {
      id?: number;
      sha?: string;
      ref?: string;
      environment?: string | null;
      description?: string | null;
      created_at?: string;
      updated_at?: string;
      creator?: { login?: string };
      payload?: unknown;
    };
    deployment_status?: {
      id?: number;
      state?: string;
      description?: string | null;
      environment?: string | null;
      environment_url?: string | null;
      log_url?: string | null;
      created_at?: string;
      updated_at?: string;
      creator?: { login?: string };
    };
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
      .update({
        account_login: inst.account?.login ?? null,
        account_type: inst.account?.type ?? null,
      })
      .eq("installation_id", inst.id);
  }

  if (event === "ping") return json({ ok: true, pong: true });
  if (event === "installation") return json({ ok: true, installation: payload.action });

  if (!inst?.id) return json({ ok: true, ignored: "unknown_installation" });
  const { data: installation } = await sb
    .from("github_installations")
    .select("org_id")
    .eq("installation_id", inst.id)
    .maybeSingle();
  if (!installation) return json({ ok: true, ignored: "unknown_installation" });
  const orgId = installation.org_id as string;

  if (event === "deployment_status") {
    const deployment = payload.deployment;
    const status = payload.deployment_status;
    const repoFullName = payload.repository?.full_name;
    if (!deployment?.id || !status?.id || !status.state || !repoFullName) {
      return json({ ok: true, ignored: "invalid_deployment" });
    }
    const vercelSignals = [
      deployment.creator?.login,
      status.creator?.login,
      status.environment_url,
      status.log_url,
      JSON.stringify(deployment.payload ?? ""),
    ];
    if (
      !vercelSignals.some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes("vercel"),
      )
    ) {
      return json({ ok: true, ignored: "non_vercel_deployment" });
    }

    const { data: systems, error: systemsError } = await sb
      .from("systems")
      .select("id")
      .eq("org_id", orgId)
      .ilike("repo", repoFullName);
    if (systemsError) return json({ error: systemsError.message }, 500);
    if (!systems?.length) return json({ ok: true, ignored: "system_not_found" });

    const now = new Date().toISOString();
    const rows = systems.map((system) => ({
      org_id: orgId,
      system_id: system.id,
      github_deployment_id: String(deployment.id),
      github_status_id: String(status.id),
      provider: "vercel",
      state: status.state,
      environment: status.environment ?? deployment.environment ?? null,
      git_ref: deployment.ref ?? null,
      commit_sha: deployment.sha ?? null,
      description: status.description ?? deployment.description ?? null,
      environment_url: status.environment_url ?? null,
      log_url: status.log_url ?? null,
      deployed_at: deployment.created_at ?? status.created_at ?? now,
      updated_at: status.updated_at ?? deployment.updated_at ?? now,
      synced_at: now,
    }));
    const { error } = await sb
      .from("system_deployments")
      .upsert(rows, { onConflict: "system_id,github_deployment_id" });
    if (error) return json({ error: error.message }, 500);

    let triggered = 0;
    if (FAILED_DEPLOYMENT_STATES.has(status.state)) {
      const result = await fireDeploymentFailureTriggers(sb, {
        orgId,
        systemIds: systems.map((system) => system.id as string),
        repoFullName,
        delivery,
        deploymentId: String(deployment.id),
        state: status.state,
        environment: status.environment ?? deployment.environment ?? null,
        commitSha: deployment.sha ?? null,
        gitRef: deployment.ref ?? null,
        description: status.description ?? deployment.description ?? null,
        logUrl: status.log_url ?? null,
        environmentUrl: status.environment_url ?? null,
      });
      triggered = result.fired;
    }

    return json({ ok: true, deployments_updated: rows.length, tasks_created: triggered });
  }

  if (event !== "pull_request") return json({ ok: true, ignored: event });

  const pr = payload.pull_request;
  const repoFullName = payload.repository?.full_name;
  const action = String(payload.action ?? "");
  if (!pr?.html_url) return json({ ok: true, ignored: "no_pull_request" });

  const htmlUrl = String(pr.html_url);
  const prNumber = pr.number;

  // Uma PR pode fechar VÁRIAS tarefas (várias tasks, um único commit/PR).
  // Localiza TODAS as tarefas da org cujo pr_url casa com a PR: pela URL do
  // evento ou pela URL construída de repo + número (fallback).
  const urls = [htmlUrl];
  if (repoFullName && prNumber) {
    urls.push(`https://github.com/${repoFullName}/pull/${prNumber}`);
  }
  const { data: tasks, error: tasksErr } = await sb
    .from("tasks")
    .select(
      "id, title, user_id, started_at, pr_url, status, notify_on_completion, completion_notification_mode",
    )
    .eq("org_id", orgId)
    .in("pr_url", urls);
  if (tasksErr) return json({ error: tasksErr.message }, 500);
  if (!tasks?.length) return json({ ok: true, ignored: "task_not_found" });

  const eventName = action === "closed" ? (pr.merged ? "pr_merged" : "pr_closed") : `pr_${action}`;

  // Idempotência por (task_id, X-GitHub-Delivery): a mesma entrega toca todas as
  // tarefas da PR, mas cada uma registra o evento uma única vez.
  const { error: evErr } = await sb.from("task_events").insert(
    tasks.map((t) => ({
      task_id: t.id,
      event: eventName,
      detail: { pr_url: htmlUrl, repo: repoFullName, number: prNumber, action },
      github_delivery: delivery,
    })),
  );
  // 23505 = unique_violation → entrega repetida. A transição de status abaixo é
  // idempotente (filtra por status), então seguimos mesmo em replay.
  const duplicate = evErr?.code === "23505";
  if (evErr && !duplicate) return json({ error: evErr.message }, 500);

  const ids = tasks.map((t) => t.id);

  if (action === "closed" && pr.merged) {
    const { data: done } = await sb
      .from("tasks")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .in("id", ids)
      .eq("status", "in_review")
      .select(
        "id, title, user_id, started_at, pr_url, notify_on_completion, completion_notification_mode",
      );

    const notifications = await Promise.all(
      (done ?? [])
        .filter(
          (task) =>
            task.notify_on_completion === true && task.completion_notification_mode === "merged",
        )
        .map((task) => sendTaskCompletionNotification(sb, task, "completed")),
    );
    for (const notification of notifications) {
      if (!notification.sent) {
        console.error("task merge email failed", { reason: notification.reason });
      }
    }

    return json({
      ok: true,
      transition: "completed",
      tasks: done?.length ?? 0,
      notifications_sent: notifications.filter((notification) => notification.sent).length,
      duplicate,
    });
  }

  if (action === "closed" && !pr.merged) {
    // PR fechado sem merge: recoloca as tarefas na fila.
    const { data: requeued } = await sb
      .from("tasks")
      .update({
        status: "pending",
        agent_name: null,
        started_at: null,
        pr_url: null,
        branch: null,
      })
      .eq("org_id", orgId)
      .in("id", ids)
      .eq("status", "in_review")
      .select("id");
    // Evento de volta à fila p/ a timeline (item 7). Só para as tarefas que
    // realmente transicionaram: em replay, o update filtra por in_review e
    // retorna vazio, então não duplica (sem depender de github_delivery).
    if (requeued?.length) {
      await sb.from("task_events").insert(
        requeued.map((task) => ({
          task_id: task.id,
          event: "released",
          detail: { reason: "pr_closed", pr_url: htmlUrl, api_key_id: null },
        })),
      );
    }
    return json({ ok: true, transition: "requeued", tasks: requeued?.length ?? 0, duplicate });
  }

  return json({ ok: true, recorded: action, tasks: ids.length });
});

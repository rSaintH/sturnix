import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  renderTaskCompletionEmail,
  type TaskNotificationContext,
} from "./task-notification-email.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "";
const SITE_ORIGIN = (Deno.env.get("SITE_ORIGIN") ?? "https://sturnix.run").replace(/\/+$/, "");

export type CompletionNotification = {
  sent: boolean;
  reason?: string;
  email_id?: string;
};

type NotificationTask = {
  id: string;
  title: string;
  user_id: string;
  started_at: string | null;
  pr_url: string | null;
};

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function userForId(sb: SupabaseClient, userId: string | null) {
  if (!userId) return null;
  const { data } = await sb.auth.admin.getUserById(userId);
  if (!data.user) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    created_at: data.user.created_at ?? null,
  };
}

async function loadNotificationContext(
  sb: SupabaseClient,
  taskId: string,
): Promise<TaskNotificationContext | null> {
  const { data: task, error } = await sb
    .from("tasks")
    .select(
      "id, title, status, priority, org_id, system_id, user_id, agent_name, created_at, started_at, completed_at, pr_url, branch, commit_sha, base_commit_sha, duration_seconds, tokens_used, model, reasoning_effort, files_touched, systems(name, slug, repo), orgs(name)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (error || !task) return null;

  const { data: executionEvents } = await sb
    .from("task_events")
    .select("event, detail, created_at")
    .eq("task_id", taskId)
    .in("event", ["pr_submitted", "completed", "claimed"])
    .order("created_at", { ascending: false })
    .limit(10);
  const executionEvent = (executionEvents ?? []).find(
    (event) =>
      event.detail &&
      typeof event.detail === "object" &&
      "api_key_id" in event.detail &&
      event.detail.api_key_id,
  );
  const apiKeyId =
    executionEvent?.detail &&
    typeof executionEvent.detail === "object" &&
    "api_key_id" in executionEvent.detail
      ? String(executionEvent.detail.api_key_id ?? "") || null
      : null;

  const { data: apiKey } = apiKeyId
    ? await sb
        .from("api_keys")
        .select("id, user_id, name, key_prefix, created_at, last_used_at, revoked")
        .eq("id", apiKeyId)
        .eq("org_id", task.org_id)
        .maybeSingle()
    : { data: null };

  const [creator, executor] = await Promise.all([
    userForId(sb, task.user_id as string),
    userForId(sb, (apiKey?.user_id as string | undefined) ?? null),
  ]);
  const memberIds = [task.user_id, apiKey?.user_id].filter(
    (value, index, values): value is string =>
      typeof value === "string" && values.indexOf(value) === index,
  );
  const { data: members } = memberIds.length
    ? await sb
        .from("org_members")
        .select("user_id, role, created_at")
        .eq("org_id", task.org_id)
        .in("user_id", memberIds)
    : { data: [] };
  const membershipByUser = new Map(
    (members ?? []).map((member) => [member.user_id as string, member]),
  );
  const creatorMembership = membershipByUser.get(task.user_id as string);
  const executorMembership = apiKey?.user_id
    ? membershipByUser.get(apiKey.user_id as string)
    : undefined;
  const system = task.systems as {
    name?: string | null;
    slug?: string | null;
    repo?: string | null;
  } | null;
  const organization = task.orgs as { name?: string | null } | null;

  return {
    id: task.id as string,
    title: task.title as string,
    status: task.status as string,
    priority: Number(task.priority ?? 0),
    organizationName: organization?.name ?? null,
    systemName: system?.name ?? null,
    systemSlug: system?.slug ?? null,
    repository: system?.repo ?? null,
    creatorUserId: task.user_id as string,
    creatorEmail: creator?.email ?? null,
    creatorRole: (creatorMembership?.role as string | undefined) ?? null,
    creatorMemberSince: (creatorMembership?.created_at as string | undefined) ?? null,
    creatorAccountCreatedAt: creator?.created_at ?? null,
    executorUserId: (apiKey?.user_id as string | undefined) ?? null,
    executorEmail: executor?.email ?? null,
    executorRole: (executorMembership?.role as string | undefined) ?? null,
    executorMemberSince: (executorMembership?.created_at as string | undefined) ?? null,
    executorAccountCreatedAt: executor?.created_at ?? null,
    agentName: (task.agent_name as string | null) ?? null,
    apiKeyId,
    apiKeyName: (apiKey?.name as string | undefined) ?? null,
    apiKeyPrefix: (apiKey?.key_prefix as string | undefined) ?? null,
    apiKeyCreatedAt: (apiKey?.created_at as string | undefined) ?? null,
    apiKeyLastUsedAt: (apiKey?.last_used_at as string | undefined) ?? null,
    apiKeyRevoked: typeof apiKey?.revoked === "boolean" ? apiKey.revoked : null,
    createdAt: task.created_at as string,
    startedAt: (task.started_at as string | null) ?? null,
    completedAt: (task.completed_at as string | null) ?? null,
    prUrl: (task.pr_url as string | null) ?? null,
    branch: (task.branch as string | null) ?? null,
    commitSha: (task.commit_sha as string | null) ?? null,
    baseCommitSha: (task.base_commit_sha as string | null) ?? null,
    durationSeconds: task.duration_seconds == null ? null : Number(task.duration_seconds),
    tokensUsed: task.tokens_used == null ? null : Number(task.tokens_used),
    model: (task.model as string | null) ?? null,
    reasoningEffort: (task.reasoning_effort as string | null) ?? null,
    filesTouchedCount: Array.isArray(task.files_touched) ? task.files_touched.length : 0,
  };
}

export async function sendTaskCompletionNotification(
  sb: SupabaseClient,
  task: NotificationTask,
  event: "pr_opened" | "completed",
): Promise<CompletionNotification> {
  if (!RESEND_API_KEY || !RESEND_FROM) {
    return { sent: false, reason: "resend_not_configured" };
  }

  const taskUrl = `${SITE_ORIGIN}/task/${task.id}`;
  const context = await loadNotificationContext(sb, task.id);
  if (!context) return { sent: false, reason: "task_context_not_found" };
  const recipient = context.creatorEmail;
  if (!recipient) return { sent: false, reason: "creator_email_not_found" };
  const { subject, html } = renderTaskCompletionEmail(context, event, taskUrl);

  const idempotencyKey = `task-finished-${await sha256Hex(
    `${task.id}:${task.started_at ?? "unknown"}:${event}`,
  )}`;
  const payload = JSON.stringify({
    from: RESEND_FROM,
    to: [recipient],
    subject,
    html,
    tags: [
      { name: "event", value: "task_finished" },
      { name: "status", value: event },
    ],
  });

  let lastReason = "resend_unknown_error";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 250 : 750));
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: payload,
    });

    if (response.ok) {
      const result = (await response.json()) as { id?: string };
      return { sent: true, email_id: result.id };
    }

    const detail = await response.text();
    lastReason = `resend_error:${response.status}:${detail.slice(0, 200)}`;
    if (response.status !== 429 && response.status < 500) break;
  }
  return { sent: false, reason: lastReason };
}

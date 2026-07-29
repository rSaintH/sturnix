import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string,
  );
}

async function emailForUser(sb: SupabaseClient, userId: string) {
  const { data } = await sb.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

export async function sendTaskCompletionNotification(
  sb: SupabaseClient,
  task: NotificationTask,
  event: "pr_opened" | "completed",
): Promise<CompletionNotification> {
  if (!RESEND_API_KEY || !RESEND_FROM) {
    return { sent: false, reason: "resend_not_configured" };
  }

  const recipient = await emailForUser(sb, task.user_id);
  if (!recipient) return { sent: false, reason: "creator_email_not_found" };

  const taskUrl = `${SITE_ORIGIN}/task/${task.id}`;
  const title = escapeHtml(task.title);
  const message =
    event === "pr_opened"
      ? "O agente terminou o trabalho e abriu o pull request. A task está pronta para sua revisão."
      : task.pr_url
        ? "O pull request foi mergeado e a task está concluída."
        : "O agente terminou o trabalho e concluiu a task diretamente.";
  const subjectTitle = task.title.replace(/\s+/g, " ").trim().slice(0, 120);
  const subject = `A task "${subjectTitle}" acabou`;
  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;background:#f5f5f5;font-family:Inter,Arial,sans-serif;color:#18181b">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
            style="max-width:560px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px">
            <tr>
              <td style="padding:32px">
                <p style="margin:0 0 20px;font-size:14px;font-weight:700;letter-spacing:.08em;color:#71717a">
                  STURNIX
                </p>
                <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#09090b">
                  A task acabou
                </h1>
                <p style="margin:0 0 8px;font-size:17px;font-weight:600;line-height:1.5;color:#27272a">
                  ${title}
                </p>
                <p style="margin:0 0 28px;font-size:15px;line-height:1.65;color:#52525b">
                  ${message}
                </p>
                <a href="${escapeHtml(taskUrl)}"
                  style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;
                    font-size:15px;font-weight:600;padding:12px 20px;border-radius:9px">
                  Ver task
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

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

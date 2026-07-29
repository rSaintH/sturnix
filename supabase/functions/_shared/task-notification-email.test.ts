import {
  renderTaskCompletionEmail,
  type TaskNotificationContext,
} from "./task-notification-email.ts";

function assertIncludes(value: string, expected: string) {
  if (!value.includes(expected)) {
    throw new Error(`Expected output to include: ${expected}`);
  }
}

function assertExcludes(value: string, unexpected: string) {
  if (value.includes(unexpected)) {
    throw new Error(`Expected output not to include: ${unexpected}`);
  }
}

const context: TaskNotificationContext = {
  id: "task-123",
  title: 'Corrigir <painel> & "filtros"',
  status: "in_review",
  priority: 2,
  organizationName: "Acme & Filhos",
  systemName: "Painel interno",
  systemSlug: "painel",
  repository: "acme/painel",
  creatorUserId: "creator-123",
  creatorEmail: "criador@acme.test",
  creatorRole: "requester",
  creatorMemberSince: "2026-07-01T12:00:00Z",
  creatorAccountCreatedAt: "2026-06-01T12:00:00Z",
  executorUserId: "developer-456",
  executorEmail: "dev@acme.test",
  executorRole: "member",
  executorMemberSince: "2026-05-01T12:00:00Z",
  executorAccountCreatedAt: "2026-04-01T12:00:00Z",
  agentName: "codex",
  apiKeyId: "key-789",
  apiKeyName: "Notebook do dev",
  apiKeyPrefix: "aq_live",
  apiKeyCreatedAt: "2026-06-15T12:00:00Z",
  apiKeyLastUsedAt: "2026-07-29T14:30:00Z",
  apiKeyRevoked: false,
  createdAt: "2026-07-29T13:00:00Z",
  startedAt: "2026-07-29T14:00:00Z",
  completedAt: null,
  prUrl: "https://github.com/acme/painel/pull/42",
  branch: "sturnix/task-123",
  commitSha: "1234567890abcdef",
  baseCommitSha: "abcdef1234567890",
  durationSeconds: 372,
  tokensUsed: 12345,
  model: "gpt-5",
  reasoningEffort: "high",
  filesTouchedCount: 4,
};

Deno.test("renders creator, API-key executor, and delivery metadata", () => {
  const { subject, html } = renderTaskCompletionEmail(
    context,
    "pr_opened",
    "https://sturnix.run/task/task-123",
  );

  assertIncludes(subject, "Revisão pronta");
  assertIncludes(html, "criador@acme.test");
  assertIncludes(html, "dev@acme.test");
  assertIncludes(html, "Notebook do dev");
  assertIncludes(html, "aq_live…");
  assertIncludes(html, "acme/painel");
  assertIncludes(html, "sturnix/task-123");
  assertIncludes(html, "1234567890ab");
  assertIncludes(html, "12.345");
  assertIncludes(html, "Ver pull request");
});

Deno.test("escapes user-controlled values and omits missing long-form content", () => {
  const { html } = renderTaskCompletionEmail(
    {
      ...context,
      prUrl: "javascript:alert(1)",
      executorEmail: null,
      apiKeyName: null,
    },
    "completed",
    "https://sturnix.run/task/task-123",
  );

  assertIncludes(html, "Corrigir &lt;painel&gt; &amp; &quot;filtros&quot;");
  assertIncludes(html, "Acme &amp; Filhos");
  assertIncludes(html, "Não identificado");
  assertExcludes(html, "<painel>");
  assertExcludes(html, "Ver pull request");
  assertExcludes(html, "undefined");
  assertExcludes(html, ">null<");
});

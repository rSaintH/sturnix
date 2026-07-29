export type TaskNotificationEvent = "pr_opened" | "completed";

export type TaskNotificationContext = {
  id: string;
  title: string;
  status: string;
  priority: number;
  organizationName: string | null;
  systemName: string | null;
  systemSlug: string | null;
  repository: string | null;
  creatorUserId: string;
  creatorEmail: string | null;
  creatorRole: string | null;
  creatorMemberSince: string | null;
  creatorAccountCreatedAt: string | null;
  executorUserId: string | null;
  executorEmail: string | null;
  executorRole: string | null;
  executorMemberSince: string | null;
  executorAccountCreatedAt: string | null;
  agentName: string | null;
  apiKeyId: string | null;
  apiKeyName: string | null;
  apiKeyPrefix: string | null;
  apiKeyCreatedAt: string | null;
  apiKeyLastUsedAt: string | null;
  apiKeyRevoked: boolean | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  prUrl: string | null;
  branch: string | null;
  commitSha: string | null;
  baseCommitSha: string | null;
  durationSeconds: number | null;
  tokensUsed: number | null;
  model: string | null;
  reasoningEffort: string | null;
  filesTouchedCount: number;
};

type Fact = {
  label: string;
  value: string | null;
  mono?: boolean;
};

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string,
  );
}

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(date);
}

function formatDuration(seconds: number | null) {
  if (seconds == null) return null;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes < 60) return remainder ? `${minutes}min ${remainder}s` : `${minutes}min`;
  const hours = Math.floor(minutes / 60);
  const minuteRemainder = minutes % 60;
  return minuteRemainder ? `${hours}h ${minuteRemainder}min` : `${hours}h`;
}

function roleLabel(role: string | null) {
  switch (role) {
    case "owner":
      return "Proprietário";
    case "admin":
      return "Administrador";
    case "member":
      return "Membro";
    case "requester":
      return "Solicitante";
    default:
      return null;
  }
}

function statusLabel(status: string) {
  switch (status) {
    case "awaiting_approval":
      return "Aguardando aprovação";
    case "pending":
      return "Pendente";
    case "in_progress":
      return "Em andamento";
    case "in_review":
      return "Em revisão";
    case "completed":
      return "Concluída";
    case "failed":
      return "Falhou";
    default:
      return status;
  }
}

function safeHttpUrl(value: string | null) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function factCell(fact: Fact | undefined) {
  if (!fact?.value) return '<td class="fact-cell" width="50%"></td>';
  return `<td class="fact-cell" width="50%" valign="top" style="padding:0 12px 16px 0">
    <p style="margin:0 0 4px;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.06em;text-transform:uppercase;color:#71717a">
      ${escapeHtml(fact.label)}
    </p>
    <p style="margin:0;font-size:${fact.mono ? "12px" : "14px"};font-weight:600;line-height:1.45;color:#18181b;word-break:break-word;${
      fact.mono ? "font-family:ui-monospace,SFMono-Regular,Menlo,monospace" : ""
    }">
      ${escapeHtml(fact.value)}
    </p>
  </td>`;
}

function factsTable(facts: Fact[]) {
  const visible = facts.filter((fact) => fact.value);
  if (!visible.length) return "";
  const rows: string[] = [];
  for (let index = 0; index < visible.length; index += 2) {
    rows.push(`<tr>${factCell(visible[index])}${factCell(visible[index + 1])}</tr>`);
  }
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows.join("")}</table>`;
}

function personCard(
  eyebrow: string,
  email: string | null,
  facts: Fact[],
  accent: "creator" | "executor",
) {
  const marker = accent === "creator" ? "#2563eb" : "#7c3aed";
  return `<td class="person-column" width="50%" valign="top" style="padding:0 6px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
      style="border:1px solid #e4e4e7;border-radius:12px;background:#fafafa">
      <tr>
        <td style="padding:18px">
          <p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${marker}">
            ${escapeHtml(eyebrow)}
          </p>
          <p style="margin:0 0 16px;font-size:15px;font-weight:700;line-height:1.4;color:#18181b;word-break:break-word">
            ${escapeHtml(email ?? "Não identificado")}
          </p>
          ${factsTable(facts)}
        </td>
      </tr>
    </table>
  </td>`;
}

export function renderTaskCompletionEmail(
  context: TaskNotificationContext,
  event: TaskNotificationEvent,
  taskUrl: string,
) {
  const reviewReady = event === "pr_opened";
  const subjectTitle = context.title.replace(/\s+/g, " ").trim().slice(0, 120);
  const subject = reviewReady
    ? `Revisão pronta: ${subjectTitle}`
    : `Task concluída: ${subjectTitle}`;
  const stateLabel = reviewReady ? "PR pronto para revisão" : "Task concluída";
  const stateBackground = reviewReady ? "#fef3c7" : "#dcfce7";
  const stateColor = reviewReady ? "#92400e" : "#166534";
  const safePrUrl = safeHttpUrl(context.prUrl);
  const message = reviewReady
    ? "O trabalho foi entregue e o pull request está pronto para revisão."
    : safePrUrl
      ? "O pull request foi mergeado e a entrega está concluída."
      : "O agente concluiu a entrega diretamente.";

  const creatorFacts: Fact[] = [
    { label: "Cargo", value: roleLabel(context.creatorRole) },
    { label: "Membro desde", value: formatDate(context.creatorMemberSince) },
    { label: "Conta criada", value: formatDate(context.creatorAccountCreatedAt) },
    { label: "ID do usuário", value: context.creatorUserId, mono: true },
  ];
  const executorFacts: Fact[] = [
    { label: "Agente", value: context.agentName },
    { label: "Cargo", value: roleLabel(context.executorRole) },
    { label: "API key", value: context.apiKeyName },
    {
      label: "Prefixo",
      value: context.apiKeyPrefix ? `${context.apiKeyPrefix}…` : null,
      mono: true,
    },
    {
      label: "Estado da chave",
      value:
        context.apiKeyRevoked == null
          ? null
          : context.apiKeyRevoked
            ? "Revogada"
            : "Ativa no momento da consulta",
    },
    { label: "Chave criada", value: formatDate(context.apiKeyCreatedAt) },
    { label: "Último uso", value: formatDate(context.apiKeyLastUsedAt) },
    { label: "Membro desde", value: formatDate(context.executorMemberSince) },
    { label: "Conta criada", value: formatDate(context.executorAccountCreatedAt) },
    { label: "ID do usuário", value: context.executorUserId, mono: true },
    { label: "ID da API key", value: context.apiKeyId, mono: true },
  ];
  const deliveryFacts: Fact[] = [
    { label: "Organização", value: context.organizationName },
    { label: "Sistema", value: context.systemName ?? context.systemSlug },
    { label: "Slug do sistema", value: context.systemSlug, mono: true },
    { label: "Repositório", value: context.repository, mono: true },
    { label: "Status", value: statusLabel(context.status) },
    { label: "Prioridade", value: `P${context.priority}` },
    { label: "Criada em", value: formatDate(context.createdAt) },
    { label: "Iniciada em", value: formatDate(context.startedAt) },
    { label: "Concluída em", value: formatDate(context.completedAt) },
    { label: "Duração", value: formatDuration(context.durationSeconds) },
    {
      label: "Tokens",
      value:
        context.tokensUsed == null
          ? null
          : new Intl.NumberFormat("pt-BR").format(context.tokensUsed),
    },
    { label: "Modelo", value: context.model, mono: true },
    { label: "Esforço", value: context.reasoningEffort },
    {
      label: "Arquivos alterados",
      value: context.filesTouchedCount ? String(context.filesTouchedCount) : null,
    },
    { label: "Branch", value: context.branch, mono: true },
    {
      label: "Commit",
      value: context.commitSha ? context.commitSha.slice(0, 12) : null,
      mono: true,
    },
    {
      label: "Commit base",
      value: context.baseCommitSha ? context.baseCommitSha.slice(0, 12) : null,
      mono: true,
    },
  ];

  const safeTaskUrl = safeHttpUrl(taskUrl);
  const prAction = safePrUrl
    ? `<a class="secondary-action" href="${escapeHtml(safePrUrl)}"
        style="display:inline-block;margin-left:8px;border:1px solid #d4d4d8;color:#18181b;text-decoration:none;font-size:14px;font-weight:700;padding:11px 17px;border-radius:9px">
        Ver pull request
      </a>`
    : "";

  const html = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <style>
      @media only screen and (max-width:620px) {
        .email-shell { padding:16px 8px !important; }
        .email-body { padding:24px 18px !important; }
        .person-column { display:block !important; width:100% !important; padding:0 0 10px !important; }
        .fact-cell { display:block !important; width:100% !important; padding-right:0 !important; }
        .secondary-action { margin:8px 0 0 !important; }
      }
    </style>
  </head>
  <body style="margin:0;background:#f4f4f5;font-family:Inter,Arial,sans-serif;color:#18181b">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
      <tr>
        <td class="email-shell" align="center" style="padding:36px 16px">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
            style="max-width:640px;background:#ffffff;border:1px solid #dedee3;border-radius:16px">
            <tr>
              <td style="height:6px;background:#18181b;border-radius:16px 16px 0 0"></td>
            </tr>
            <tr>
              <td class="email-body" style="padding:32px">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="font-size:13px;font-weight:800;letter-spacing:.12em;color:#52525b">STURNIX</td>
                    <td align="right">
                      <span style="display:inline-block;background:${stateBackground};color:${stateColor};border-radius:999px;padding:6px 10px;font-size:11px;font-weight:800">
                        ${stateLabel}
                      </span>
                    </td>
                  </tr>
                </table>

                <h1 style="margin:24px 0 8px;font-size:25px;line-height:1.25;letter-spacing:-.02em;color:#09090b">
                  ${escapeHtml(context.title)}
                </h1>
                <p style="margin:0 0 26px;font-size:15px;line-height:1.65;color:#52525b">
                  ${message}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 -6px 26px">
                  <tr>
                    ${personCard("Solicitado por", context.creatorEmail, creatorFacts, "creator")}
                    ${personCard("Executado por", context.executorEmail, executorFacts, "executor")}
                  </tr>
                </table>

                <p style="margin:0 0 16px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#52525b">
                  Entrega
                </p>
                ${factsTable(deliveryFacts)}

                <div style="margin-top:10px;padding-top:24px;border-top:1px solid #e4e4e7">
                  <a href="${escapeHtml(safeTaskUrl ?? "#")}"
                    style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 18px;border-radius:9px">
                    Abrir task
                  </a>
                  ${prAction}
                </div>
                <p style="margin:24px 0 0;font-size:11px;line-height:1.5;color:#a1a1aa;word-break:break-all">
                  Task ${escapeHtml(context.id)}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html };
}

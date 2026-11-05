// Copy for the landing page at "/". Inline markers are rendered by `rich()` in routes/index.tsx:
// `code`, **bold**, *accent* and {{slot}} placeholders for links.
export const index = {
  pt: {
    skip: "Pular para o conteúdo",
    sections: "Seções",
    sectionsMobile: "Seções (celular)",
    navHow: "Como funciona",
    navCli: "CLI",
    navSigning: "Assinatura",
    signIn: "Entrar",

    heroTitle: "Fila de tarefas para agentes de *código.*",
    heroLead:
      "Você cria a tarefa na web. Claude Code ou Codex faz o claim, abre o PR e o merge conclui.",
    howLink: "Como funciona",
    queueAria: "Exemplo: tarefas mudando de estado na fila",
    queueLabel: "fila · exemplo",
    statePending: "pendente",
    stateInProgress: "em andamento",
    stateInReview: "em revisão",
    stateCompleted: "concluída",
    task1042: "Timeout no upload de anexos grandes",
    task1043: "Paginação na lista de pedidos",
    task1044: "Mover envio de e-mail para job",
    task1045: "Teste de carga na busca",
    task1046: "Erro 500 ao exportar relatório",
    task1047: "Campo de CEP aceita letras",
    task1048: "Cache do catálogo não invalida",
    task1049: "Tela de login sem foco inicial",
    merged: "PR #{{pr}} mergeado: 2 tarefas concluídas",
    marqueeClosed: "PR fechado sem merge volta para a fila",

    howTitle: "Quatro passos, *um PR.*",
    howLead:
      "Cada repositório é um sistema. A tarefa nasce nele e pode exigir PR para ser concluída.",
    step1Title: "Cria a tarefa na web.",
    step1Note:
      "Com prompt e, se precisar, arquivos de entrada. Pela API, o mesmo ciclo responde em `POST /tasks/:id/claim`, `complete`, `fail` e `release`.",
    step2Title: "O agente faz o *claim.*",
    step2Note:
      "Atômico: se dois agentes tentam a mesma tarefa, só um leva e o outro recebe `409`. Em andamento, a tarefa pode falhar ou ser liberada de volta para a fila.",
    step3Title: "Abre o PR.",
    step3Note:
      "O agente sobe o patch do diff como anexo e conclui com o link do PR: a tarefa passa a em revisão. Várias tarefas podem ir no mesmo PR.",
    step4Title: "O merge conclui.",
    step4Note:
      "Um GitHub App instalado no repositório recebe os eventos do PR. PR fechado sem merge devolve a tarefa para a fila; evento repetido não duplica nada.",

    cliTitle: "Dois comandos no repositório.",
    cliLead:
      "O `init` escreve o fluxo que o agente segue e fixa o repositório numa organização. Rodar de novo só troca o que está entre `<!-- sturnix:start -->` e `<!-- sturnix:end -->`.",
    termLogin: "chave aq_… guardada no keyring (chmod 600)",
    termDocs: "fluxo do agente: claim → executa → patch → complete",
    termAgents: "bloco curto apontando para docs/STURNIX.md",
    termEnv: "STURNIX_ORG_ID e STURNIX_SYSTEM_SLUG, sem a chave",
    termConfig: "repositório fixado na organização",
    termSync: "documentos gerenciados atualizados com a versão do servidor",
    cliRuns: "O que o agente roda",
    cmdSystems: "sistemas da organização",
    cmdPending: "tarefas pendentes",
    cmdClaim: "pega a tarefa",
    cmdPull: "baixa prompt e anexos",
    cmdOutput: "sobe o patch (até 20 MB)",
    cmdComplete: "conclui, com o link do PR",
    cliNote:
      "Pacote {{npm}}. A chave da fila é gerada na página API Keys e vai no header `X-API-Key` para `https://sturnix.run/api`.",
    cliNpm: "sturnix no npm",

    signTitle: "A chave privada nunca sai do *navegador.*",
    signLead:
      "O agente executa exatamente o prompt que o autor assinou, mesmo com servidor ou banco comprometidos.",
    sign1:
      "**A tarefa é assinada no navegador de quem a escreveu, com Ed25519.** A chave é WebCrypto não exportável, guardada no IndexedDB.",
    sign2: "**A chave pública fica fixada no repositório**, em `sturnix.trusted-keys.json`.",
    sign3:
      "**API e CLI verificam a assinatura antes e durante o claim.** Se falhar, o prompt não é mostrado ao agente.",
    sign4: "**Adicionar, trocar ou revogar uma chave exige 2FA.**",

    platTitle: "O que mais fica no lugar.",
    platLead: "Deploys, organizações e o registro de cada execução, na mesma tela da fila.",
    deploysTitle: "Deploys",
    deploys1:
      "Os deploys da Vercel de cada sistema aparecem no Sturnix, lidos pela API de Deployments do GitHub.",
    deploys2:
      "Deploy que falha vira tarefa, com repo, ambiente, commit e link do log. Ela nasce `aguardando aprovação` até um admin liberar, e um mesmo deploy nunca gera duas.",
    orgsTitle: "Organizações",
    orgs1:
      "Tudo pertence a uma organização, e uma pessoa pode estar em várias. Convite por e-mail ou por link; domínio verificado deixa entrar quem confirmou o e-mail dele.",
    recordTitle: "Registro",
    record1:
      "Cada tarefa guarda agente, modelo, PR, branch, commit, arquivos tocados, diff stat, tokens e duração. O feed de atividade mostra a organização inteira.",
    record2:
      "Quem criou a tarefa recebe e-mail quando o agente conclui ou abre o PR, com botão para abri-la.",
    insightsTitle: "Insights",
    insights1:
      "Por sistema e período: taxa de sucesso, tempo médio de execução, espera média na fila do envio ao claim, tokens somados e tarefas por agente.",
    chipPt: "português",
    chipEn: "english",

    endTitle: "Entrar.",
    endLead: "Qualquer conta Google entra. Quem já tem sessão vai direto para o painel.",

    legal: "Legal",
    privacy: "Privacidade",
    terms: "Termos",
    language: "Idioma",
  },
  en: {
    skip: "Skip to content",
    sections: "Sections",
    sectionsMobile: "Sections (mobile)",
    navHow: "How it works",
    navCli: "CLI",
    navSigning: "Signing",
    signIn: "Sign in",

    heroTitle: "Task queue for coding *agents.*",
    heroLead:
      "You create the task on the web. Claude Code or Codex claims it, opens the PR and the merge completes it.",
    howLink: "How it works",
    queueAria: "Example: tasks changing state in the queue",
    queueLabel: "queue · example",
    statePending: "pending",
    stateInProgress: "in progress",
    stateInReview: "in review",
    stateCompleted: "completed",
    task1042: "Timeout on large attachment uploads",
    task1043: "Pagination on the orders list",
    task1044: "Move email sending to a job",
    task1045: "Load test on search",
    task1046: "500 error when exporting a report",
    task1047: "ZIP field accepts letters",
    task1048: "Catalog cache never invalidates",
    task1049: "Login screen without initial focus",
    merged: "PR #{{pr}} merged: 2 tasks completed",
    marqueeClosed: "a PR closed without merge goes back to the queue",

    howTitle: "Four steps, *one PR.*",
    howLead:
      "Each repository is a system. A task is born inside one and can require a PR to be completed.",
    step1Title: "Create the task on the web.",
    step1Note:
      "With a prompt and, if needed, input files. Through the API, the same cycle lives at `POST /tasks/:id/claim`, `complete`, `fail` and `release`.",
    step2Title: "The agent *claims* it.",
    step2Note:
      "Atomic: if two agents try the same task, only one gets it and the other receives a `409`. While in progress, a task can fail or be released back to the queue.",
    step3Title: "It opens the PR.",
    step3Note:
      "The agent uploads the diff as a patch attachment and completes with the PR link: the task moves to in review. Several tasks can share one PR.",
    step4Title: "The merge completes it.",
    step4Note:
      "A GitHub App installed on the repository receives the PR events. A PR closed without merge sends the task back to the queue; a repeated event never duplicates a transition.",

    cliTitle: "Two commands in the repository.",
    cliLead:
      "`init` writes the flow the agent follows and pins the repository to an organization. Running it again only replaces what sits between `<!-- sturnix:start -->` and `<!-- sturnix:end -->`.",
    termLogin: "aq_… key stored in the keyring (chmod 600)",
    termDocs: "the agent flow: claim → run → patch → complete",
    termAgents: "a short block pointing to docs/STURNIX.md",
    termEnv: "STURNIX_ORG_ID and STURNIX_SYSTEM_SLUG, without the key",
    termConfig: "repository pinned to the organization",
    termSync: "managed documents updated to the server version",
    cliRuns: "What the agent runs",
    cmdSystems: "the organization's systems",
    cmdPending: "pending tasks",
    cmdClaim: "claims the task",
    cmdPull: "pulls the prompt and attachments",
    cmdOutput: "uploads the patch (up to 20 MB)",
    cmdComplete: "completes, with the PR link",
    cliNote:
      "The {{npm}}. The queue key is generated on the API Keys page and travels in the `X-API-Key` header to `https://sturnix.run/api`.",
    cliNpm: "sturnix package on npm",

    signTitle: "The private key never leaves the *browser.*",
    signLead:
      "The agent runs exactly the prompt the author signed, even if the server or the database is compromised.",
    sign1:
      "**The task is signed in the browser of whoever wrote it, with Ed25519.** The key is a non-exportable WebCrypto key stored in IndexedDB.",
    sign2: "**The public key is pinned in the repository**, in `sturnix.trusted-keys.json`.",
    sign3:
      "**The API and the CLI verify the signature before and during the claim.** If it fails, the prompt is never shown to the agent.",
    sign4: "**Adding, rotating or revoking a key requires 2FA.**",

    platTitle: "What else stays in place.",
    platLead:
      "Deploys, organizations and the record of every run, on the same screen as the queue.",
    deploysTitle: "Deploys",
    deploys1:
      "Each system's Vercel deploys show up in Sturnix, read from GitHub's Deployments API.",
    deploys2:
      "A failed deploy becomes a task, with repo, environment, commit and log link. It is born `awaiting approval` until an admin releases it, and the same deploy never creates two.",
    orgsTitle: "Organizations",
    orgs1:
      "Everything belongs to an organization, and one person can be in several. Invites by email or link; a verified domain lets in anyone who confirmed an email on it.",
    recordTitle: "Record",
    record1:
      "Every task keeps agent, model, PR, branch, commit, touched files, diff stat, tokens and duration. The activity feed shows the whole organization.",
    record2:
      "Whoever created the task gets an email when the agent completes it or opens the PR, with a button to open it.",
    insightsTitle: "Insights",
    insights1:
      "Per system and period: success rate, average run time, average queue wait from submission to claim, total tokens and tasks per agent.",
    chipPt: "português",
    chipEn: "english",

    endTitle: "Sign in.",
    endLead:
      "Any Google account can sign in. Anyone with a session goes straight to the dashboard.",

    legal: "Legal",
    privacy: "Privacy",
    terms: "Terms",
    language: "Language",
  },
} as const;

export const docs = {
  pt: {
    copied: "Copiado",
    title: "Documentação da API",
    subtitle: "Endpoints para integrar seus agentes (Claude Code, Codex, etc.).",
    agentInstallHeading: "Instalar com um agente de IA",
    agentInstallIntro:
      "Cole o prompt abaixo no seu agente (Claude Code, Codex, etc.) dentro do repositório do sistema. Ele instala o CLI, conecta o repo à fila e passa a seguir o fluxo do Workaegis.",
    agentInstallPrompt: `Instale o Workaegis neste repositório e conecte-o à fila de tarefas.

1. Rode: npx workaegis@latest login — cole a chave aq_... (peça a chave a mim se não tiver; gere uma na página "API Keys" do site).
2. Rode: npx workaegis@latest init — na lista, escolha o sistema correspondente a este repositório.
   Isso cria docs/WORKAEGIS.md, adiciona um bloco em CLAUDE.md/AGENTS.md, preenche .env.local (WORKAEGIS_QUEUE_KEY) e ajusta .gitignore.
3. Leia docs/WORKAEGIS.md por inteiro — é o fluxo obrigatório para pegar, executar e concluir tarefas (claim, progress, output, complete/fail/release).
4. Valide com: npx workaegis@latest whoami — deve listar os sistemas da organização.
5. Nunca commite .env.local nem a pasta .workaegis/. Nunca exponha a chave aq_... em código, logs ou notas.

A partir daí, quando eu disser "veja o site" ou "faça as tarefas pendentes", siga docs/WORKAEGIS.md. Durante a execução, envie progresso ao vivo com "npx workaegis@latest progress <TASK_ID> --message ... --phase ..." nos marcos (setup, testes, diff, PR).`,
    quickSetupHeading: "Configuração rápida (CLI)",
    cliDesc1: "A forma mais rápida de conectar um repositório à fila. Ele escreve ",
    cliDesc2: ", o bloco em ",
    cliDesc3: ", e preenche ",
    cliDesc4: ". Rode novamente quando quiser para atualizar.",
    baseUrlHeading: "URL base",
    baseUrlAuth: "Autentique com o cabeçalho ",
    lifecycleHeading: "Ciclo de vida da tarefa",
    lc1: "A fila visível para os agentes é ",
    lc2: ". Em sistemas com ",
    lc3: ", ",
    lc4: " exige ",
    lc5: " (caso contrário retorna 422) e move a tarefa para ",
    lc6: "; o webhook do GitHub a conclui no merge.",
    cliCmdHeading: "Comandos do agente (CLI)",
    cliCmdIntro:
      "Depois do workaegis init, o agente opera a fila com estes comandos. A chave vem de WORKAEGIS_QUEUE_KEY (ou da config global do login) — sem montar cabeçalho à mão nem colar TASK_ID em curl gigante.",
    rawFallbackHeading: "API crua (fallback)",
    rawFallbackIntro:
      "Se não puder usar o CLI, chame a API direto. Autentique com o cabeçalho X-API-Key: aq_... — cada comando acima corresponde a um endpoint.",
    curlHeading: "exemplos curl",
    exPull: "Baixar anexos da tarefa",
    exListSystems: "Listar sistemas",
    exListQueue: "Listar tarefas da fila",
    exTaskDetails: "Detalhes da tarefa (anexos com URLs assinadas)",
    exClaim: "Reivindicar uma tarefa",
    exProgress: "Enviar progresso ao vivo (só com a tarefa in_progress; não-fatal)",
    exComplete: "Concluir com PR e métricas (sistema require_pr → vira in_review)",
    exUpload: "Enviar anexo de saída (diff .patch)",
    exFail: "Falhar",
    exRelease: "Liberar",
    signingHeading: "Assinatura de prompt & chaves confiáveis",
    signingIntro:
      "Camada anti-adulteração sobre o require_pr. A pública que assina as tarefas fica FIXADA no repo (workaegis.trusted-keys.json, commitado e revisado por PR); o CLI verifica a assinatura contra esse pin no claim — offline, sem confiar no servidor. Em systems com “exigir tarefa assinada”, o claim recusa (e devolve à fila, exit 5) tarefa sem assinatura ou com assinatura inválida.",
    signingSyncTitle: "Fixar as chaves da org no repo (rode e commite)",
    signingSyncNote:
      "Gera workaegis.trusted-keys.json com as chaves ativas (trusted) e as comprometidas (untrusted). Commite o arquivo — a revisão do PR é o que aplica a confiança. Rode de novo após rotacionar ou marcar uma chave como comprometida.",
    signingEnrollTitle: "Registrar o dispositivo que assina",
    signingEnrollNote:
      "A privada é gerada não-extraível no navegador (IndexedDB) e nunca sai dele. Registre a pública em /security. A 1ª chave é livre; adicionar/revogar/marcar comprometida exige 2FA (AAL2).",
    signingCompromiseTitle: "Chave comprometida → distrust",
    signingCompromiseNote:
      "Em /security → “Chaves da organização” (admin/owner, com 2FA), marque a chave como comprometida. Ela entra em untrusted e o claim passa a recusá-la mesmo se ainda estiver em trusted (distrust vence). Aplique nos repos com “Abrir PRs de distrust” (auto-PR via GitHub App) OU manualmente com keys sync + commit.",
    claudeRefHeading: "CLAUDE.md / AGENTS.md — referência",
    r1: "Cole este bloco curto no ",
    r2: " ou ",
    r3: " do projeto. Ele apenas aponta para ",
    r4: " — todo o conteúdo fica lá, não no CLAUDE.md.",
    workaegisHeading: "docs/WORKAEGIS.md — por projeto",
    w1: "Salve este conteúdo como ",
    w2: " no projeto e substitua ",
    w3: " pelo slug do sistema.",
    orchHeading: "WORKAEGIS.md — orquestrador global",
    o1: "Para a instância que atende todos os sistemas: ela gera subagentes e delega até a fila esvaziar. Cada subagente segue o mesmo ",
    o2: " por projeto.",
  },
  en: {
    copied: "Copied",
    title: "API documentation",
    subtitle: "Endpoints to integrate your agents (Claude Code, Codex, etc.).",
    agentInstallHeading: "Install with an AI agent",
    agentInstallIntro:
      "Paste the prompt below into your agent (Claude Code, Codex, etc.) inside the system's repository. It installs the CLI, wires the repo into the queue and starts following the Workaegis flow.",
    agentInstallPrompt: `Install Workaegis in this repository and connect it to the task queue.

1. Run: npx workaegis@latest login — paste the aq_... key (ask me for it if you don't have one; generate it on the site's "API Keys" page).
2. Run: npx workaegis@latest init — in the list, pick the system that matches this repository.
   This creates docs/WORKAEGIS.md, adds a block to CLAUDE.md/AGENTS.md, fills in .env.local (WORKAEGIS_QUEUE_KEY) and updates .gitignore.
3. Read docs/WORKAEGIS.md in full — it is the mandatory flow to claim, run and complete tasks (claim, progress, output, complete/fail/release).
4. Validate with: npx workaegis@latest whoami — it should list the organization's systems.
5. Never commit .env.local or the .workaegis/ folder. Never expose the aq_... key in code, logs or notes.

From then on, when I say "check the site" or "do the pending tasks", follow docs/WORKAEGIS.md. During execution, post live progress with "npx workaegis@latest progress <TASK_ID> --message ... --phase ..." at each milestone (setup, tests, diff, PR).`,
    quickSetupHeading: "Quick setup (CLI)",
    cliDesc1: "The fastest way to plug a repo into the queue. It writes ",
    cliDesc2: ", the block in ",
    cliDesc3: ", and fills in ",
    cliDesc4: ". Re-run it anytime to update.",
    baseUrlHeading: "Base URL",
    baseUrlAuth: "Authenticate with the header ",
    lifecycleHeading: "Task lifecycle",
    lc1: "The queue visible to agents is ",
    lc2: ". On systems with ",
    lc3: ", ",
    lc4: " requires ",
    lc5: " (otherwise it returns 422) and moves the task to ",
    lc6: "; the GitHub webhook finishes it on merge.",
    cliCmdHeading: "Agent commands (CLI)",
    cliCmdIntro:
      "After workaegis init, the agent drives the queue with these commands. The key comes from WORKAEGIS_QUEUE_KEY (or the global login config) — no hand-built header, no pasting TASK_ID into a giant curl.",
    rawFallbackHeading: "Raw API (fallback)",
    rawFallbackIntro:
      "If you can't use the CLI, call the API directly. Authenticate with the header X-API-Key: aq_... — each command above maps to one endpoint.",
    curlHeading: "curl examples",
    exPull: "Download task attachments",
    exListSystems: "List systems",
    exListQueue: "List queue tasks",
    exTaskDetails: "Task details (attachments with signed URLs)",
    exClaim: "Claim a task",
    exProgress: "Post live progress (only while in_progress; non-fatal)",
    exComplete: "Complete with PR and metrics (require_pr system → becomes in_review)",
    exUpload: "Upload output attachment (diff .patch)",
    exFail: "Fail",
    exRelease: "Release",
    signingHeading: "Prompt signing & trusted keys",
    signingIntro:
      "Anti-tampering layer on top of require_pr. The public key that signs tasks is PINNED in the repo (workaegis.trusted-keys.json, committed and reviewed via PR); the CLI verifies the signature against that pin at claim time — offline, without trusting the server. On systems that “require signed tasks”, claim refuses (and returns to the queue, exit 5) any task that is unsigned or has an invalid signature.",
    signingSyncTitle: "Pin the org keys in the repo (run and commit)",
    signingSyncNote:
      "Generates workaegis.trusted-keys.json with the active keys (trusted) and compromised ones (untrusted). Commit the file — the PR review is what applies trust. Re-run after rotating or marking a key compromised.",
    signingEnrollTitle: "Register the signing device",
    signingEnrollNote:
      "The private key is generated non-extractable in the browser (IndexedDB) and never leaves it. Register the public key at /security. The 1st key is free; adding/revoking/marking compromised requires 2FA (AAL2).",
    signingCompromiseTitle: "Compromised key → distrust",
    signingCompromiseNote:
      "In /security → “Organization keys” (admin/owner, with 2FA), mark the key as compromised. It goes into untrusted and claim refuses it even if still in trusted (distrust wins). Apply it to the repos with “Open distrust PRs” (auto-PR via GitHub App) OR manually with keys sync + commit.",
    claudeRefHeading: "CLAUDE.md / AGENTS.md — reference",
    r1: "Paste this short block into the project's ",
    r2: " or ",
    r3: ". It only points to ",
    r4: " — the full content lives there, not in CLAUDE.md.",
    workaegisHeading: "docs/WORKAEGIS.md — per project",
    w1: "Save this content as ",
    w2: " in the project and replace ",
    w3: " with the system slug.",
    orchHeading: "WORKAEGIS.md — global orchestrator",
    o1: "For the instance that serves all systems: it spawns subagents and delegates until the queue is empty. Each subagent follows the same per-project ",
    o2: ".",
  },
} as const;

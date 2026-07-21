export const github = {
  pt: {
    appInstalled: "GitHub App instalado!",
    pageTitle: "Integrações",
    sectionGithubTitle: "GitHub",
    sectionVercelTitle: "Vercel",
    title: "Integração GitHub",
    intro:
      "Instale o App da plataforma nos repositórios de {{name}}. PRs mergeados concluem as tarefas desta organização automaticamente.",
    step1Title: "GitHub App da plataforma",
    createdLabel: "Criado",
    appLabel: "App",
    registeredBy: " registrado por {{org}}",
    credentialsProtected: ". As credenciais globais ficam protegidas no Supabase.",
    openAppOnGithub: "Abrir o App no GitHub",
    deploymentsPermissionNote:
      'Para descobrir deploys da Vercel, o App usa apenas "Deployments: leitura" e o evento "Deployment status". Apps existentes precisam ter essa permissão aprovada uma vez nas configurações do GitHub.',
    createAppDescription:
      "Crie uma única vez o GitHub App usado pela plataforma. O GitHub configurará webhook, permissões e URLs de setup pelo manifest.",
    createGithubApp: "Criar GitHub App",
    appNotCreated:
      "O App ainda não foi criado. Um administrador da organização precisa iniciar o fluxo.",
    step2Title: "Organizações e repositórios conectados",
    accountConnected: "conta conectada",
    accountsConnected: "contas conectadas",
    step2Description:
      "A seleção dos repositórios é feita no GitHub. Você pode conectar mais de uma organização GitHub a {{name}}.",
    githubAccount: "Conta GitHub",
    connectedOn: "Conectada em {{date}}",
    manage: "Gerenciar",
    connectAnotherOrg: "Conectar outra organização do GitHub",
    installOnRepos: "Instalar nos repositórios",
    step3Title: "Apontar cada sistema para o repositório",
    step3Before: "Na página de cada sistema, clique em ",
    step3Configure: "Configurar",
    step3After:
      " e preencha o repositório usando a lista das organizações conectadas. O ciclo fica: agente abre PR → tarefa em revisão → merge → concluída.",
    step4Title: "Integração Vercel",
    step4Description:
      "Conecte a Vercel para cruzar o commit de cada tarefa com o deployment correspondente (leitura apenas: Deployments e Projects).",
    vercelConnected: "Conectado",
    vercelConnectedTeam: "Time conectado: {{team}}",
    connectVercel: "Conectar Vercel",
    reconnectVercel: "Reconectar Vercel",
    vercelConnectError: "Não foi possível iniciar a conexão com a Vercel.",
    vercelInstalled: "Vercel conectada!",
  },
  en: {
    appInstalled: "GitHub App installed!",
    pageTitle: "Integrations",
    sectionGithubTitle: "GitHub",
    sectionVercelTitle: "Vercel",
    title: "GitHub integration",
    intro:
      "Install the platform App on {{name}}'s repositories. Merged PRs automatically complete this organization's tasks.",
    step1Title: "Platform GitHub App",
    createdLabel: "Created",
    appLabel: "App",
    registeredBy: " registered by {{org}}",
    credentialsProtected: ". Global credentials stay protected in Supabase.",
    openAppOnGithub: "Open the App on GitHub",
    deploymentsPermissionNote:
      'To discover Vercel deployments, the App only uses "Deployments: read" and the "Deployment status" event. Existing Apps need this permission approved once in GitHub settings.',
    createAppDescription:
      "Create the GitHub App used by the platform once. GitHub will configure the webhook, permissions and setup URLs from the manifest.",
    createGithubApp: "Create GitHub App",
    appNotCreated:
      "The App hasn't been created yet. An organization admin needs to start the flow.",
    step2Title: "Connected organizations and repositories",
    accountConnected: "account connected",
    accountsConnected: "accounts connected",
    step2Description:
      "Repository selection is done on GitHub. You can connect more than one GitHub organization to {{name}}.",
    githubAccount: "GitHub account",
    connectedOn: "Connected on {{date}}",
    manage: "Manage",
    connectAnotherOrg: "Connect another GitHub organization",
    installOnRepos: "Install on repositories",
    step3Title: "Point each system to its repository",
    step3Before: "On each system's page, click ",
    step3Configure: "Configure",
    step3After:
      " and fill in the repository using the list of connected organizations. The cycle: agent opens PR → task in review → merge → completed.",
    step4Title: "Vercel integration",
    step4Description:
      "Connect Vercel to cross-reference each task's commit with its deployment (read-only: Deployments and Projects).",
    vercelConnected: "Connected",
    vercelConnectedTeam: "Connected team: {{team}}",
    connectVercel: "Connect Vercel",
    reconnectVercel: "Reconnect Vercel",
    vercelConnectError: "Could not start the Vercel connection.",
    vercelInstalled: "Vercel connected!",
  },
} as const;

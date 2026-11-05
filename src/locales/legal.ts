// Copy for the public legal pages (/privacy and /eula).
export const CONTACT_EMAIL = "contato@sturnix.run";

export const legal = {
  pt: {
    updated: "Última atualização: novembro de 2026.",
    language: "Idioma",
    back: "Voltar ao início",

    privacyTitle: "Política de privacidade — Sturnix",
    privacyIntro:
      "Esta página descreve como o Sturnix trata dados ao integrar com serviços de terceiros, como GitHub e Vercel.",
    privacyH1: "1. Dados coletados",
    privacyP1:
      "Login: e-mail e identificador da sua conta Google. Uso do produto: tarefas, prompts, anexos e dados de execução (commit, consumo de tokens, duração) que sua organização cria.",
    privacyH2: "2. Integração com a Vercel",
    privacyP2:
      "Ao conectar a integração da Vercel, guardamos o acesso concedido e a identificação do time ou projeto autorizado, apenas para consultar o histórico de deploys (somente leitura). Esse acesso fica guardado nos servidores do Sturnix: nunca é exibido no navegador nem fica disponível para outras organizações.",
    privacyH3: "3. Compartilhamento",
    privacyP3:
      "Não vendemos nem compartilhamos dados com terceiros além do necessário para operar as integrações que você mesmo conectou (GitHub e Vercel).",
    privacyH4: "4. Retenção e exclusão",
    privacyP4:
      "Os dados de uma organização podem ser removidos a pedido do dono da organização, incluindo os acessos das integrações conectadas.",
    privacyH5: "5. Contato",
    privacyContact: "Dúvidas sobre privacidade:",

    termsTitle: "Termos de uso — Sturnix",
    termsIntro:
      "O Sturnix é uma fila de tarefas para agentes de código, oferecida às organizações que o utilizam por convite ou criação de conta. Ao usar o Sturnix, você concorda com os termos abaixo.",
    termsH1: "1. Uso do serviço",
    termsP1:
      "O acesso é restrito a usuários com login e vinculados a uma organização. Cada organização é responsável pelos dados que insere (tarefas, prompts, anexos) e pelas integrações que conecta (GitHub, Vercel).",
    termsH2: "2. Integrações de terceiros",
    termsP2:
      "Ao conectar a integração da Vercel, o Sturnix lê os deploys dos projetos autorizados para relacioná-los com as tarefas executadas pelos agentes. Nada é alterado nos seus projetos da Vercel: o acesso pedido é somente leitura.",
    termsH3: "3. Limitação de responsabilidade",
    termsP3:
      'O Sturnix é fornecido "como está", sem garantias. O código gerado e os pull requests abertos por agentes de IA continuam sob revisão e responsabilidade da organização que os executa.',
    termsH4: "4. Contato",
    termsContact: "Dúvidas sobre estes termos:",
  },
  en: {
    updated: "Last updated: November 2026.",
    language: "Language",
    back: "Back to home",

    privacyTitle: "Privacy policy — Sturnix",
    privacyIntro:
      "This page describes how Sturnix handles data when integrating with third-party services such as GitHub and Vercel.",
    privacyH1: "1. Data we collect",
    privacyP1:
      "Sign-in: the email and identifier of your Google account. Product usage: tasks, prompts, attachments and run data (commit, token usage, duration) created by your organization.",
    privacyH2: "2. Vercel integration",
    privacyP2:
      "When you connect the Vercel integration, we store the access you granted and the identifier of the authorized team or project, only to read the deploy history (read-only). This access stays on Sturnix's servers: it is never shown in the browser and is never available to other organizations.",
    privacyH3: "3. Sharing",
    privacyP3:
      "We do not sell data or share it with third parties beyond what is needed to run the integrations you connected yourself (GitHub and Vercel).",
    privacyH4: "4. Retention and deletion",
    privacyP4:
      "An organization's data can be deleted at the request of the organization's owner, including the access granted to connected integrations.",
    privacyH5: "5. Contact",
    privacyContact: "Privacy questions:",

    termsTitle: "Terms of use — Sturnix",
    termsIntro:
      "Sturnix is a task queue for coding agents, offered to the organizations that use it by invitation or by creating an account. By using Sturnix, you agree to the terms below.",
    termsH1: "1. Use of the service",
    termsP1:
      "Access is restricted to signed-in users who belong to an organization. Each organization is responsible for the data it enters (tasks, prompts, attachments) and for the integrations it connects (GitHub, Vercel).",
    termsH2: "2. Third-party integrations",
    termsP2:
      "When you connect the Vercel integration, Sturnix reads the deploys of the authorized projects to match them with the tasks run by the agents. Nothing is changed in your Vercel projects: the requested access is read-only.",
    termsH3: "3. Limitation of liability",
    termsP3:
      'Sturnix is provided "as is", without warranties. Code generated and pull requests opened by AI agents remain under the review and responsibility of the organization that runs them.',
    termsH4: "4. Contact",
    termsContact: "Questions about these terms:",
  },
} as const;

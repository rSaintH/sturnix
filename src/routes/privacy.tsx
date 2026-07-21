import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  ssr: false,
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-6 py-12 text-sm leading-relaxed text-foreground">
      <h1 className="text-2xl font-semibold tracking-tight">Política de privacidade — Workaegis</h1>
      <p className="text-muted-foreground">Última atualização: julho de 2026.</p>

      <p>
        Esta página descreve como o Workaegis trata dados ao integrar com serviços de terceiros,
        como GitHub e Vercel.
      </p>

      <h2 className="text-lg font-semibold">1. Dados coletados</h2>
      <p>
        Login: e-mail e identificador da conta Google, via autenticação nativa do Supabase. Uso do
        produto: tarefas, prompts, anexos e metadados de execução (commit, tokens, duração) que sua
        organização cria.
      </p>

      <h2 className="text-lg font-semibold">2. Integração com a Vercel</h2>
      <p>
        Ao conectar a integração da Vercel, armazenamos o token de acesso da instalação e o
        identificador do time/projeto autorizado, exclusivamente para consultar o histórico de
        deployments (leitura). Esse token não é exposto ao frontend nem a outras organizações — fica
        restrito ao backend do Workaegis (service role).
      </p>

      <h2 className="text-lg font-semibold">3. Compartilhamento</h2>
      <p>
        Não vendemos nem compartilhamos dados com terceiros fora do necessário para operar as
        integrações que você mesmo conectou (GitHub App, Integration da Vercel).
      </p>

      <h2 className="text-lg font-semibold">4. Retenção e exclusão</h2>
      <p>
        Dados de uma organização podem ser removidos mediante solicitação do owner da organização,
        incluindo tokens de integrações conectadas.
      </p>

      <h2 className="text-lg font-semibold">5. Contato</h2>
      <p>
        Dúvidas sobre privacidade:{" "}
        <a href="mailto:rafael.cardona@giacomoni.com.br" className="text-primary hover:underline">
          rafael.cardona@giacomoni.com.br
        </a>
        .
      </p>
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/eula")({
  ssr: false,
  component: EulaPage,
});

function EulaPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-6 py-12 text-sm leading-relaxed text-foreground">
      <h1 className="text-2xl font-semibold tracking-tight">Termos de uso — Workaegis</h1>
      <p className="text-muted-foreground">Última atualização: julho de 2026.</p>

      <p>
        Workaegis é uma fila de tarefas para agentes de código, operada para organizações que a
        utilizam mediante convite ou criação de conta. Ao usar o Workaegis, você concorda com os
        termos abaixo.
      </p>

      <h2 className="text-lg font-semibold">1. Uso do serviço</h2>
      <p>
        O acesso é restrito a usuários autenticados vinculados a uma organização. Cada organização é
        responsável pelos dados que insere (tarefas, prompts, anexos) e pelas integrações que
        conecta (GitHub, Vercel).
      </p>

      <h2 className="text-lg font-semibold">2. Integrações de terceiros</h2>
      <p>
        Ao conectar a integração da Vercel, o Workaegis lê deployments dos projetos autorizados para
        cruzá-los com as tarefas executadas pelos agentes. Nenhuma ação de escrita é feita nos seus
        projetos Vercel — o acesso solicitado é somente leitura (Deployments e Projects).
      </p>

      <h2 className="text-lg font-semibold">3. Limitação de responsabilidade</h2>
      <p>
        O Workaegis é fornecido "como está", sem garantias. O uso de agentes de IA para gerar código
        e abrir pull requests permanece sob revisão e responsabilidade da organização que os
        executa.
      </p>

      <h2 className="text-lg font-semibold">4. Contato</h2>
      <p>
        Dúvidas sobre estes termos:{" "}
        <a href="mailto:rafael.cardona@giacomoni.com.br" className="text-primary hover:underline">
          rafael.cardona@giacomoni.com.br
        </a>
        .
      </p>
    </div>
  );
}

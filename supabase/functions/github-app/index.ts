// AgentQueue — fluxo de criação do GitHub App via manifest.
// O site envia o manifest para o GitHub; o GitHub redireciona para
// /callback com um código temporário, que é trocado pelas credenciais
// do App (app_id, PEM, webhook_secret). Depois da instalação, o GitHub
// chama /setup com o installation_id.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function sb() {
  return createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function htmlPage(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
main{max-width:480px;padding:2rem;text-align:center}a{color:#8ab4f8}</style></head>
<body><main><h1>${title}</h1><p>${body}</p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  let path = url.pathname.replace(/^\/functions\/v1/, "");
  path = path.replace(/^\/github-app/, "") || "/";

  // GET /callback?code=...&state=<origin do site>
  // Redirecionado pelo GitHub após o admin criar o App via manifest.
  if (req.method === "GET" && path === "/callback") {
    const code = url.searchParams.get("code");
    const siteOrigin = url.searchParams.get("state") ?? "";
    if (!code) return htmlPage("Erro", "Parâmetro <code>code</code> ausente.", 400);

    const db = sb();
    const { data: existing } = await db
      .from("github_app")
      .select("app_id")
      .eq("id", 1)
      .maybeSingle();
    if (existing?.app_id) {
      return htmlPage(
        "App já configurado",
        "Já existe um GitHub App registrado para este site. Remova o registro no banco antes de criar outro.",
        409,
      );
    }

    // Troca o código temporário pelas credenciais do App recém-criado.
    // GitHub exige User-Agent em toda request; o code é de uso único e
    // expira em ~1h.
    const ghRes = await fetch(`https://api.github.com/app-manifest/${code}/conversions`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "AgentQueue",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!ghRes.ok) {
      const detail = await ghRes.text();
      console.error("manifest conversion failed", ghRes.status, "code_len", code.length, detail);
      const hint =
        ghRes.status === 404
          ? "O código de criação expirou ou já foi usado (ele vale por poucos minutos e uma única vez). Volte ao AgentQueue e clique em \"Criar GitHub App\" novamente. Se você já criou um App na organização, apague-o em Settings → Developer settings → GitHub Apps antes de refazer."
          : detail;
      return htmlPage("Erro na conversão", `GitHub respondeu ${ghRes.status}. ${hint}`, 502);
    }
    const app = (await ghRes.json()) as {
      id: number;
      slug: string;
      html_url: string;
      pem: string;
      webhook_secret: string;
      client_id: string;
      client_secret: string;
      owner?: { login?: string };
    };

    const { error: pubErr } = await db.from("github_app").upsert({
      id: 1,
      app_id: app.id,
      slug: app.slug,
      html_url: app.html_url,
      org: app.owner?.login ?? null,
      site_origin: siteOrigin || null,
    });
    if (pubErr) return htmlPage("Erro", pubErr.message, 500);
    const { error: secErr } = await db.from("github_app_secrets").upsert({
      id: 1,
      pem: app.pem,
      webhook_secret: app.webhook_secret,
      client_id: app.client_id,
      client_secret: app.client_secret,
    });
    if (secErr) return htmlPage("Erro", secErr.message, 500);

    // Segue direto para a tela de instalação do App nos repositórios.
    return Response.redirect(`https://github.com/apps/${app.slug}/installations/new`, 302);
  }

  // GET /setup?installation_id=...&setup_action=install
  // Chamado pelo GitHub após o admin instalar o App.
  if (req.method === "GET" && path === "/setup") {
    const installationId = url.searchParams.get("installation_id");
    const db = sb();
    const { data: app } = await db
      .from("github_app")
      .select("site_origin")
      .eq("id", 1)
      .maybeSingle();

    if (installationId) {
      await db
        .from("github_app")
        .update({
          installation_id: Number(installationId),
          installed_at: new Date().toISOString(),
        })
        .eq("id", 1);
    }

    if (app?.site_origin) {
      return Response.redirect(`${app.site_origin}/github?installed=1`, 302);
    }
    return htmlPage(
      "Instalação concluída",
      "O GitHub App foi instalado. Pode fechar esta aba e voltar ao AgentQueue.",
    );
  }

  return htmlPage("Não encontrado", "Rota inválida.", 404);
});

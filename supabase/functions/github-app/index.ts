// Workaegis — fluxo de criação do GitHub App via manifest.
// O site envia o manifest para o GitHub; o GitHub redireciona para
// /callback com um código temporário, que é trocado pelas credenciais
// do App (app_id, PEM, webhook_secret). Depois da instalação, o GitHub
// chama /setup com o installation_id.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import jwt from "npm:jsonwebtoken@9.0.2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};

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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function listInstallationRepositories(req: Request) {
  const authorization = req.headers.get("Authorization") ?? "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "");
  if (!accessToken) return json({ error: "unauthorized" }, 401);

  let body: { org_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);

  const db = sb();
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "unauthorized" }, 401);

  const { data: membership } = await db
    .from("org_members")
    .select("role")
    .eq("org_id", body.org_id)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (!membership) return json({ error: "forbidden" }, 403);

  const [{ data: installations }, { data: app }, { data: secrets }] = await Promise.all([
    db
      .from("github_installations")
      .select("installation_id, account_login")
      .eq("org_id", body.org_id)
      .order("installed_at"),
    db.from("github_app").select("app_id, slug").eq("id", 1).maybeSingle(),
    db.from("github_app_secrets").select("pem").eq("id", 1).maybeSingle(),
  ]);

  if (!installations?.length) {
    return json({ installations: [], app_slug: app?.slug ?? null, repositories: [] });
  }
  if (!app?.app_id || !secrets?.pem) {
    return json({ error: "github_app_not_configured" }, 503);
  }

  const now = Math.floor(Date.now() / 1000);
  const appJwt = jwt.sign({ iat: now - 60, exp: now + 9 * 60 }, secrets.pem, {
    algorithm: "RS256",
    issuer: String(app.app_id),
  });
  const repositories: Array<{
    id: number;
    full_name: string;
    private: boolean;
    account_login: string | null;
  }> = [];
  for (const installation of installations) {
    const repositoryStart = repositories.length;
    const tokenResponse = await fetch(
      `https://api.github.com/app/installations/${installation.installation_id}/access_tokens`,
      {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${appJwt}`,
          "User-Agent": "Workaegis",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      },
    );
    if (!tokenResponse.ok) {
      console.error("installation token failed", tokenResponse.status, await tokenResponse.text());
      return json({ error: "github_installation_unavailable" }, 502);
    }
    const { token } = (await tokenResponse.json()) as { token: string };

    for (let page = 1; ; page += 1) {
      const repositoriesResponse = await fetch(
        `https://api.github.com/installation/repositories?per_page=100&page=${page}`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "Workaegis",
            "X-GitHub-Api-Version": "2022-11-28",
          },
        },
      );
      if (!repositoriesResponse.ok) {
        console.error(
          "repository list failed",
          repositoriesResponse.status,
          await repositoriesResponse.text(),
        );
        return json({ error: "github_repositories_unavailable" }, 502);
      }
      const pageData = (await repositoriesResponse.json()) as {
        repositories: Array<{ id: number; full_name: string; private: boolean }>;
      };
      repositories.push(
        ...pageData.repositories.map((repository) => ({
          ...repository,
          account_login: installation.account_login,
        })),
      );
      if (pageData.repositories.length < 100) break;
    }

    const inferredAccount =
      installation.account_login ?? repositories[repositoryStart]?.full_name.split("/")[0] ?? null;
    for (let index = repositoryStart; index < repositories.length; index += 1) {
      repositories[index].account_login = inferredAccount;
    }
    if (!installation.account_login && inferredAccount) {
      await db
        .from("github_installations")
        .update({ account_login: inferredAccount })
        .eq("installation_id", installation.installation_id);
      installation.account_login = inferredAccount;
    }
  }

  return json({
    installations: installations.map((installation) => ({
      id: installation.installation_id,
      account_login: installation.account_login,
    })),
    app_slug: app.slug,
    repositories: repositories.sort((a, b) => a.full_name.localeCompare(b.full_name)),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  let path = url.pathname.replace(/^\/functions\/v1/, "");
  path = path.replace(/^\/github-app/, "") || "/";

  if (req.method === "POST" && path === "/") {
    let clonedBody: { action?: string } = {};
    try {
      clonedBody = await req.clone().json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (clonedBody.action === "list_repositories") {
      return listInstallationRepositories(req);
    }
    return json({ error: "invalid_action" }, 400);
  }

  // GET /callback?code=...&state=<origin do site>::<org_id>
  // Redirecionado pelo GitHub após o admin criar o App via manifest.
  if (req.method === "GET" && path === "/callback") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state") ?? "";
    const separator = state.lastIndexOf("::");
    const siteOrigin = separator >= 0 ? state.slice(0, separator) : "";
    const orgId = separator >= 0 ? state.slice(separator + 2) : "";
    if (!code) return htmlPage("Erro", "Parâmetro <code>code</code> ausente.", 400);
    if (!siteOrigin || !orgId)
      return htmlPage("Erro", "Parâmetro <code>state</code> inválido.", 400);

    const db = sb();

    // Troca o código IMEDIATAMENTE — ele é de uso único e expira rápido.
    // O check de "já configurado" fica depois, para não gastar tempo antes.
    // GitHub exige User-Agent em toda request.
    const ghRes = await fetch(`https://api.github.com/app-manifest/${code}/conversions`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Workaegis",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!ghRes.ok) {
      const detail = await ghRes.text();
      console.error("manifest conversion failed", ghRes.status, "code_len", code.length, detail);
      const hint =
        ghRes.status === 404
          ? 'O código de criação expirou ou já foi usado (ele vale por poucos minutos e uma única vez). Volte ao Workaegis e clique em "Criar GitHub App" novamente. Se você já criou um App na organização, apague-o em Settings → Developer settings → GitHub Apps antes de refazer.'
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
    return Response.redirect(
      `https://github.com/apps/${app.slug}/installations/new?state=${encodeURIComponent(orgId)}`,
      302,
    );
  }

  // GET /setup?installation_id=...&setup_action=install
  // Chamado pelo GitHub após o admin instalar o App.
  if (req.method === "GET" && path === "/setup") {
    const installationId = url.searchParams.get("installation_id");
    const orgId = url.searchParams.get("state");
    const db = sb();
    const { data: app } = await db
      .from("github_app")
      .select("site_origin")
      .eq("id", 1)
      .maybeSingle();

    if (!orgId) {
      return htmlPage(
        "Instalação sem organização",
        "Refaça a instalação a partir da página de GitHub do Workaegis para vinculá-la à organização correta.",
        400,
      );
    }

    if (installationId) {
      const { error } = await db.from("github_installations").upsert(
        {
          org_id: orgId,
          installation_id: Number(installationId),
          account_login: null,
          installed_at: new Date().toISOString(),
        },
        { onConflict: "installation_id" },
      );
      if (error) return htmlPage("Erro", error.message, 500);
    }

    if (app?.site_origin) {
      return Response.redirect(`${app.site_origin}/github?installed=1`, 302);
    }
    return htmlPage(
      "Instalação concluída",
      "O GitHub App foi instalado. Pode fechar esta aba e voltar ao Workaegis.",
    );
  }

  return htmlPage("Não encontrado", "Rota inválida.", 404);
});

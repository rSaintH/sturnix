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

const githubHeaders = (token: string) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "User-Agent": "Workaegis",
  "X-GitHub-Api-Version": "2022-11-28",
});

async function createAppJwt(db: ReturnType<typeof sb>) {
  const [{ data: app }, { data: secrets }] = await Promise.all([
    db.from("github_app").select("app_id, slug").eq("id", 1).maybeSingle(),
    db.from("github_app_secrets").select("pem").eq("id", 1).maybeSingle(),
  ]);
  if (!app?.app_id || !secrets?.pem) return null;
  const now = Math.floor(Date.now() / 1000);
  return {
    jwt: jwt.sign({ iat: now - 60, exp: now + 9 * 60 }, secrets.pem, {
      algorithm: "RS256",
      issuer: String(app.app_id),
    }),
  };
}

async function createInstallationToken(appJwt: string, installationId: number) {
  const response = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    { method: "POST", headers: githubHeaders(appJwt) },
  );
  if (!response.ok) {
    console.error("installation token failed", response.status, await response.text());
    return null;
  }
  const body = (await response.json()) as { token?: string };
  return body.token ?? null;
}

type GithubDeployment = {
  id: number;
  sha: string;
  ref: string;
  environment: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
  statuses_url: string;
  creator?: { login?: string };
  payload?: unknown;
};

type GithubDeploymentStatus = {
  id: number;
  state: string;
  description: string | null;
  environment: string | null;
  environment_url: string | null;
  log_url: string | null;
  created_at: string;
  updated_at: string;
  creator?: { login?: string };
};

function isVercelDeployment(
  deployment: GithubDeployment,
  status: GithubDeploymentStatus | undefined,
) {
  const signals = [
    deployment.creator?.login,
    status?.creator?.login,
    status?.environment_url,
    status?.log_url,
    JSON.stringify(deployment.payload ?? ""),
  ];
  return signals.some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes("vercel"),
  );
}

async function syncSystemDeployments(req: Request) {
  const authorization = req.headers.get("Authorization") ?? "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "");
  if (!accessToken) return json({ error: "unauthorized" }, 401);

  let body: { org_id?: string; system_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);
  if (!body.system_id) return json({ error: "system_id_required" }, 400);

  const db = sb();
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "unauthorized" }, 401);

  const [{ data: membership }, { data: system }, { data: installations }, appAuth] =
    await Promise.all([
      db
        .from("org_members")
        .select("role")
        .eq("org_id", body.org_id)
        .eq("user_id", authData.user.id)
        .maybeSingle(),
      db
        .from("systems")
        .select("id, repo")
        .eq("id", body.system_id)
        .eq("org_id", body.org_id)
        .maybeSingle(),
      db
        .from("github_installations")
        .select("installation_id")
        .eq("org_id", body.org_id)
        .order("installed_at"),
      createAppJwt(db),
    ]);

  if (!membership) return json({ error: "forbidden" }, 403);
  if (!system) return json({ error: "system_not_found" }, 404);
  if (!system.repo) return json({ deployments: [] });
  if (!installations?.length) return json({ error: "repository_not_installed" }, 404);
  if (!appAuth) return json({ error: "github_app_not_configured" }, 503);

  const [owner, repository, ...extra] = system.repo.split("/");
  if (!owner || !repository || extra.length) return json({ error: "invalid_repository" }, 400);
  const deploymentsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/deployments?per_page=12`;

  let token: string | null = null;
  let githubDeployments: GithubDeployment[] | null = null;
  for (const installation of installations) {
    const installationToken = await createInstallationToken(
      appAuth.jwt,
      installation.installation_id,
    );
    if (!installationToken) continue;
    const response = await fetch(deploymentsUrl, { headers: githubHeaders(installationToken) });
    if (response.status === 404) continue;
    if (response.status === 403) {
      console.error("deployment list forbidden", await response.text());
      return json({ error: "deployments_permission_required" }, 403);
    }
    if (!response.ok) {
      console.error("deployment list failed", response.status, await response.text());
      return json({ error: "github_deployments_unavailable" }, 502);
    }
    token = installationToken;
    githubDeployments = (await response.json()) as GithubDeployment[];
    break;
  }

  if (!token || !githubDeployments) return json({ error: "repository_not_installed" }, 404);

  const statuses = await Promise.all(
    githubDeployments.map(async (deployment) => {
      const response = await fetch(`${deployment.statuses_url}?per_page=1`, {
        headers: githubHeaders(token!),
      });
      if (response.status === 403) throw new Error("deployments_permission_required");
      if (!response.ok) {
        console.error("deployment statuses failed", response.status, await response.text());
        return undefined;
      }
      const values = (await response.json()) as GithubDeploymentStatus[];
      return values[0];
    }),
  ).catch((error) => {
    if (error instanceof Error && error.message === "deployments_permission_required") return null;
    throw error;
  });
  if (!statuses) return json({ error: "deployments_permission_required" }, 403);

  const syncedAt = new Date().toISOString();
  const rows = githubDeployments.flatMap((deployment, index) => {
    const status = statuses[index];
    if (!status || !isVercelDeployment(deployment, status)) return [];
    return [
      {
        org_id: body.org_id,
        system_id: system.id,
        github_deployment_id: String(deployment.id),
        github_status_id: String(status.id),
        provider: "vercel",
        state: status.state,
        environment: status.environment ?? deployment.environment,
        git_ref: deployment.ref,
        commit_sha: deployment.sha,
        description: status.description ?? deployment.description,
        environment_url: status.environment_url,
        log_url: status.log_url,
        deployed_at: deployment.created_at,
        updated_at: status.updated_at ?? deployment.updated_at,
        synced_at: syncedAt,
      },
    ];
  });

  const { error: deleteError } = await db
    .from("system_deployments")
    .delete()
    .eq("system_id", system.id);
  if (deleteError) return json({ error: deleteError.message }, 500);

  if (rows.length) {
    const { error: upsertError } = await db
      .from("system_deployments")
      .upsert(rows, { onConflict: "system_id,github_deployment_id" });
    if (upsertError) return json({ error: upsertError.message }, 500);
  }

  const { data: deployments, error: selectError } = await db
    .from("system_deployments")
    .select("*")
    .eq("system_id", system.id)
    .order("updated_at", { ascending: false })
    .limit(12);
  if (selectError) return json({ error: selectError.message }, 500);
  return json({ deployments: deployments ?? [] });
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
      .select("installation_id, account_login, account_type")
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
      account_type: installation.account_type,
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
    if (clonedBody.action === "sync_deployments") {
      return syncSystemDeployments(req);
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
      const appAuth = await createAppJwt(db);
      let accountLogin: string | null = null;
      let accountType: "Organization" | "User" | null = null;
      if (appAuth) {
        const installationResponse = await fetch(
          `https://api.github.com/app/installations/${installationId}`,
          { headers: githubHeaders(appAuth.jwt) },
        );
        if (installationResponse.ok) {
          const installation = (await installationResponse.json()) as {
            account?: { login?: string; type?: "Organization" | "User" };
          };
          accountLogin = installation.account?.login ?? null;
          accountType = installation.account?.type ?? null;
        } else {
          console.error(
            "installation details failed",
            installationResponse.status,
            await installationResponse.text(),
          );
        }
      }
      const { error } = await db.from("github_installations").upsert(
        {
          org_id: orgId,
          installation_id: Number(installationId),
          account_login: accountLogin,
          account_type: accountType,
          installed_at: new Date().toISOString(),
        },
        { onConflict: "installation_id" },
      );
      if (error) return htmlPage("Erro", error.message, 500);
    }

    if (app?.site_origin) {
      return Response.redirect(`${app.site_origin}/integrations?installed=1`, 302);
    }
    return htmlPage(
      "Instalação concluída",
      "O GitHub App foi instalado. Pode fechar esta aba e voltar ao Workaegis.",
    );
  }

  return htmlPage("Não encontrado", "Rota inválida.", 404);
});

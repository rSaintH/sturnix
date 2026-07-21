// Workaegis — conexão de Integration da Vercel (OAuth).
// O admin clica em "Conectar" no Workaegis -> /authorize-url monta o link de
// autorização da Vercel -> Vercel redireciona para /callback com um code ->
// trocamos o code pelo access_token e guardamos por org.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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

function callbackUrl() {
  return `${SUPABASE_URL}/functions/v1/vercel-app/callback`;
}

async function requireOrgMember(db: ReturnType<typeof sb>, req: Request, orgId: string) {
  const accessToken = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!accessToken) return null;
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return null;
  const { data: membership } = await db
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  return membership ? authData.user.id : null;
}

// POST { action: "authorize_url", org_id }
// Monta o link para o admin autorizar a Integration na Vercel.
async function authorizeUrl(req: Request) {
  let body: { org_id?: string; site_origin?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);

  const db = sb();
  const userId = await requireOrgMember(db, req, body.org_id);
  if (!userId) return json({ error: "forbidden" }, 403);

  const { data: secrets } = await db
    .from("vercel_app_secrets")
    .select("client_id")
    .eq("id", 1)
    .maybeSingle();
  if (!secrets?.client_id) return json({ error: "vercel_app_not_configured" }, 503);

  // site_origin é global (uma linha só, como github_app.site_origin) — nunca
  // deixamos localhost/preview sobrescrever o valor usado no redirect final
  // de TODAS as orgs. Só persiste origem https (produção).
  if (body.site_origin && /^https:\/\//.test(body.site_origin)) {
    await db.from("vercel_app").upsert({ id: 1, site_origin: body.site_origin });
  }

  const state = `${body.org_id}`;
  const url = new URL("https://vercel.com/integrations/workaegis/new");
  // Formato alternativo aceito pela Vercel para instalar por client_id direto:
  // https://vercel.com/integrations/<slug>/new — o slug vem da própria página
  // de configuração da Integration; ajuste se o link exibido lá for diferente.
  url.searchParams.set("state", state);
  return json({ url: url.toString(), state, redirect_uri: callbackUrl() });
}

// POST { action: "status", org_id }
// Diz se a org tem uma instalação da Vercel conectada, sem expor o token.
async function status(req: Request) {
  let body: { org_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);

  const db = sb();
  const userId = await requireOrgMember(db, req, body.org_id);
  if (!userId) return json({ error: "forbidden" }, 403);

  const { data } = await db
    .from("vercel_installations")
    .select("team_id, installed_at")
    .eq("org_id", body.org_id)
    .maybeSingle();
  return json({ connected: !!data, team_id: data?.team_id ?? null });
}

type VercelDeployment = {
  uid: string;
  url: string;
  name: string;
  readyState: string;
  target?: string | null;
  createdAt: number;
  inspectorUrl?: string | null;
  meta?: Record<string, string | undefined>;
};

function mapState(readyState: string) {
  const value = readyState.toUpperCase();
  if (value === "READY") return "success";
  if (value === "ERROR") return "failure";
  if (value === "CANCELED") return "inactive";
  if (value === "BUILDING" || value === "INITIALIZING") return "pending";
  if (value === "QUEUED") return "queued";
  return "pending";
}

// POST { action: "sync_deployments", org_id, system_id }
// Busca deployments direto na API da Vercel (token da org), filtrando pelo
// repositório do system. Substitui a heurística via GitHub Deployments.
async function syncDeployments(req: Request) {
  let body: { org_id?: string; system_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);
  if (!body.system_id) return json({ error: "system_id_required" }, 400);

  const db = sb();
  const userId = await requireOrgMember(db, req, body.org_id);
  if (!userId) return json({ error: "forbidden" }, 403);

  const [{ data: installation }, { data: system }] = await Promise.all([
    db
      .from("vercel_installations")
      .select("access_token, team_id")
      .eq("org_id", body.org_id)
      .maybeSingle(),
    db.from("systems").select("id, repo").eq("id", body.system_id).eq("org_id", body.org_id).maybeSingle(),
  ]);

  if (!installation) return json({ error: "vercel_not_connected" }, 404);
  if (!system) return json({ error: "system_not_found" }, 404);
  if (!system.repo) return json({ deployments: [] });

  const [owner, repository, ...extra] = system.repo.split("/");
  if (!owner || !repository || extra.length) return json({ error: "invalid_repository" }, 400);

  const listUrl = new URL("https://api.vercel.com/v6/deployments");
  listUrl.searchParams.set("limit", "40");
  if (installation.team_id) listUrl.searchParams.set("teamId", installation.team_id);

  const vercelRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${installation.access_token}` },
  });
  if (vercelRes.status === 401 || vercelRes.status === 403) {
    return json({ error: "vercel_permission_required" }, 403);
  }
  if (!vercelRes.ok) {
    console.error("vercel deployments list failed", vercelRes.status, await vercelRes.text());
    return json({ error: "vercel_deployments_unavailable" }, 502);
  }
  const vercelBody = (await vercelRes.json()) as { deployments: VercelDeployment[] };

  const matches = vercelBody.deployments.filter((deployment) => {
    const meta = deployment.meta ?? {};
    const repoOrg = meta.githubCommitOrg ?? meta.githubOrg;
    const repoName = meta.githubCommitRepo ?? meta.githubRepo;
    return (
      repoOrg?.toLowerCase() === owner.toLowerCase() &&
      repoName?.toLowerCase() === repository.toLowerCase()
    );
  });

  const syncedAt = new Date().toISOString();
  const rows = matches.map((deployment) => {
    const meta = deployment.meta ?? {};
    return {
      org_id: body.org_id,
      system_id: system.id,
      github_deployment_id: deployment.uid,
      github_status_id: deployment.readyState,
      provider: "vercel",
      state: mapState(deployment.readyState),
      environment: deployment.target ?? "preview",
      git_ref: meta.githubCommitRef ?? null,
      commit_sha: meta.githubCommitSha ?? null,
      description: meta.githubCommitMessage ?? null,
      environment_url: deployment.url ? `https://${deployment.url}` : null,
      log_url: deployment.inspectorUrl ?? null,
      deployed_at: new Date(deployment.createdAt).toISOString(),
      updated_at: new Date(deployment.createdAt).toISOString(),
      synced_at: syncedAt,
    };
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  let path = url.pathname.replace(/^\/functions\/v1/, "");
  path = path.replace(/^\/vercel-app/, "") || "/";

  if (req.method === "POST" && path === "/") {
    let clonedBody: { action?: string } = {};
    try {
      clonedBody = await req.clone().json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (clonedBody.action === "authorize_url") return authorizeUrl(req);
    if (clonedBody.action === "status") return status(req);
    if (clonedBody.action === "sync_deployments") return syncDeployments(req);
    return json({ error: "invalid_action" }, 400);
  }

  // GET /callback?code=...&state=<org_id>&team_id=...&installation_id=...
  // A Vercel chama isso após o admin autorizar a Integration.
  if (req.method === "GET" && path === "/callback") {
    const code = url.searchParams.get("code");
    const orgId = url.searchParams.get("state") ?? "";
    const teamId = url.searchParams.get("team_id");
    const configurationId = url.searchParams.get("configurationId");
    if (!code) return htmlPage("Erro", "Parâmetro <code>code</code> ausente.", 400);
    if (!orgId) return htmlPage("Erro", "Parâmetro <code>state</code> ausente.", 400);

    const db = sb();
    const { data: secrets } = await db
      .from("vercel_app_secrets")
      .select("client_id, client_secret")
      .eq("id", 1)
      .maybeSingle();
    if (!secrets?.client_id || !secrets?.client_secret) {
      return htmlPage("Erro", "Integration da Vercel ainda não configurada.", 503);
    }

    const tokenRes = await fetch("https://api.vercel.com/v2/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: secrets.client_id,
        client_secret: secrets.client_secret,
        code,
        redirect_uri: callbackUrl(),
      }),
    });
    if (!tokenRes.ok) {
      const detail = await tokenRes.text();
      console.error("vercel token exchange failed", tokenRes.status, detail);
      return htmlPage("Erro na conexão", `Vercel respondeu ${tokenRes.status}. ${detail}`, 502);
    }
    const tokenBody = (await tokenRes.json()) as {
      access_token: string;
      team_id?: string;
      installation_id?: string;
    };

    const { error } = await db.from("vercel_installations").upsert(
      {
        org_id: orgId,
        access_token: tokenBody.access_token,
        team_id: tokenBody.team_id ?? teamId ?? null,
        installation_id: tokenBody.installation_id ?? configurationId ?? null,
        installed_at: new Date().toISOString(),
      },
      { onConflict: "org_id" },
    );
    if (error) return htmlPage("Erro", error.message, 500);

    const { data: app } = await db.from("vercel_app").select("site_origin").eq("id", 1).maybeSingle();
    if (app?.site_origin) {
      return Response.redirect(`${app.site_origin}/integrations?vercel_installed=1`, 302);
    }
    return htmlPage(
      "Integração conectada",
      "A Vercel foi conectada a esta organização. Pode fechar esta aba e voltar ao Workaegis.",
    );
  }

  return htmlPage("Não encontrado", "Rota inválida.", 404);
});

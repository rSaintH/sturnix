// Sturnix — fluxo de criação do GitHub App via manifest.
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
  "User-Agent": "Sturnix",
  "X-GitHub-Api-Version": "2022-11-28",
});

const TRUSTED_KEYS_FILE = "sturnix.trusted-keys.json";

function b64encodeUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64decodeUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function verifiedJwtAal(accessToken: string): string | null {
  try {
    const payload = accessToken.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return (JSON.parse(b64decodeUtf8(padded)) as { aal?: string }).aal ?? null;
  } catch {
    return null;
  }
}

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
          "User-Agent": "Sturnix",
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
            "User-Agent": "Sturnix",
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

// Ação distrust_pr: para cada repo da org que tem sturnix.trusted-keys.json,
// cria branch, remove a key comprometida de `keys`, adiciona em `untrusted` e
// abre PR. Revisão humana aplica o distrust no pin. Exige contents:write +
// pull_requests:write no GitHub App (senão devolve permission_required).
async function distrustPr(req: Request) {
  const authorization = req.headers.get("Authorization") ?? "";
  const accessToken = authorization.replace(/^Bearer\s+/i, "");
  if (!accessToken) return json({ error: "unauthorized" }, 401);

  let body: { org_id?: string; key_id?: string } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  if (!body.org_id) return json({ error: "org_id_required" }, 400);
  if (!body.key_id) return json({ error: "key_id_required" }, 400);
  const orgId = body.org_id;
  const keyId = body.key_id;

  const db = sb();
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "unauthorized" }, 401);

  const { data: membership } = await db
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (!membership || (membership.role !== "admin" && membership.role !== "owner")) {
    return json({ error: "forbidden" }, 403);
  }

  // A key precisa estar de fato marcada como comprometida e pertencer a um
  // membro da org (a marcação já exigiu AAL2 na RPC).
  const { data: keyRow } = await db
    .from("user_signing_keys")
    .select("key_id, user_id, compromised_at")
    .eq("key_id", keyId)
    .maybeSingle();
  if (!keyRow?.compromised_at) return json({ error: "key_not_compromised" }, 400);
  const { data: keyMember } = await db
    .from("org_members")
    .select("user_id")
    .eq("org_id", orgId)
    .eq("user_id", keyRow.user_id)
    .maybeSingle();
  if (!keyMember) return json({ error: "key_not_in_org" }, 403);

  const [{ data: systems }, { data: installations }, appAuth] = await Promise.all([
    db.from("systems").select("repo").eq("org_id", orgId).not("repo", "is", null),
    db
      .from("github_installations")
      .select("installation_id")
      .eq("org_id", orgId)
      .order("installed_at"),
    createAppJwt(db),
  ]);
  if (!installations?.length) return json({ error: "repository_not_installed" }, 404);
  if (!appAuth) return json({ error: "github_app_not_configured" }, 503);

  // Repos únicos da org.
  const repos = Array.from(new Set((systems ?? []).map((s) => s.repo as string).filter(Boolean)));
  if (!repos.length) return json({ pull_requests: [], skipped: [], message: "no_repos" });

  // Um token por installation (cacheado durante a execução).
  const tokenCache = new Map<number, string | null>();
  async function tokenFor(installationId: number) {
    if (tokenCache.has(installationId)) return tokenCache.get(installationId)!;
    const tk = await createInstallationToken(appAuth!.jwt, installationId);
    tokenCache.set(installationId, tk);
    return tk;
  }

  const pullRequests: Array<{ repo: string; url: string }> = [];
  const skipped: Array<{ repo: string; reason: string }> = [];

  for (const repo of repos) {
    const [owner, repository, ...extra] = repo.split("/");
    if (!owner || !repository || extra.length) {
      skipped.push({ repo, reason: "invalid_repository" });
      continue;
    }
    const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;

    // Descobre a installation que enxerga este repo.
    let token: string | null = null;
    let repoInfo: { default_branch?: string } | null = null;
    for (const inst of installations) {
      const tk = await tokenFor(inst.installation_id);
      if (!tk) continue;
      const r = await fetch(base, { headers: githubHeaders(tk) });
      if (r.status === 404) continue;
      if (r.status === 403) {
        skipped.push({ repo, reason: "permission_required" });
        token = null;
        break;
      }
      if (!r.ok) continue;
      token = tk;
      repoInfo = (await r.json()) as { default_branch?: string };
      break;
    }
    if (!token || !repoInfo) {
      if (!skipped.some((s) => s.repo === repo)) skipped.push({ repo, reason: "not_accessible" });
      continue;
    }
    const defaultBranch = repoInfo.default_branch ?? "main";

    // Lê o pin atual.
    const fileRes = await fetch(
      `${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}?ref=${encodeURIComponent(defaultBranch)}`,
      { headers: githubHeaders(token) },
    );
    if (fileRes.status === 404) {
      skipped.push({ repo, reason: "no_trusted_keys_file" });
      continue;
    }
    if (!fileRes.ok) {
      skipped.push({ repo, reason: `contents_read_${fileRes.status}` });
      continue;
    }
    const fileJson = (await fileRes.json()) as { content?: string; sha?: string };
    let doc: { version?: number; keys?: Array<{ key_id: string }>; untrusted?: string[] };
    try {
      doc = JSON.parse(b64decodeUtf8(fileJson.content ?? ""));
    } catch {
      skipped.push({ repo, reason: "invalid_json" });
      continue;
    }

    const beforeKeys = (doc.keys ?? []).length;
    doc.keys = (doc.keys ?? []).filter((k) => k.key_id !== keyId);
    const untrusted = new Set(doc.untrusted ?? []);
    const alreadyUntrusted = untrusted.has(keyId);
    untrusted.add(keyId);
    doc.untrusted = Array.from(untrusted);
    // Nada mudou (key já distrusted e não estava em keys) → não abre PR vazio.
    if (doc.keys.length === beforeKeys && alreadyUntrusted) {
      skipped.push({ repo, reason: "already_distrusted" });
      continue;
    }
    const newContent = JSON.stringify(doc, null, 2) + "\n";

    // Cria branch a partir do default.
    const refRes = await fetch(`${base}/git/ref/heads/${encodeURIComponent(defaultBranch)}`, {
      headers: githubHeaders(token),
    });
    if (!refRes.ok) {
      skipped.push({ repo, reason: `ref_read_${refRes.status}` });
      continue;
    }
    const refJson = (await refRes.json()) as { object?: { sha?: string } };
    const baseSha = refJson.object?.sha;
    if (!baseSha) {
      skipped.push({ repo, reason: "no_base_sha" });
      continue;
    }
    const branch = `sturnix/distrust-${keyId.slice(0, 12)}-${Date.now()}`;
    const createRef = await fetch(`${base}/git/refs`, {
      method: "POST",
      headers: githubHeaders(token),
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
    });
    if (!createRef.ok) {
      const detail = await createRef.text();
      skipped.push({
        repo,
        reason: createRef.status === 403 ? "permission_required" : `branch_${createRef.status}`,
      });
      console.error("create ref failed", repo, createRef.status, detail);
      continue;
    }

    // Atualiza o arquivo no branch novo.
    const putRes = await fetch(`${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}`, {
      method: "PUT",
      headers: githubHeaders(token),
      body: JSON.stringify({
        message: `chore(security): distrust chave comprometida ${keyId.slice(0, 12)}`,
        content: b64encodeUtf8(newContent),
        sha: fileJson.sha,
        branch,
      }),
    });
    if (!putRes.ok) {
      skipped.push({
        repo,
        reason: putRes.status === 403 ? "permission_required" : `commit_${putRes.status}`,
      });
      console.error("put contents failed", repo, putRes.status, await putRes.text());
      continue;
    }

    // Abre o PR.
    const prRes = await fetch(`${base}/pulls`, {
      method: "POST",
      headers: githubHeaders(token),
      body: JSON.stringify({
        title: `Distrust chave de assinatura comprometida (${keyId.slice(0, 12)})`,
        head: branch,
        base: defaultBranch,
        body:
          `A chave de assinatura \`${keyId}\` foi marcada como **comprometida** no Sturnix.\n\n` +
          `Este PR remove a chave de \`keys\` e a adiciona em \`untrusted\` no \`${TRUSTED_KEYS_FILE}\`. ` +
          `Após o merge, o CLI (\`sturnix claim\`) passa a recusar tarefas assinadas por ela.\n\n` +
          `Revise e faça o merge para aplicar o distrust.`,
      }),
    });
    if (!prRes.ok) {
      skipped.push({
        repo,
        reason: prRes.status === 403 ? "permission_required" : `pr_${prRes.status}`,
      });
      console.error("create pr failed", repo, prRes.status, await prRes.text());
      continue;
    }
    const prJson = (await prRes.json()) as { html_url?: string };
    if (prJson.html_url) pullRequests.push({ repo, url: prJson.html_url });
  }

  // Marca "PRs de distrust abertos" quando abriu ≥1 PR OU quando não havia nada
  // a abrir (todos os repos já distrusted). Assim o frontend esconde o botão.
  // Se algum repo ficou pendente (sem permissão/arquivo/erro), NÃO marca — o
  // botão continua para reexecutar.
  const nothingLeft = skipped.every((s) => s.reason === "already_distrusted");
  if (pullRequests.length > 0 || (repos.length > 0 && nothingLeft)) {
    await db
      .from("user_signing_keys")
      .update({ distrust_pr_opened_at: new Date().toISOString() })
      .eq("key_id", keyId)
      .is("distrust_pr_opened_at", null);
  }

  return json({ pull_requests: pullRequests, skipped });
}

// Developer-only trust sync. The organization chooses whether an authenticated
// admin with verified 2FA writes directly to the default branch or opens a PR.
// The mode is always loaded server-side; callers cannot override it. Agents and
// queue keys never receive the organization key list and cannot call this flow.
async function syncTrustedKeys(req: Request) {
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
  const orgId = body.org_id;

  const db = sb();
  // getUser validates the exact JWT first. Reading the standard `aal` claim
  // from that already-verified token avoids a second Auth request whose session
  // context can lag immediately after MFA step-up.
  const { data: authData, error: authError } = await db.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: "unauthorized" }, 401);
  if (verifiedJwtAal(accessToken) !== "aal2") {
    console.warn("sync_trusted_keys rejected: aal2_required");
    return json({ error: "aal2_required" }, 403);
  }

  const { data: membership } = await db
    .from("org_members")
    .select("role")
    .eq("org_id", orgId)
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (!membership || (membership.role !== "admin" && membership.role !== "owner")) {
    console.warn("sync_trusted_keys rejected: admin_or_owner_required");
    return json({ error: "forbidden" }, 403);
  }

  const { data: org, error: orgError } = await db
    .from("orgs")
    .select("trusted_keys_sync_mode")
    .eq("id", orgId)
    .maybeSingle();
  if (orgError) return json({ error: orgError.message }, 500);
  if (!org) return json({ error: "organization_not_found" }, 404);
  const syncMode = org.trusted_keys_sync_mode === "direct" ? "direct" : "pull_request";

  const { data: members } = await db.from("org_members").select("user_id").eq("org_id", orgId);
  const userIds = (members ?? []).map((member) => member.user_id as string);
  const { data: keyRows, error: keysError } = userIds.length
    ? await db
        .from("user_signing_keys")
        .select("key_id, public_key, label, user_id, revoked_at, compromised_at")
        .in("user_id", userIds)
    : { data: [], error: null };
  if (keysError) return json({ error: keysError.message }, 500);

  const emails = new Map<string, string | null>();
  await Promise.all(
    userIds.map(async (userId) => {
      const { data } = await db.auth.admin.getUserById(userId);
      emails.set(userId, data.user?.email ?? null);
    }),
  );
  const keys = (keyRows ?? [])
    .filter((key) => !key.revoked_at && !key.compromised_at)
    .map((key) => ({
      key_id: key.key_id as string,
      public_key: key.public_key as string,
      label: (key.label as string | null) ?? null,
      email: emails.get(key.user_id as string) ?? null,
    }))
    .sort((a, b) => a.key_id.localeCompare(b.key_id));
  const untrusted = (keyRows ?? [])
    .filter((key) => !!key.compromised_at)
    .map((key) => key.key_id as string)
    .sort();
  const desired = { version: 1, keys, untrusted };
  const newContent = JSON.stringify(desired, null, 2) + "\n";

  const [{ data: systems }, { data: installations }, appAuth] = await Promise.all([
    db.from("systems").select("repo").eq("org_id", orgId).not("repo", "is", null),
    db
      .from("github_installations")
      .select("installation_id")
      .eq("org_id", orgId)
      .order("installed_at"),
    createAppJwt(db),
  ]);
  if (!installations?.length) return json({ error: "repository_not_installed" }, 404);
  if (!appAuth) return json({ error: "github_app_not_configured" }, 503);

  const repos = Array.from(
    new Set((systems ?? []).map((system) => system.repo as string).filter(Boolean)),
  );
  if (!repos.length) {
    return json({
      mode: syncMode,
      updated: [],
      pull_requests: [],
      skipped: [],
      message: "no_repos",
    });
  }

  const tokenCache = new Map<number, string | null>();
  async function tokenFor(installationId: number) {
    if (tokenCache.has(installationId)) return tokenCache.get(installationId)!;
    const token = await createInstallationToken(appAuth!.jwt, installationId);
    tokenCache.set(installationId, token);
    return token;
  }

  const updated: Array<{ repo: string; branch: string; commit_sha: string; url: string | null }> =
    [];
  const pullRequests: Array<{ repo: string; branch: string; url: string }> = [];
  const skipped: Array<{ repo: string; reason: string }> = [];

  for (const repo of repos) {
    const [owner, repository, ...extra] = repo.split("/");
    if (!owner || !repository || extra.length) {
      skipped.push({ repo, reason: "invalid_repository" });
      continue;
    }
    const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
    let token: string | null = null;
    let repoInfo: { default_branch?: string } | null = null;
    for (const installation of installations) {
      const candidate = await tokenFor(installation.installation_id);
      if (!candidate) continue;
      const response = await fetch(base, { headers: githubHeaders(candidate) });
      if (response.status === 404) continue;
      if (response.status === 403) {
        skipped.push({ repo, reason: "permission_required" });
        break;
      }
      if (!response.ok) continue;
      token = candidate;
      repoInfo = (await response.json()) as { default_branch?: string };
      break;
    }
    if (!token || !repoInfo) {
      if (!skipped.some((entry) => entry.repo === repo)) {
        skipped.push({ repo, reason: "not_accessible" });
      }
      continue;
    }
    const defaultBranch = repoInfo.default_branch ?? "main";

    const fileResponse = await fetch(
      `${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}?ref=${encodeURIComponent(defaultBranch)}`,
      { headers: githubHeaders(token) },
    );
    let fileSha: string | undefined;
    if (fileResponse.ok) {
      const file = (await fileResponse.json()) as { content?: string; sha?: string };
      fileSha = file.sha;
      try {
        const current = JSON.parse(b64decodeUtf8(file.content ?? ""));
        if (JSON.stringify(current) === JSON.stringify(desired)) {
          skipped.push({ repo, reason: "up_to_date" });
          continue;
        }
      } catch {
        skipped.push({ repo, reason: "invalid_json" });
        continue;
      }
    } else if (fileResponse.status !== 404) {
      skipped.push({ repo, reason: `contents_read_${fileResponse.status}` });
      continue;
    }

    if (syncMode === "direct") {
      const putBody: Record<string, unknown> = {
        message: "chore(security): sync trusted Sturnix signing keys",
        content: b64encodeUtf8(newContent),
        branch: defaultBranch,
      };
      if (fileSha) putBody.sha = fileSha;
      const putResponse = await fetch(`${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}`, {
        method: "PUT",
        headers: githubHeaders(token),
        body: JSON.stringify(putBody),
      });
      if (!putResponse.ok) {
        const detail = (await putResponse.text()).slice(0, 500);
        console.error("direct trusted-keys update failed", repo, putResponse.status, detail);
        skipped.push({
          repo,
          reason: [403, 409, 422].includes(putResponse.status)
            ? "default_branch_write_rejected"
            : `commit_${putResponse.status}`,
        });
        continue;
      }
      const result = (await putResponse.json()) as {
        commit?: { sha?: string; html_url?: string };
      };
      updated.push({
        repo,
        branch: defaultBranch,
        commit_sha: result.commit?.sha ?? "",
        url: result.commit?.html_url ?? null,
      });
      continue;
    }

    const refResponse = await fetch(`${base}/git/ref/heads/${encodeURIComponent(defaultBranch)}`, {
      headers: githubHeaders(token),
    });
    if (!refResponse.ok) {
      skipped.push({ repo, reason: `ref_read_${refResponse.status}` });
      continue;
    }
    const ref = (await refResponse.json()) as { object?: { sha?: string } };
    const baseSha = ref.object?.sha;
    if (!baseSha) {
      skipped.push({ repo, reason: "no_base_sha" });
      continue;
    }

    const branch = `sturnix/trusted-keys-${Date.now()}`;
    const createRefResponse = await fetch(`${base}/git/refs`, {
      method: "POST",
      headers: githubHeaders(token),
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
    });
    if (!createRefResponse.ok) {
      const detail = (await createRefResponse.text()).slice(0, 500);
      console.error("trusted-keys branch creation failed", repo, createRefResponse.status, detail);
      skipped.push({
        repo,
        reason:
          createRefResponse.status === 403
            ? "permission_required"
            : `branch_${createRefResponse.status}`,
      });
      continue;
    }

    const putBody: Record<string, unknown> = {
      message: "chore(security): sync trusted Sturnix signing keys",
      content: b64encodeUtf8(newContent),
      branch,
    };
    if (fileSha) putBody.sha = fileSha;
    const putResponse = await fetch(`${base}/contents/${encodeURIComponent(TRUSTED_KEYS_FILE)}`, {
      method: "PUT",
      headers: githubHeaders(token),
      body: JSON.stringify(putBody),
    });
    if (!putResponse.ok) {
      const detail = (await putResponse.text()).slice(0, 500);
      console.error("trusted-keys PR commit failed", repo, putResponse.status, detail);
      skipped.push({
        repo,
        reason: putResponse.status === 403 ? "permission_required" : `commit_${putResponse.status}`,
      });
      continue;
    }

    const prResponse = await fetch(`${base}/pulls`, {
      method: "POST",
      headers: githubHeaders(token),
      body: JSON.stringify({
        title: "Sync trusted Sturnix signing keys",
        head: branch,
        base: defaultBranch,
        body:
          `Synchronizes \`${TRUSTED_KEYS_FILE}\` with the active signing keys in this ` +
          "Sturnix organization.\n\nReview and merge this PR to update the repository trust anchor.",
      }),
    });
    if (!prResponse.ok) {
      const detail = (await prResponse.text()).slice(0, 500);
      console.error("trusted-keys PR creation failed", repo, prResponse.status, detail);
      skipped.push({
        repo,
        reason: prResponse.status === 403 ? "permission_required" : `pr_${prResponse.status}`,
      });
      continue;
    }
    const pullRequest = (await prResponse.json()) as { html_url?: string };
    if (pullRequest.html_url) {
      pullRequests.push({ repo, branch, url: pullRequest.html_url });
    } else {
      skipped.push({ repo, reason: "pr_url_missing" });
    }
  }

  return json({ mode: syncMode, updated, pull_requests: pullRequests, skipped });
}

// Ação refresh_installations: re-lê no GitHub a conta de cada installation da
// org e preenche account_login/account_type (instalações antigas gravaram null).
// Serve org e usuário — o tipo determina a URL de "Gerenciar" no frontend.
async function refreshInstallations(req: Request) {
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

  const [{ data: installations }, appAuth] = await Promise.all([
    db
      .from("github_installations")
      .select("installation_id, account_login, account_type")
      .eq("org_id", body.org_id)
      .order("installed_at"),
    createAppJwt(db),
  ]);
  if (!installations?.length) return json({ installations: [], updated: 0 });
  if (!appAuth) return json({ error: "github_app_not_configured" }, 503);

  let updated = 0;
  for (const inst of installations) {
    const r = await fetch(`https://api.github.com/app/installations/${inst.installation_id}`, {
      headers: githubHeaders(appAuth.jwt),
    });
    if (!r.ok) {
      console.error("installation details failed", inst.installation_id, r.status);
      continue;
    }
    const detail = (await r.json()) as {
      account?: { login?: string; type?: "Organization" | "User" };
    };
    const login = detail.account?.login ?? null;
    const type = detail.account?.type ?? null;
    if (login === inst.account_login && type === inst.account_type) continue;
    const { error } = await db
      .from("github_installations")
      .update({ account_login: login, account_type: type })
      .eq("installation_id", inst.installation_id);
    if (!error) updated += 1;
  }

  const { data: fresh } = await db
    .from("github_installations")
    .select("installation_id, account_login, account_type, installed_at")
    .eq("org_id", body.org_id)
    .order("installed_at");
  return json({ installations: fresh ?? [], updated });
}

// Caminho fixo do favicon dentro de cada repo. Convenção do projeto: todo repo
// serve o favicon em public/favicon.png. Se o arquivo não existir/estiver
// inacessível, caímos no avatar do dono do repo.
const FAVICON_PATH = "public/favicon.png";

function ownerAvatarRedirect(repo: string | null | undefined) {
  const owner = repo?.split("/")[0]?.trim();
  const location = owner ? `https://github.com/${encodeURIComponent(owner)}.png?size=64` : null;
  return location
    ? new Response(null, {
        status: 302,
        // Cache curto: se o repo ganhar public/favicon.png depois, o ícone real
        // aparece em minutos em vez de ficar preso no avatar por muito tempo.
        headers: { Location: location, "Cache-Control": "public, max-age=600" },
      })
    : new Response("not found", { status: 404 });
}

// GET /favicon?system_id=...&org_id=... — favicon REAL do app, lido do repo
// privado via Contents API com o token da instalação (contents:read). Público
// e sem auth de usuário (serve como <img src>); expõe só o arquivo do caminho
// fixo, nunca um path arbitrário. Miss → 302 para o avatar do dono.
async function serveFavicon(url: URL) {
  const systemId = url.searchParams.get("system_id");
  const orgId = url.searchParams.get("org_id");
  if (!systemId || !orgId) return new Response("missing params", { status: 400 });

  const db = sb();
  const [{ data: system }, { data: installations }, appAuth] = await Promise.all([
    db.from("systems").select("repo").eq("id", systemId).eq("org_id", orgId).maybeSingle(),
    db
      .from("github_installations")
      .select("installation_id")
      .eq("org_id", orgId)
      .order("installed_at"),
    createAppJwt(db),
  ]);

  const repo = system?.repo ?? null;
  const [owner, repository, ...extra] = (repo ?? "").split("/");
  if (!owner || !repository || extra.length || !installations?.length || !appAuth) {
    return ownerAvatarRedirect(repo);
  }

  const contentsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/contents/${FAVICON_PATH}`;
  for (const installation of installations) {
    const token = await createInstallationToken(appAuth.jwt, installation.installation_id);
    if (!token) continue;
    const res = await fetch(contentsUrl, {
      headers: { ...githubHeaders(token), Accept: "application/vnd.github.raw" },
    });
    if (res.status === 404 || res.status === 403) continue;
    if (!res.ok) continue;
    const bytes = await res.arrayBuffer();
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
  return ownerAvatarRedirect(repo);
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
    if (clonedBody.action === "distrust_pr") {
      return distrustPr(req);
    }
    if (clonedBody.action === "sync_trusted_keys" || clonedBody.action === "sync_trusted_keys_pr") {
      return syncTrustedKeys(req);
    }
    if (clonedBody.action === "refresh_installations") {
      return refreshInstallations(req);
    }
    return json({ error: "invalid_action" }, 400);
  }

  // GET /favicon?system_id=...&org_id=... — favicon real do app (público).
  if (req.method === "GET" && path === "/favicon") {
    return serveFavicon(url);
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
        "User-Agent": "Sturnix",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!ghRes.ok) {
      const detail = await ghRes.text();
      console.error("manifest conversion failed", ghRes.status, "code_len", code.length, detail);
      const hint =
        ghRes.status === 404
          ? 'O código de criação expirou ou já foi usado (ele vale por poucos minutos e uma única vez). Volte ao Sturnix e clique em "Criar GitHub App" novamente. Se você já criou um App na organização, apague-o em Settings → Developer settings → GitHub Apps antes de refazer.'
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
        "Refaça a instalação a partir da página de GitHub do Sturnix para vinculá-la à organização correta.",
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
      "O GitHub App foi instalado. Pode fechar esta aba e voltar ao Sturnix.",
    );
  }

  return htmlPage("Não encontrado", "Rota inválida.", 404);
});

import type { SystemDeployment } from "@/hooks/use-system-deployments";

function asHttpUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function deploymentFaviconUrl(deployment: SystemDeployment | undefined) {
  const url = asHttpUrl(deployment?.environment_url);
  return url ? new URL("/favicon.ico", url).toString() : null;
}

// Ícone do sistema a partir do dono do repo no GitHub (`owner/name`). É o avatar
// da org/usuário dono — público, estável e sem auth. Preferido ao favicon do
// deploy: URLs Vercel são hashadas por deploy (o Google não indexa) e podem
// estar atrás de Deployment Protection (o favicon real fica inalcançável).
export function systemIconUrl(repo: string | null | undefined) {
  if (!repo) return null;
  const owner = repo.split("/")[0]?.trim();
  if (!owner) return null;
  return `https://github.com/${encodeURIComponent(owner)}.png?size=64`;
}

export function latestProductionDeployment(deployments: SystemDeployment[] | undefined) {
  if (!deployments?.length) return undefined;
  return (
    deployments.find(
      (deployment) =>
        deployment.environment?.toLowerCase() === "production" &&
        deployment.state === "success" &&
        deployment.environment_url,
    ) ??
    deployments.find((deployment) => deployment.state === "success" && deployment.environment_url)
  );
}

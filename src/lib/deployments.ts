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

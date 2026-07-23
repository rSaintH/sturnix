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
  if (!url) return null;
  // Serviço do Google resolve o favicon real do host (segue <link rel="icon">,
  // PNG, etc.) com fallback próprio — bem mais confiável que chutar /favicon.ico,
  // que 404a na maioria dos sites.
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.hostname)}&sz=64`;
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

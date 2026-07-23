import { createFileRoute, redirect } from "@tanstack/react-router";

// Página de API keys foi unificada em /security. Mantém a rota como redirect
// para links antigos.
export const Route = createFileRoute("/_authenticated/api-keys")({
  beforeLoad: () => {
    throw redirect({ to: "/security" });
  },
});

export type GithubAccountType = "Organization" | "User" | null;

export function githubInstallationSettingsUrl({
  id,
  accountLogin,
  accountType,
}: {
  id: number;
  accountLogin: string | null;
  accountType: GithubAccountType;
}) {
  if (accountType !== "User" && accountLogin) {
    return `https://github.com/organizations/${encodeURIComponent(accountLogin)}/settings/installations/${id}`;
  }

  return `https://github.com/settings/installations/${id}`;
}

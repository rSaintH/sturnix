import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronsUpDown,
  ExternalLink,
  GitBranch,
  Github,
  LoaderCircle,
  Plus,
} from "lucide-react";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { supabase } from "@/lib/supabase-browser";
import { useT } from "@/lib/i18n";
import { githubInstallationSettingsUrl, type GithubAccountType } from "@/lib/github-installation";

function mapRepoError(error: unknown, t: ReturnType<typeof useT<"repoPicker">>): string | null {
  if (!error) return null;
  const code = error instanceof Error ? error.message : String(error);
  const messages: Record<string, string> = {
    unauthorized: t("errorUnauthorized"),
    forbidden: t("errorForbidden"),
    org_id_required: t("errorOrgIdRequired"),
    github_app_not_configured: t("errorGithubAppNotConfigured"),
    github_installation_unavailable: t("errorGithubInstallationUnavailable"),
    github_repositories_unavailable: t("errorGithubRepositoriesUnavailable"),
  };
  return messages[code] ?? t("errorDefault");
}

type GithubRepos = {
  installations: Array<{
    id: number;
    account_login: string | null;
    account_type: GithubAccountType;
  }>;
  app_slug: string | null;
  repositories: Array<{
    id: number;
    full_name: string;
    private: boolean;
    account_login: string | null;
  }>;
};

export function RepoPicker({
  value,
  onChange,
  orgId,
}: {
  value: string;
  onChange: (repo: string) => void;
  orgId: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const t = useT("repoPicker");

  const {
    data: github,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["github-repositories", orgId],
    enabled: !!orgId,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("github-app", {
        body: { action: "list_repositories", org_id: orgId },
      });
      if (error) {
        // Extrai o código de erro real retornado pela edge function.
        let detail = error.message;
        if (error instanceof FunctionsHttpError) {
          try {
            const body = (await error.context.json()) as { error?: string };
            if (body?.error) detail = body.error;
          } catch {
            /* corpo não-JSON */
          }
        }
        throw new Error(detail);
      }
      return data as GithubRepos;
    },
  });

  const errorMessage = mapRepoError(error, t);

  const grouped = Object.entries(
    (github?.repositories ?? []).reduce<Record<string, GithubRepos["repositories"]>>(
      (groups, repository) => {
        const account = repository.account_login ?? t("accountFallback");
        (groups[account] ??= []).push(repository);
        return groups;
      },
      {},
    ),
  );

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-10 w-full justify-between px-3 font-normal"
          >
            <span className="flex min-w-0 items-center gap-2">
              <GitBranch className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className={value ? "truncate" : "truncate text-muted-foreground"}>
                {value || t("selectPlaceholder")}
              </span>
            </span>
            {isLoading ? (
              <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command shouldFilter>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder={t("searchPlaceholder")}
            />
            <CommandList>
              <CommandEmpty>
                {isLoading
                  ? t("loading")
                  : isError
                    ? errorMessage
                    : github?.installations.length
                      ? t("noneFound")
                      : t("connectPrompt")}
              </CommandEmpty>
              {grouped.map(([account, repositories]) => (
                <CommandGroup key={account} heading={account}>
                  {repositories.map((repository) => (
                    <CommandItem
                      key={`${account}-${repository.id}`}
                      value={repository.full_name}
                      onSelect={() => {
                        // Usamos full_name do closure — cmdk normaliza o value para minúsculas.
                        onChange(repository.full_name);
                        setOpen(false);
                      }}
                    >
                      <Github className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{repository.full_name}</span>
                      {repository.private && (
                        <span className="text-[11px] text-muted-foreground">{t("private")}</span>
                      )}
                      <Check
                        className={value === repository.full_name ? "opacity-100" : "opacity-0"}
                      />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
              {value && !github?.repositories.some((item) => item.full_name === value) && (
                <CommandGroup heading={t("currentRepoHeading")}>
                  <CommandItem value={value} onSelect={() => setOpen(false)}>
                    <GitBranch className="text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{value}</span>
                    <span className="text-[11px] text-muted-foreground">{t("current")}</span>
                    <Check />
                  </CommandItem>
                </CommandGroup>
              )}
              {search && /^[\w.-]+\/[\w.-]+$/.test(search.trim()) && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading={t("manualEntryHeading")}>
                    <CommandItem
                      value={`manual-${search}`}
                      onSelect={() => {
                        onChange(search.trim());
                        setOpen(false);
                      }}
                    >
                      <Plus /> {t("useManual", { value: search.trim() })}
                    </CommandItem>
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {isError && (
        <p className="text-xs text-destructive">
          {errorMessage} {t("errorManualHint")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs">
        {github?.installations.length ? (
          <>
            {github.installations.map((installation) => (
              <a
                key={installation.id}
                href={githubInstallationSettingsUrl({
                  id: installation.id,
                  accountLogin: installation.account_login,
                  accountType: installation.account_type,
                })}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                {t("manage", { account: installation.account_login ?? t("repositories") })}{" "}
                <ExternalLink className="h-3 w-3" />
              </a>
            ))}
            {github.app_slug && orgId && (
              <a
                href={`https://github.com/apps/${github.app_slug}/installations/new?state=${encodeURIComponent(orgId)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              >
                {t("linkAnotherOrg")} <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </>
        ) : github?.app_slug && orgId ? (
          <a
            href={`https://github.com/apps/${github.app_slug}/installations/new?state=${encodeURIComponent(orgId)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {t("connectOrg")} <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

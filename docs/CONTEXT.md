# Sturnix — system context (read before any integration)

This document explains **how the system works** for agents that contribute to
it. Read it in full before changing the schema, RLS, Edge Functions, or
frontend. Specific external integrations (for example, intake through Google
Chat) are outside this document; it describes the product core only.

---

## 1. What it is

Sturnix is a multi-tenant **task queue for coding agents** (Claude Code /
Codex). People create tasks in the web interface; agents claim and complete
them through the API (Supabase Edge Functions), with a GitHub PR loop and
execution observability.

- The queue consumer is a **machine** (agent), not a person. `claim` is atomic.
- All business data belongs to an **organization**. Users have roles per
  organization.

## 2. Stack (do not replace)

- Frontend: **Vite + React + TypeScript**, **TanStack Router** (file-based under
  `src/routes/`), and **TanStack Query**.
- Backend: **Supabase** — Auth (native Google OAuth), Postgres, Storage,
  Realtime, and Edge Functions (**Deno**).
- Frontend deployment: Vercel. `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY` must be configured there.

## 3. Supabase project

- Current project: **sturnix**, ref `udljbavgkwtikshrejei`
  (`https://udljbavgkwtikshrejei.supabase.co`).
- The repository originated from the single-user `agent-whisperer-queue`
  project. The multi-organization rewrite is specified in
  [docs/MULTI-ORG-PLAN.md](MULTI-ORG-PLAN.md); read it to understand the organization, role,
  and RLS decisions.
- Every Edge Function has `verify_jwt = false` in
  [supabase/config.toml](../supabase/config.toml); each function validates its
  own authentication.

## 4. Multi-organization model

Identity tables:

- `orgs` — `id, name, slug (unique), created_by, created_at`.
- `org_domains` — organization domains. `domain` is normalized and format
  checked. Verification and challenge fields include
  `verified_at/verified_email`, `auto_join/auto_join_role`,
  `challenge_email`, `challenge_token_hash`, and `challenge_expires_at`. No
  row means the organization has no domain restriction.
- `org_member_blocks` — `(org_id, user_id)`. A removed user, or one who left,
  does not return through auto-join; accepting an invitation clears the block.
- `org_members` — `(org_id, user_id) PK, role`. Roles are **owner / admin /
  member**.
  - `member`: can view all organization data, create tasks, edit/delete only
    their own tasks, and manage their own API keys.
  - `admin`: has member permissions and can manage systems, members,
    invitations, organization settings, and every task, attachment, and key in
    the organization.
  - `owner`: has admin permissions and can delete the organization. Every
    organization must retain at least one owner, enforced by
    `protect_last_owner`.
- `org_invites` — invitation by `email` or `link` (hashed token). A configured
  `org_domains` domain disables link invitations and restricts invitation
  emails to that domain.
- `github_installations` — GitHub App installation linked to an organization.

Organization creation is self-service: any authenticated user may create one,
becomes its owner, and may belong to multiple organizations.

### Site access vs. organization access

- **The site is not domain-restricted.** Any Google account can sign in through
  [auth.tsx](../src/routes/auth.tsx), with no `hd` parameter or global gate. Do
  not restore a global domain restriction.
- **An organization may restrict itself** through `org_domains`. This optional,
  per-organization feature is the only domain restriction mechanism.

### Verified domains and auto-join

- An admin registers an initially unverified domain and requests verification.
  The `org-domain` Edge Function uses **Resend** to send a link to one of the
  domain's role accounts: `postmaster@`, `admin@`, `administrator@`,
  `hostmaster@`, or `webmaster@`. Opening the link sets `verified_at`.
- A verified domain can belong to at most one organization, enforced by
  `org_domains_verified_domain_key`.
- The client never writes `verified_at`, enables `auto_join` before
  verification, or writes challenge fields. Column grants and
  `org_domains_guard` enforce this; only `service_role` writes protected
  fields. `authenticated` cannot read `challenge_token_hash`.
- When auto-join is enabled, `sync_domain_memberships()` runs once per session
  from [use-org.tsx](../src/hooks/use-org.tsx). It inserts the member only if
  their Auth email is confirmed and no membership block exists.
- Member removal goes through `remove_org_member`, which atomically deletes the
  membership and creates the block.
- `org-domain` and `agent-api` use `RESEND_API_KEY`, `RESEND_FROM` (a sender on
  a Resend-verified domain), and `SITE_ORIGIN` (the public link origin).

## 5. Business tables (all scoped by `org_id`)

`systems`, `tasks`, `task_attachments`, `api_keys`, and `system_deployments`
all have `org_id NOT NULL`. `task_events` does not have `org_id`; its visibility
is inherited from its task.

- `systems` — one repository/project. Columns include `name`, `slug` (unique
  per organization), `repo`, `require_pr`, `org_id`, and `user_id`.
- `tasks` — `title, prompt, priority, status, system_id, org_id, user_id`, plus
  observability fields such as `agent_name`, `model`, `pr_url`, `branch`,
  `commit_sha`, `files_touched`, `git_diff_stat`, `tokens_used`, and
  `duration_seconds`.
- `task_attachments` — task files in the `task-attachments` bucket. Input path:
  `{org_id}/{task_id}/{file}`. Agent output path:
  `{org_id}/{task_id}/output/{file}`.
- `api_keys` — identified by `user_id + org_id`. A key lets an agent see every
  task in its **entire organization**. `user_id` records its owner for audit
  and revocation. The `aq_...` prefix is a functional contract; do not rename
  it.
- `system_deployments` — cache of Vercel deployments discovered through the
  GitHub Deployments API. `systems.repo` determines the link. Clients can only
  read it; `github-app` and `github-webhook` write with the service role.
- `system_triggers` — rules that create tasks without a person typing them. One
  row per `(system_id, kind)`; the only kind today is `deployment_failed`.
  Columns: `enabled`, `environments` (NULL = all), `title_template`,
  `prompt_template`, `priority`, `requires_approval`, and `created_by` (the
  member who owns the generated tasks). Admins manage it; members read it.
- `trigger_firings` — one row per `(trigger_id, dedupe_key)`, both the history
  and the idempotency lock for trigger execution. Written only by the service
  role.

### RLS

`SECURITY DEFINER` helpers prevent policy recursion: `is_org_member(uuid)`,
`is_org_admin(uuid)`, and `org_role(uuid)`. General rules:

- Read organization data with `is_org_member(org_id)`.
- Manage systems and configuration with `is_org_admin(org_id)`.
- For tasks, attachments, and keys, allow the owner (`user_id = auth.uid()`) or
  an admin.

RPCs include `create_org`, `create_org_invite`, `accept_org_invite`,
`org_members_with_email`, `org_domain_policy`, `sync_domain_memberships`, and
`remove_org_member`. They are all `SECURITY DEFINER` and validate permissions
internally.

## 6. Task lifecycle

```
pending ──claim──▶ in_progress ──complete──▶ completed     (without require_pr)
                     │
                     └─complete w/ pr_url─▶ in_review ──PR merged──▶ completed
                                              └──PR closed unmerged──▶ pending

in_progress ──fail──▶ failed        in_progress ──release──▶ pending
```

- Agents see `status = pending`. `claim` is atomic and returns 409 if another
  agent claimed the task first.
- With `require_pr = true`, `complete` requires `pr_url` or returns 422. The
  task remains `in_review` until `github-webhook` completes it on merge.
  Closing without merging returns it to the queue.
- On the transition from `in_progress` to `in_review` or `completed`,
  `agent-api` emails the creator (`tasks.user_id` resolved through Auth) using
  Resend. The `/task/{id}` link is presented as a button, with an idempotency
  key scoped to that execution.
- **Multiple tasks in one PR:** tasks may share the same `pr_url` and `branch`.
  On merge, or closure without merge, `github-webhook` transitions every task
  for that PR in one operation. Webhook idempotency is tracked per
  `(task_id, github_delivery)` in `task_events`. Only group tasks from the same
  system/repository.

### Triggers: tasks the platform creates by itself

A queue that only fills when a person types is idle by default. Triggers close
that gap: an event that already reaches the database becomes a task.

- `github-webhook` handles `deployment_status`. When the state is `failure` or
  `error`, it looks up the enabled `deployment_failed` trigger of every system
  whose `repo` matches the payload, renders `title_template` and
  `prompt_template` (variables `{{repo}}`, `{{system}}`, `{{environment}}`,
  `{{state}}`, `{{commit_sha}}`, `{{short_sha}}`, `{{git_ref}}`,
  `{{description}}`, `{{log_url}}`, `{{environment_url}}`), and inserts the task
  owned by `system_triggers.created_by`.
- Idempotency: the `trigger_firings` row is inserted first and acts as the lock.
  `dedupe_key` is `deployment:{github_deployment_id}`, so a redelivery or a
  second failing status for the same deployment cannot create a second task.
  A firing that cannot produce a task records `skipped`/`error` plus the reason
  (for example `trigger_owner_not_org_member`).
- `tasks.trigger_id` records the provenance. It is immutable from the Data API:
  an authenticated insert has it forced to NULL and an authenticated update
  keeps the old value, so a human task can never be relabeled as machine-made,
  and vice versa.
- Initial status comes from the trigger, not from the creator's role:
  `requires_approval` (default true) starts the task in `awaiting_approval`, and
  an admin releases it with `approve_task`.
- **Trigger tasks are unsigned, by design.** The signing private key never
  leaves the author's browser, so the server holds no key and cannot sign one
  (see [PROMPT-SIGNING.md](PROMPT-SIGNING.md)). A system with
  `require_signed_task = true` therefore refuses the claim with
  `signature_required`. That is the correct outcome; human approval is the
  control for this flow. Never add a signing key to the Edge Function secrets —
  that would let a compromised backend sign any prompt for a key pinned in every
  repository.

## 7. Edge Functions

| Function         | Authentication                                 | Purpose                                                                                                                                    |
| ---------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `agent-api`      | `X-API-Key` header (`aq_...`)                  | Organization-scoped agent API; emails the creator when an agent finishes                                                                   |
| `github-webhook` | HMAC `X-Hub-Signature-256`                     | Handles `pull_request`, `installation`, and `deployment_status`; transitions tasks and deployments, and fires `deployment_failed` triggers |
| `github-app`     | GitHub redirects or Supabase JWT for actions   | Manifest creation, `/setup`, repository listing, and deployment sync                                                                       |
| `org-domain`     | Supabase JWT (org admin) or verification token | Verifies domain ownership by email: `send_challenge` and `GET /verify?token=`                                                              |

Stable `agent-api` endpoints:

- `GET /systems`, `GET /tasks`, `GET /tasks/:id`
- `POST /tasks` — an agent creates a task (`{ system, title, prompt, priority? }`).
  It is owned by the key's user, tagged with `tasks.created_by_api_key_id`, and
  the insert trigger always makes it `awaiting_approval` (even for admin keys).
  The response returns metadata and `review_url`, never the title/prompt. A
  human approves it with **Sign and approve** on the task page.
- `DELETE /tasks/:id` — deletes a task that has not started
  (`awaiting_approval` or `pending`); otherwise `409 task_already_started`.
  Attachment files are removed from storage.
- `POST /tasks/:id/claim`, `/complete`, `/fail`, `/release`,
  `/output-attachment`

Every query is filtered by the API key's `org_id`. The key sees the entire
organization, including other members' tasks. Per-project CLAUDE.md/AGENTS.md
templates are available on the site's `/docs` page.

## 8. Platform GitHub App

The platform has **one App**, which each organization installs on its own
repositories.

- Global credentials live in `github_app` (`app_id`, `slug`, `site_origin`) and
  `github_app_secrets` (`pem`, `webhook_secret`, `client_id`, `client_secret`).
  Only the service role can read the secrets.
- Current App: slug `sturnix`, app ID `4347842`. Each installation writes
  `github_installations{org_id, installation_id}`.
- Flow: `/github` → Install →
  `github.com/apps/{slug}/installations/new?state={org_id}` → GitHub calls the
  Setup URL (`.../functions/v1/github-app/setup`) → installation upsert.
- `github_app.site_origin` controls the post-install redirect and must point to
  the Vercel production URL.
- Minimum permissions: `metadata:read`, `pull_requests:read`, and
  `deployments:read`. Events: `pull_request` and `deployment_status`. Existing
  installations may need to approve newly added permissions/events once.
- The frontend invokes `github-app` with
  `{ action: "sync_deployments", org_id, system_id }`. The function validates
  the session and membership, finds the installation containing the
  repository, reads Vercel deployment statuses, and updates
  `system_deployments`.

## 9. Authentication

- Sign-in uses native
  `supabase.auth.signInWithOAuth({ provider: "google", ... })`.
- Google OAuth must be enabled in Supabase. The Google client must allow
  `https://<ref>.supabase.co/auth/v1/callback`, and Supabase `site_url` /
  `uri_allow_list` must cover the application origin.

## 10. Frontend

- [_authenticated/route.tsx](../src/routes/_authenticated/route.tsx) checks the
  session only; it has no domain gate. The layout mounts `OrgProvider`.
- [hooks/use-org.tsx](../src/hooks/use-org.tsx) owns the active organization,
  persisted as `agentqueue.active_org` in `localStorage`. No organization
  redirects to `/onboarding`. It exposes
  `{ orgs, activeOrg, activeRole, setActiveOrg, loading }`.
- Every list filters by `.eq("org_id", activeOrg.id)` and every insert includes
  `org_id`. Switching organizations invalidates the queries.
- [app-header.tsx](../src/components/app-header.tsx) has two rows: product and
  organization context first, organization-scoped navigation second.
- Dark mode uses the `.dark` class on `<html>` and the `aq-theme` key. Branding
  assets are `public/logo-light.png`, `public/logo-dark.png`, and
  `public/favicon.png`.

## 11. Development conventions

- **Migrations:** always add a new timestamped file under
  `supabase/migrations/`. Make it idempotent with constructs such as
  `IF NOT EXISTS` and `DROP POLICY IF EXISTS`. Never edit an applied migration.
- **Types:** update
  [src/integrations/supabase/types.ts](../src/integrations/supabase/types.ts)
  manually after schema changes while preserving generated formatting.
- Write documentation and code comments in **English**. Preserve existing query
  and error-handling patterns.
- Do not alter the approved visual design or theme without a request.
- Validate every change with `npm run build` and `npm run lint`.

## 12. Gotchas and rules

- Internal state keys (`agentqueue.active_org`, `agentqueue.auth_return_to`,
  `aq-theme`) and the `aq_` API-key prefix are functional contracts. Do not
  rename them during branding work.
- Never hard-code a specific organization. Outside user context, resolve the
  target through configuration or environment variables, not a fixed slug.
- This file is for developers and agents and contains no secrets. Credentials
  belong in Supabase secrets or service-role-only tables, never in the
  repository.

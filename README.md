# Sturnix

Task queue for coding agents (Claude Code / Codex). People create tasks in the
web interface; agents claim and complete them through the API (Supabase Edge
Functions), with a GitHub PR loop and execution observability.

Stack: Vite + React + TypeScript, TanStack Query/Router, and Supabase (Auth,
Postgres, Storage, Realtime, Edge Functions).

## Task lifecycle

```
pending ──claim──▶ in_progress ──complete──▶ completed
                     │                (system without require_pr)
                     │
                     └─complete w/ pr_url─▶ in_review ──PR merged──▶ completed
                                              │
                                              └──PR closed unmerged──▶ pending

in_progress ──fail──▶ failed        in_progress ──release──▶ pending
```

- Agents only see tasks with `status=pending`; `claim` is atomic (409 if
  another instance claimed the task first).
- On systems with `require_pr = true`, `complete` requires `pr_url` (otherwise
  it returns 422). The task moves to `in_review`, and the `github-webhook` Edge
  Function completes it when the PR is merged. Closing the PR without merging
  returns the task to the queue.
- When an agent completes a task directly or opens its PR, `agent-api` sends
  the task creator an email through Resend with a button that opens the task in
  Sturnix.
- The full API contract, curl examples, and CLAUDE.md/AGENTS.md templates
  (per-project and global orchestrator) are available on the site's `/docs`
  page.

## Edge Functions

| Function         | Authentication                                     | Purpose                                                                      |
| ---------------- | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `agent-api`      | `X-API-Key` header (`aq_...` key from `/api-keys`) | Agent API: systems, tasks, claim, complete, fail, release, output attachment |
| `github-webhook` | HMAC `X-Hub-Signature-256`                         | Receives `pull_request`/`installation` events and transitions tasks          |
| `github-app`     | GitHub redirects (manifest flow)                   | Creates and registers the GitHub App and installations                       |

Deploy: `supabase functions deploy agent-api github-webhook github-app`.

## Secrets (Supabase → Edge Functions → Secrets)

| Secret                  | Purpose                                                                     |
| ----------------------- | --------------------------------------------------------------------------- |
| `GITHUB_WEBHOOK_SECRET` | Optional with the GitHub App; validates HMAC signatures for manual webhooks |
| `RESEND_API_KEY`        | Sends transactional email through Resend                                    |
| `RESEND_FROM`           | Sender on a verified domain, e.g. `Sturnix <noreply@sturnix.run>`           |
| `SITE_ORIGIN`           | Public origin used in email links, e.g. `https://sturnix.run`               |

Set secrets with `supabase secrets set NAME=<value>`.

## GitHub integration

### Option A — GitHub App (recommended)

On the site's **/github** page:

1. **Create GitHub App** — redirects to GitHub's one-click manifest flow.
   The webhook and secret are configured automatically; credentials are stored
   in `github_app_secrets` and are only accessible to the service role.
2. **Install App** — select the repositories. Every installed repository
   starts sending PR events without a manual webhook.
3. Configure each system's `repo` in the UI.

The `github-app` Edge Function (`/callback` and `/setup`) exchanges the manifest
code for credentials and registers the installation.

### Option B — manual webhook (per repository)

1. No GitHub: **Settings → Webhooks → Add webhook**.
2. **Payload URL**: `https://<project-ref>.supabase.co/functions/v1/github-webhook`
3. **Content type**: `application/json`
4. **Secret**: the same value as `GITHUB_WEBHOOK_SECRET`
5. **Events**: select **Pull requests** only.

Processing is idempotent in both cases: repeated events do not duplicate
transitions, based on `X-GitHub-Delivery`. Signature validation accepts both
the App secret stored in the database and `GITHUB_WEBHOOK_SECRET` from the
environment, so the two paths can coexist.

## Agent conventions

- Branch: `sturnix/{short_task_id}` (the first eight characters of the ID).
- Always send `result_notes` on `complete`; optional metrics:
  `pr_url`, `branch`, `commit_sha`, `git_diff_stat`, `tokens_used`,
  `duration_seconds`, `files_touched`.
- Before `complete`, upload the diff patch as an output attachment:
  `POST /tasks/{id}/output-attachment` with
  `{ file_name, content_base64, mime_type }` (20 MB limit).

## Development

```bash
npm install
npm run dev      # Vite development server
npm run build    # production build
npm run lint
```

Keep migrations in `supabase/migrations/`; never change the schema manually.

# Product candidates for a platform-style interface

## High-value, direct fit

1. **Live task detail and logs.** Stream `task_events` on `task.$id`: claims,
   progress, tokens, touched files, PR creation, and completion.
2. **Activity feed and audit log.** Provide an organization-wide timeline of
   task creation, claims, PRs, merges, and failures.
3. **Aggregate observability.** Expand Insights with token/cost, success rate,
   duration, queue depth, and wait-time breakdowns by system, period, and
   agent.
4. **Outbound webhooks and notifications.** Send completion/failure events to
   Slack, Discord, email, or organization-defined webhook endpoints.

## Medium-value platform depth

5. Per-system environments, secrets, and agent configuration.
6. Task templates and recurring tasks.
7. Saved task searches and filters.
8. Usage and billing views by organization.

## Small changes with high perceived value

9. Cmd+K command palette for systems, tasks, task creation, and organization
   switching.
10. Guided onboarding and purposeful empty states.
11. Queue health/status indicator in the top bar.

---

# Historical plan — live agent execution with `task_events`

Goal: turn `task.$id` into Sturnix's live execution log, showing claim,
progress, partial metrics, touched files, PR creation, and completion without a
page refresh. Supabase Realtime is already part of the stack.

## Baseline

- `task_events(id, task_id, event, detail jsonb, github_delivery, created_at)`
  already exists. Its SELECT RLS derives organization membership through the
  related task.
- Originally only `tasks` belonged to the `supabase_realtime` publication.
- `agent-api` originally emitted only `pr_submitted`.
- `task.$id.tsx` loaded events once and rendered only some PR events.

## Event contract

| Event          | Producer                                | `detail`                                                        |
| -------------- | --------------------------------------- | --------------------------------------------------------------- |
| `claimed`      | `agent-api /claim`                      | `{ agent_name, api_key_id? }`                                   |
| `progress`     | agent event endpoint                    | `{ message, phase?, tokens_used?, files_touched?, step?, of? }` |
| `pr_submitted` | `agent-api /complete`                   | `{ pr_url, branch }`                                            |
| `completed`    | `agent-api /complete`                   | `{ tokens_used?, duration_seconds?, files_touched? }`           |
| `failed`       | `agent-api /fail`                       | `{ error_message }`                                             |
| `released`     | `agent-api /release` or webhook requeue | `{ api_key_id?, reason? }`                                      |

`progress` is the live stream: agents post short messages such as cloning the
repository, running tests, generating a diff, and opening a PR. Partial metrics
are optional.

## Phase 1 — database and Realtime

Add an idempotent migration:

```sql
ALTER TABLE public.task_events REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'task_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_events;
  END IF;
END $$;
```

The existing organization-scoped SELECT policy authorizes Realtime rows. The
existing `(task_id, created_at)` index covers the ordered initial load.

## Phase 2 — server events

In `supabase/functions/agent-api/index.ts`:

- Insert `claimed` after a successful claim.
- Insert `completed` with available metrics on direct completion, in addition
  to `pr_submitted` for review flows.
- Insert `failed` with the error message.
- Support `POST /tasks/:id/event` for progress. Authenticate through the same
  organization-scoped `X-API-Key`, require `status = in_progress`, cap message
  and array sizes, and return `{ ok: true }`.
- Treat progress delivery as best effort. A failed progress post must not fail
  the task itself.

Document the endpoint on `/docs`.

## Phase 3 — task UI

- Subscribe to INSERTs in `task_events` filtered by `task_id` and UPDATEs to
  the task row.
- Append new events directly to the query cache, deduplicated by event ID.
  Avoid a refetch for every event so scrolling remains stable.
- Add a Live execution section with chronological events, relative timestamps,
  an animated live indicator while `status === "in_progress"`, and partial
  metrics.
- Auto-scroll only when the user is already near the end.
- Keep final metrics in the existing execution summary and optionally add
  claim/failure events to the side timeline.

## Phase 4 — agent CLI

Expose a `progress` command that calls `POST /tasks/:id/event`. Agent templates
should instruct agents to post three to five milestone events: setup, work,
tests, diff, and PR. A heartbeat may be added later.

## Phase 5 — types, localization, and validation

- Add a frontend event-name union if useful; changing the Realtime publication
  does not alter generated database types.
- Keep UI strings in the locale namespace.
- Run `npm run build` and relevant lint checks.

## Delivery order and risks

Recommended order: database publication, UI subscription, server events, CLI
progress command, then polish. A useful MVP includes claim/complete/fail events
and the live UI; progress events create the richer experience.

Important constraints:

- Realtime respects RLS and stops when organization access is removed.
- `REPLICA IDENTITY FULL` increases WAL size, which is acceptable for small,
  infrequent events.
- Reject progress outside `in_progress`.
- Always deduplicate cache inserts because initial fetch and Realtime delivery
  can race.
- Cap machine-generated messages and details.

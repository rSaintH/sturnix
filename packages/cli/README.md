# sturnix

CLI to plug a repository into the **Sturnix** task queue — no more editing files by hand in every repo.

## Quick start

```bash
# 1. authenticate once (stores the key in ~/.config/sturnix/config.json, chmod 600)
npx sturnix login

# 2. in each repo, plug it into the queue
cd my-project
npx sturnix init
```

`init` writes:

| File                      | What                                                                             |
| ------------------------- | -------------------------------------------------------------------------------- |
| `docs/STURNIX.md`         | full flow the agent follows (claim → execute → patch → complete)                 |
| `CLAUDE.md` / `AGENTS.md` | short block referencing `docs/STURNIX.md` (updates in place; creates if missing) |
| `.env.local`              | `STURNIX_QUEUE_KEY` (filled in with your key when logged in)                     |
| `.gitignore`              | ensures `.sturnix/` and `.env.local`                                             |

## Idempotent updates

`init` is safe to re-run. The managed content lives between markers:

```
<!-- sturnix:start -->
...managed content...
<!-- sturnix:end -->
```

Re-running `init` replaces only what's **inside** the markers — anything you write **outside** them is preserved. When the templates change on the server, run `npx sturnix init` again to re-sync.

## Authentication

The queue key (`aq_...`) is generated on the site's **API Keys** page. `sturnix login` validates the key against the API and stores it globally; `init` reuses it across repos and fills in `.env.local` automatically.

Key precedence: `--key` > env `STURNIX_QUEUE_KEY` > global config (`login`).

```bash
sturnix login              # paste the key (masked input), validate and store
sturnix whoami             # confirm the key and list the org's systems
sturnix logout             # remove the stored key
```

## Queue commands (agent-facing)

Short wrappers around the API so an agent runs one small command instead of building a giant curl. Each prints JSON to stdout and uses the stored key automatically.

```
sturnix systems                                 # systems + pending counts
sturnix tasks [--system S] [--status pending]   # list tasks
sturnix list-pending [--system S]               # shortcut for --status pending
sturnix task <id>                               # details (attachments w/ signed URLs)
sturnix claim <id> [--agent claude-code] [--base SHA]   # claim (saves HEAD for rewind)
sturnix pull <id> [--dir DIR]                   # download attachments (./.sturnix/<id>/)
sturnix output <id> --file PATH [--mime T]      # upload output attachment
sturnix complete <id> --notes "..." [metrics]   # complete
sturnix fail <id> --error "..."                 # mark failed
sturnix release <id>                            # back to the queue
sturnix rewind <id> [--run] [--branch B]        # reset repo to the task's base commit

```

`complete` metrics (all optional): `--pr-url` `--branch` `--commit` `--diff-stat` `--model` `--effort` `--duration` `--tokens` `--files "a.ts,b.ts"`.

`--pr-url` must be the **real** PR URL (`https://github.com/{owner}/{repo}/pull/{number}`),
never the create-PR link (`.../pull/new/...`) — the API rejects it with `422 invalid_pr_url`.

### Prompt signature verification

`claim` verifies the task's prompt signature against `sturnix.trusted-keys.json`
(the org's authorized public keys, pinned in the repo). If the signature is invalid — or
the system requires signing and the task is unsigned — the CLI **releases the task and
refuses to print the prompt** (exit code 5). This is a hard control: a tampered prompt
never reaches the agent. Run `sturnix keys sync` once and commit the file; review
changes to it in PRs (that's the trust anchor). `--no-verify` bypasses (not recommended).

`claim` saves the repo HEAD (`--base`, defaults to `git rev-parse HEAD`) as the task's
`base_commit_sha` — kept from the **first** claim, so re-claiming a re-queued task never
overwrites the clean starting point. `sturnix rewind <id>` uses it to get back there:
by default it prints the git commands; `--run` executes the safe one (a fresh branch at
the base commit, nothing destroyed). Abandon the bad branch/PR and redo from there.

Exit codes: `0` ok · `1` error · `3` conflict (409, e.g. already claimed) · `4` not found (404).

### Several tasks in one PR

To close many tasks of the **same** system with a single commit/PR: claim each task,
do all the work on one shared branch, open one PR, then `complete` each task with the
**same** `--pr-url` and `--branch`. With `require_pr = true` every task goes to
`in_review`; on merge the webhook completes all of them at once (and a close-without-merge
sends all back to the queue). See `docs/STURNIX.md` step 5 for the full flow.

## Setup commands

```
sturnix login [--key aq_...]
sturnix logout
sturnix whoami
sturnix init [--system <slug>] [--key <aq_...>] [--api-base <url>]
sturnix sync [--system <slug>]
```

- `sturnix sync` — refreshes **only** `docs/STURNIX.md` (and the `CLAUDE.md`/`AGENTS.md` managed block) from the server template. Docs-only, non-interactive, never touches `.env.local`/`.gitignore`. The generated docs tell the agent to run this at the start of every queue session, so the flow it follows is always current. Keeps the current system slug (reads it from the existing file; override with `--system`).
- `--system <slug>` — this repo's system slug. Without it, the CLI lists the org's systems and you pick one.
- `--api-base <url>` — point at another instance (default: production).
- `--key <aq_...>` / env `STURNIX_QUEUE_KEY` override the stored key on any command.

## Requirements

Node >= 18 (uses native `fetch`). Zero dependencies.

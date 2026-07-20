# workaegis

CLI to plug a repository into the **Workaegis** task queue — no more editing files by hand in every repo.

## Quick start

```bash
# 1. authenticate once (stores the key in ~/.config/workaegis/config.json, chmod 600)
npx workaegis login

# 2. in each repo, plug it into the queue
cd my-project
npx workaegis init
```

`init` writes:

| File | What |
|---|---|
| `docs/WORKAEGIS.md` | full flow the agent follows (claim → execute → patch → complete) |
| `CLAUDE.md` / `AGENTS.md` | short block referencing `docs/WORKAEGIS.md` (updates in place; creates if missing) |
| `.env.local` | `WORKAEGIS_QUEUE_KEY` (filled in with your key when logged in) |
| `.gitignore` | ensures `.workaegis/` and `.env.local` |

## Idempotent updates

`init` is safe to re-run. The managed content lives between markers:

```
<!-- workaegis:start -->
...managed content...
<!-- workaegis:end -->
```

Re-running `init` replaces only what's **inside** the markers — anything you write **outside** them is preserved. When the templates change on the server, run `npx workaegis init` again to re-sync.

## Authentication

The queue key (`aq_...`) is generated on the site's **API Keys** page. `workaegis login` validates the key against the API and stores it globally; `init` reuses it across repos and fills in `.env.local` automatically.

Key precedence: `--key` > env `WORKAEGIS_QUEUE_KEY` > global config (`login`).

```bash
workaegis login              # paste the key (masked input), validate and store
workaegis whoami             # confirm the key and list the org's systems
workaegis logout             # remove the stored key
```

## Commands

```
workaegis login [--key aq_...]
workaegis logout
workaegis whoami
workaegis init [--system <slug>] [--key <aq_...>] [--api-base <url>]
```

- `--system <slug>` — this repo's system slug. Without it, the CLI lists the org's systems and you pick one.
- `--api-base <url>` — point at another instance (default: production).

## Requirements

Node >= 18 (uses native `fetch`). Zero dependencies.

const englishDocs = {
  copied: "Copied",
  title: "API documentation",
  subtitle: "Endpoints to integrate your agents (Claude Code, Codex, etc.).",
  agentInstallHeading: "Install with an AI agent",
  agentInstallIntro:
    "Paste the prompt below into your agent (Claude Code, Codex, etc.) inside the system's repository. It installs the CLI, wires the repo into the queue and starts following the Sturnix flow.",
  agentInstallPrompt: `Install Sturnix in this repository and connect it to the task queue.

1. Run: npx sturnix@latest login — paste the aq_... key (ask me for it if you don't have one; generate it on the site's "API Keys" page).
2. Run: npx sturnix@latest init — in the list, pick the system that matches this repository.
   This creates docs/STURNIX.md, adds a block to CLAUDE.md/AGENTS.md, saves STURNIX_ORG_ID and STURNIX_SYSTEM_SLUG in .env.local, pins the organization in .sturnix/config.json and updates .gitignore. The API key remains only in the global keyring.
3. Read docs/STURNIX.md in full — it is the mandatory flow to claim, run and complete tasks (claim, progress, output, complete/fail/release).
4. Validate with: npx sturnix@latest whoami — it should list the organization's systems.
5. Never commit .env.local or the .sturnix/ folder. Never expose the aq_... key in code, logs or notes.

From then on, when I say "check the site" or "do the pending tasks", follow docs/STURNIX.md. During execution, post live progress with "npx sturnix@latest progress <TASK_ID> --message ... --phase ..." at each milestone (setup, tests, diff, PR).`,
  quickSetupHeading: "Quick setup (CLI)",
  cliDesc1: "The fastest way to plug a repo into the queue. It writes ",
  cliDesc2: ", the block in ",
  cliDesc3: ", and fills in ",
  cliDesc4: ". Re-run it anytime to update.",
  baseUrlHeading: "Base URL",
  baseUrlAuth: "Authenticate with the header ",
  lifecycleHeading: "Task lifecycle",
  lc1: "The queue visible to agents is ",
  lc2: ". On systems with ",
  lc3: ", ",
  lc4: " requires ",
  lc5: " (otherwise it returns 422) and moves the task to ",
  lc6: "; the GitHub webhook finishes it on merge.",
  cliCmdHeading: "Agent commands (CLI)",
  cliCmdIntro:
    "After sturnix init, the agent drives the queue with these commands. Lists and details expose only safe metadata; title and prompt appear only after a verified claim. The CLI selects the organization key from the global keyring and the system from the project config.",
  rawFallbackHeading: "Raw API (fallback)",
  rawFallbackIntro:
    "If you can't use the CLI, call the API directly. Authenticate with the header X-API-Key: aq_... — each command above maps to one endpoint.",
  curlHeading: "curl examples",
  exPull: "Download task attachments",
  exListSystems: "List systems",
  exListQueue: "List safe queue metadata (no title or prompt)",
  exTaskDetails: "Task metadata (no title or prompt)",
  exClaim: "Claim a task",
  exProgress: "Post live progress (only while in_progress; non-fatal)",
  exComplete: "Complete with PR and metrics (require_pr system → becomes in_review)",
  exUpload: "Upload output attachment (diff .patch)",
  exFail: "Fail",
  exRelease: "Release",
  signingHeading: "Prompt signing & trusted keys",
  signingIntro:
    "Anti-tampering layer on top of require_pr. The public key that signs tasks is PINNED in the repo (sturnix.trusted-keys.json, committed and reviewed via PR); the CLI verifies the signature against that pin at claim time — offline, without trusting the server. On systems that “require signed tasks”, claim refuses (and returns to the queue, exit 5) any task that is unsigned or has an invalid signature.",
  signingSyncTitle: "Pin the org keys in the repo (run and commit)",
  signingSyncNote:
    "Generates sturnix.trusted-keys.json with the active keys (trusted) and compromised ones (untrusted). Commit the file — the PR review is what applies trust. Re-run after rotating or marking a key compromised.",
  signingEnrollTitle: "Register the signing device",
  signingEnrollNote:
    "The private key is generated non-extractable in the browser (IndexedDB) and never leaves it. Register the public key at /security. The 1st key is free; adding/revoking/marking compromised requires 2FA (AAL2).",
  signingCompromiseTitle: "Compromised key → distrust",
  signingCompromiseNote:
    "In /security → “Organization keys” (admin/owner, with 2FA), mark the key as compromised. It goes into untrusted and claim refuses it even if still in trusted (distrust wins). Apply it to the repos with “Open distrust PRs” (auto-PR via GitHub App) OR manually with keys sync + commit.",
  claudeRefHeading: "CLAUDE.md / AGENTS.md — reference",
  r1: "Paste this short block into the project's ",
  r2: " or ",
  r3: ". It only points to ",
  r4: " — the full content lives there, not in CLAUDE.md.",
  sturnixHeading: "docs/STURNIX.md — per project",
  w1: "Save this content as ",
  w2: ". The CLI keeps the organization and system in local project configuration.",
  w3: "",
  orchHeading: "STURNIX.md — global orchestrator",
  o1: "For the instance that serves all systems: it spawns subagents and delegates until the queue is empty. Each subagent follows the same per-project ",
  o2: ".",
} as const;

export const docs = {
  pt: englishDocs,
  en: englishDocs,
} as const;

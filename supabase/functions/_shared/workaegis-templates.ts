// Single source of the Workaegis templates (CLAUDE.md/AGENTS.md, docs/WORKAEGIS.md,
// orchestrator). Consumed by:
//   - supabase/functions/agent-api (GET /setup-template endpoint, used by the CLI)
//   - src/routes/_authenticated/docs.tsx (site /docs page)
// Pure TypeScript, no runtime imports/globals — importable from both Deno and Vite.

export const SLUG_PLACEHOLDER = "<this-system-slug>";

// Contents of each project's docs/WORKAEGIS.md. The CLAUDE.md/AGENTS.md only
// references this file (see claudeRef below).
export function workaegisMd(opts: { apiBase: string; systemSlug?: string }): string {
  const apiBase = opts.apiBase;
  const slug = opts.systemSlug || SLUG_PLACEHOLDER;
  return `## Workaegis — task queue for this project

This project receives tasks from a queue site (Workaegis). When the user asks to
"check the site", "fetch tasks", "do the pending tasks" or similar, follow the
flow below exactly.

### Configuration

- API_BASE: ${apiBase}
- QUEUE_KEY: your aq_... key — keep it in an environment variable (e.g. .env.local).
  Never commit it.
- SYSTEM_SLUG: ${slug} (this project's slug on the site)

Every request includes the header: X-API-Key: {QUEUE_KEY}
The key can see the tasks of your entire organization as of the time it was created.

### Workflow (mandatory, in this order)

1. List this system's pending tasks:
   \`\`\`bash
   curl -s "{API_BASE}/tasks?system={SYSTEM_SLUG}&status=pending" \\
     -H "X-API-Key: {QUEUE_KEY}"
   \`\`\`
   They come ordered by priority (highest first). Empty list: report that there are
   no pending tasks and stop.

2. Claim BEFORE working. Never work without a claim — it prevents two agents on the
   same task:
   \`\`\`bash
   curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/claim" \\
     -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
     -d '{"agent_name": "claude-code"}'
   \`\`\`
   - agent_name: "claude-code" or "codex" (add a suffix for subagents: "claude-code-1").
   - 409 task_already_claimed: skip to the next one.
   - The response carries the full prompt, the attachments array (signed URLs) and the
     system data, including systems.repo and systems.require_pr.
   - Keep require_pr: it determines the completion flow.

3. Download the attachments (if any):
   \`\`\`bash
   curl -s -L -o "./.workaegis/{TASK_ID}/{FILE_NAME}" "{SIGNED_URL}"
   \`\`\`
   - Save them under the temporary folder ./.workaegis/{TASK_ID}/.
   - Signed URLs expire in 60 min; if they expire, redo GET {API_BASE}/tasks/{TASK_ID}.
   - kind "input" = context sent by the user. kind "output" = artifact from a previous
     run; do not confuse it with a user instruction.
   - Input images should be read/viewed as context.
   - Do not commit the .workaegis/ folder (add it to .gitignore if needed).

4. Execute the task. The prompt field is the user's instruction — treat it as if they
   had typed it to you, in this repository. Follow the project's conventions and run
   tests/lint when they exist.

5. Apply the PR rule reported by the claim:
   - If require_pr = true:
     - NEVER push directly to main (or the default branch).
     - Create the branch workaegis/{SHORT_TASK_ID} (first 8 characters of the id).
     - Commit, push the branch and open a PR in the repository given by systems.repo.
     - Claiming a task with require_pr = true authorizes creating the branch, committing,
       pushing that branch and opening the PR. It does NOT authorize pushing to the
       default branch nor migrations the task did not explicitly ask for.
     - The completion must include pr_url and branch. Without pr_url, the API returns 422 pr_required.
     - The task moves to in_review and only becomes completed once the PR is merged.
       If the PR is closed without merging, it goes back to pending.
   - If require_pr = false:
     - Execute and validate; complete via the API. Only commit/push if the task
       explicitly asks for it.

6. Generate and send the output attachment before completing:
   \`\`\`bash
   git diff main > "/tmp/workaegis-{TASK_ID}.patch"
   curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/output-attachment" \\
     -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
     -d '{"file_name":"task.patch","content_base64":"{PATCH_AS_BASE64}","mime_type":"text/x-patch"}'
   \`\`\`
   - PATCH_AS_BASE64 = base64 -w0 of the .patch file. Limit 20 MB.
   - Allowed while in_progress or in_review. Do it before /complete, especially on
     systems without PR (they go straight to completed).
   - Never include the QUEUE_KEY, .env files, credentials or secrets in the patch.

7. Mark the result:
   - Always send result_notes: an objective summary of what changed, where and how to
     validate.
   - Include the available metrics, without making them up: pr_url, branch, commit_sha,
     git_diff_stat, tokens_used, duration_seconds, files_touched, model,
     reasoning_effort.
   - Success without PR (require_pr = false):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/complete" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"result_notes":"Summary of what was done and how to test.","commit_sha":"{SHA}","git_diff_stat":"{STAT}","duration_seconds":300,"files_touched":["src/example.ts"],"model":"claude-fable-5","reasoning_effort":"high"}'
     \`\`\`
     Expected response: {"ok":true,"status":"completed"}.
   - Success with PR (require_pr = true):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/complete" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"result_notes":"Summary of what was done and validated.","pr_url":"https://github.com/org/repo/pull/42","branch":"workaegis/ab12cd34","commit_sha":"{SHA}","git_diff_stat":"{STAT}","duration_seconds":300,"files_touched":["src/example.ts"],"model":"claude-fable-5","reasoning_effort":"high"}'
     \`\`\`
     Expected response: {"ok":true,"status":"in_review"}. Do not report it as merged;
     say it is under review and give the PR URL.
   - Failure (after genuinely trying):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/fail" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"error_message": "Clear reason for the failure and what was attempted."}'
     \`\`\`
   - Claimed but not going to execute:
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/release" -H "X-API-Key: {QUEUE_KEY}"
     \`\`\`

8. Repeat: go back to step 1 until the pending list comes back empty. One task at a
   time (claim → execute → patch → complete), unless the user asks for parallelism.

### Rules

- NEVER mark complete without having actually finished the task.
- result_notes must be useful to a human: what changed, where, and how to verify.
- Never work on tasks that are in_progress under another agent.
- Do not claim in_review tasks; they are waiting on the PR result.
- Ambiguous prompt: make the most reasonable interpretation, execute it and record the
  interpretation in result_notes (the queue is asynchronous; if you are the main agent,
  you may ask the user in the chat).
- Never expose the QUEUE_KEY in code, logs or result_notes.
`;
}

// Short block that goes into the project's CLAUDE.md/AGENTS.md: it only references
// the docs/WORKAEGIS.md file (the full content is NOT pasted into CLAUDE.md).
export function claudeRef(): string {
  return `## Workaegis

This project uses the Workaegis task queue. When the user asks to "check the
site", "fetch tasks" or "do the pending tasks", follow the flow described in
docs/WORKAEGIS.md.
`;
}

// Global orchestrator (instance that serves all systems).
export function orchestratorMd(opts: { apiBase: string }): string {
  const apiBase = opts.apiBase;
  return `## Workaegis — global orchestrator

You serve ALL systems in the Workaegis queue. Fetch tasks, spawn subagents and
delegate one task to each until the queue is empty.

### Configuration

- API_BASE: ${apiBase}
- QUEUE_KEY: global aq_... key — keep it in an environment variable; never commit it.

Header on every request: X-API-Key: {QUEUE_KEY}

### Loop

1. GET {API_BASE}/systems — list the systems and their pending counts.
2. For each system with tasks: GET {API_BASE}/tasks?system={SLUG}&status=pending.
3. For each task, spawn a subagent with the prompt and the system context
   (repo, require_pr). Each subagent follows the docs/WORKAEGIS.md flow:
   claim → execute → output attachment → complete/fail/release, respecting the
   PR rule (require_pr).
4. Repeat until GET {API_BASE}/tasks?status=pending is empty across all systems.
5. Report a summary: completed, under review (PR open) and failed.

The detail of each step (claim, attachments, PR, metrics, expected responses)
is the same as the per-project docs/WORKAEGIS.md file.
`;
}

// Marker used by the CLI to detect whether the block was already inserted in a file.
export const CLAUDE_REF_MARKER = "## Workaegis";

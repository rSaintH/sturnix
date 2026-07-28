Read /home/rafa/workspace/agent-queue/docs/CONTEXT.md to understand the system before making changes.

<!-- sturnix:start -->
## Sturnix

This project uses the Sturnix task queue. When the user asks to "check the
site", "fetch tasks" or "do the pending tasks":

1. First refresh the flow: `npx sturnix@latest sync` (rewrites the managed docs
   with the latest server version and migrates legacy project context when needed).
2. Then read and follow docs/STURNIX.md.
<!-- sturnix:end -->

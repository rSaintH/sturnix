# Historical plan — product refinements

This document records the implementation plan for eight product refinements.
The dependency order was `8 → 3 → 6 → 1 → 2 → 7 → 4 → 5`, with a build, lint
run, and separate commit after each item.

## 1. Prevent creation of a task without a verifiable signature

Goal: when `system.require_signed_task = true`, prevent task creation if the
current device cannot produce a verifiable signature.

Block when the system requires signing and either Ed25519 is unavailable or
the device key is not registered as an active `user_signing_keys` key. The
private key itself is generated automatically, so its absence is not the
condition.

Implementation:

- Include `require_signed_task` when loading systems in `new-task.tsx`.
- Probe Ed25519 support by attempting `generateKey`, then cache the result.
- Check whether `getSigningKeyInfo().keyId` belongs to the user's active keys.
- Disable creation and display an inline destructive card. Direct the user to
  register the device at `/security`, or explain that the browser is
  unsupported.
- Add the card copy to both locale files.

## 2. Let admins view organization signing keys

Goal: owners and admins can inspect member signing keys as the foundation for
the distrust workflow.

- Add `org_signing_keys(p_org uuid)` as a `SECURITY DEFINER` RPC.
- Validate `is_org_admin(p_org)` internally.
- Return `key_id, user_id, email, label, created_at, revoked_at` for current
  organization members.
- Display the result in an Organization keys section on `/security`, visible
  only to owners/admins.
- Follow the `org_members_with_email` RPC pattern instead of opening broad RLS
  access.

## 3. Remove deployments from the main system tab

Remove `SystemDeploymentsPanel` from `system.$slug.tsx`. Keep the component for
the dedicated `/deployments` page.

## 4. Add a docked task composer

Goal: on a specific system page, New task opens a persistent docked panel that
reflows the layout instead of covering it. The all-systems view continues to
navigate to `/new-task`.

- Extract the form from `new-task.tsx` into
  `components/task-composer-panel.tsx`, including title, prompt, priority,
  attachments, and `signTask`.
- Store `composerOpen` per system in `system.$slug.tsx`.
- Use a split layout with a roughly 380–420 px right column. On narrow screens,
  it may become a drawer.
- Close only through its close action or when changing system/tab. Do not add
  it to Cmd+K.
- After creation, stay on the page and preserve the current task filter. The
  existing Realtime subscription updates the list.

## 5. Mark a signing key as compromised and propagate distrust

Goal: an AAL2 owner/admin can mark a public key compromised. The key leaves the
trusted set and enters an explicit untrusted set. Distrust wins if a key appears
in both sets.

- Add `user_signing_keys.compromised_at timestamptz`.
- Require both `is_org_admin` and `auth.jwt()->>'aal' = 'aal2'` in the mutation
  RPC.
- Include compromised IDs as `untrusted` in developer-generated trusted-key PRs.
- Keep key-list retrieval and trusted-file writes out of the agent CLI.
- Make `claim` reject a signer in `untrusted`, even if also present in
  `trusted`.
- Add Mark as compromised to the organization-key UI, reusing the `/security`
  AAL2 step-up.

Automatic PR propagation requires `contents:write` and
`pull_requests:write` on the GitHub App. A `github-app` action can then update
`sturnix.trusted-keys.json` in each organization repository on a new branch and
open a PR. If those scopes are unavailable, provide the admin with the exact
diff and manual instructions.

## 6. Show API key ownership to admins

On `/api-keys`, owners/admins load `org_members_with_email(activeOrg)` and map
`api_keys.user_id` to an owner email. Regular members continue to see only
their own keys under the existing RLS policies.

## 7. Filter insights by API key and preserve claim history

Attribution must come from events rather than a single current-owner field,
because a task may be claimed, released, and claimed by another key.

- Add `api_key_id` to the `detail` of each `claimed` event.
- Emit `released` on `/release` and when a closed, unmerged PR returns a task
  to the queue.
- An optional `tasks.claimed_by_api_key_id` may cache the latest claimant, but
  events remain the source of truth.
- Add an API-key selector to Insights. Include revoked keys with a Revoked tag
  and filter tasks by matching `claimed` events.
- Render the full ordered sequence in task/activity timelines:
  claim A → release → claim B → PR/completion.

A local Git rewind is not itself a server event. The timeline records the
release/requeue and later claim.

## 8. Remove duplicate body titles

Remove the body `<h1>` and subtitle blocks from `/security` and `/activity`;
retain `usePageTitle` so the shell remains the single title location.

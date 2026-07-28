# Implementation brief — Sturnix product refinements

Implement the eight refinements described in
`docs/REFINEMENTS-PLAN.md`. That plan is the source of truth for scope; this
file records the execution runbook and important constraints.

## Read first

1. Root `CLAUDE.md`.
2. `docs/CONTEXT.md` for architecture, RLS, Edge Functions, and conventions.
3. `docs/PROMPT-SIGNING.md` for the existing prompt-signing model.
4. `docs/REFINEMENTS-PLAN.md` for the eight changes.

## Execution order

Use `8 → 3 → 6 → 1 → 2 → 7 → 4 → 5`. Keep one commit per item and run
`npm run build` and `npm run lint` before each commit. Item 5 comes last because
it may require new GitHub App permissions.

## Existing signing implementation

- `user_signing_keys` stores `key_id`, `user_id`, `public_key`, `label`,
  `created_at`, and `revoked_at`. The first key is allowed without AAL2;
  subsequent key management requires `auth.jwt()->>'aal' = 'aal2'`.
- `tasks` has `prompt_sig`, `signer_key_id`, `sig_nonce`, and
  `base_commit_sha`.
- `systems` has `require_pr` and `require_signed_task`.
- `src/lib/signing.ts` keeps a non-extractable Ed25519 private key in IndexedDB.
  Task creation signs in `new-task.tsx`; `/security` handles device enrollment,
  revocation, and MFA/TOTP.
- `packages/cli/index.mjs` verifies claims against
  `sturnix.trusted-keys.json`, releases invalid claims, and exits with code 5.
  The later developer-only trust flow removed agent-side key synchronization.
- `agent-api` no longer exposes signing keys to queue credentials. It verifies
  the developer-approved file on the repository default branch before returning
  task content.
- The byte-for-byte canonical payload in both web and CLI code is:

```js
JSON.stringify(["sturnix-task-v1", org_id, system_id, title, nonce, prompt]);
```

## Deployment runbook

The Supabase project ref is `udljbavgkwtikshrejei`. Never commit `.env.local`
or copy its credentials into code or documentation.

- Web: pushing `main` triggers a Vercel deployment.
- Edge Function:

  ```bash
  SUPABASE_ACCESS_TOKEN=<local-token> npx supabase functions deploy <function> \
    --project-ref udljbavgkwtikshrejei
  ```

- Migration:

  ```bash
  SUPABASE_ACCESS_TOKEN=<local-token> npx supabase db push \
    --password '<local-database-password>'
  ```

  Some Supabase CLI versions attempt to parse `.env.local` and reject variable
  names containing hyphens. Temporarily move the file out of the way for the
  command and restore it immediately afterward.

- CLI: bump `packages/cli/package.json`, publish from `packages/cli/` using a
  temporary untracked `.npmrc`, then remove it. Templates come from
  `supabase/functions/_shared/sturnix-templates.ts`; redeploy `agent-api` when
  they change because `/setup-template` serves them.

## Engineering conventions

- Add idempotent timestamped migration files; never edit an applied migration.
- Update `src/integrations/supabase/types.ts` manually after schema changes.
- Put user-visible copy in `src/locales/<namespace>.ts` for both `pt` and `en`,
  and register new namespaces in `src/locales/index.ts`.
- Let the TanStack router plugin generate route registrations. Never edit
  `src/routeTree.gen.ts` manually.
- Prefer `SECURITY DEFINER` RPCs with internal authorization for admin-scoped
  reads.
- `agent-api` uses the service role but must still filter every operation by
  the `org_id` resolved from `X-API-Key`.
- Write documentation and code comments in English and preserve the approved
  visual system unless the requested item changes it.

## Item-specific reminders

- Item 1 blocks when signing is required and either Ed25519 is unsupported or
  the device key is unregistered.
- Items 2 and 6 use internally authorized `SECURITY DEFINER` RPCs.
- Item 7 attributes execution through the complete claim/release event history.
- Item 4 is a docked split pane, not a modal.
- Item 5 requires AAL2 and makes `untrusted` override `trusted`; automatic
  propagation may require expanded GitHub App permissions.

## Done criteria

An item is done only after a clean build and relevant lint checks, its own
commit, deployment of every changed runtime layer, and a quick endpoint or UI
verification.

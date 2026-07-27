# Historical plan — multi-organization architecture

This document records the decisions and phased implementation that converted
the original single-user queue into the current multi-organization Sturnix
model. The resulting architecture is summarized in
[CONTEXT.md](CONTEXT.md).

## Fixed decisions

- A user may belong to multiple organizations and may create organizations
  through self-service.
- Roles are `owner`, `admin`, and `member`.
- API keys belong to both a user and an organization. An API key lets an agent
  work across the whole organization queue.
- Business tables are scoped by `org_id`; no organization is hard-coded.
- Site authentication is not domain-restricted. Optional verified-domain
  policy belongs to each organization.
- There is one platform GitHub App and one installation record per
  organization.
- Every organization must retain at least one owner.

## Implementation rules

- Add new timestamped, idempotent migrations; never edit an applied migration.
- Update generated-style TypeScript database types after schema changes.
- Use `SECURITY DEFINER` helpers/RPCs to avoid recursive RLS and validate
  authorization inside each RPC.
- Edge Functions use the service role but must explicitly scope every query by
  the organization resolved from the authenticated request.
- Keep all secrets outside the repository.

## Phase 1 — schema, memberships, invitations, and backfill

Create the identity tables:

- `orgs(id, name, slug, created_by, created_at)`.
- `org_members(org_id, user_id, role, created_at)` with a composite primary key
  and a role check for `owner/admin/member`.
- `org_invites(id, org_id, email, role, token_hash, expires_at, accepted_at,
invited_by, created_at)`.
- `github_installations(org_id, installation_id, account_login, account_type,
created_at, updated_at)`.

Create non-recursive authorization helpers:

- `org_role(p_org uuid)`.
- `is_org_member(p_org uuid)`.
- `is_org_admin(p_org uuid)`.

Use `SECURITY DEFINER`, a fixed `search_path`, and restricted execute grants.
Add `protect_last_owner` so the last owner cannot be removed or demoted.

Add `org_id` to:

- `systems`
- `tasks`
- `task_attachments`
- `api_keys`

Backfill in a transaction:

1. Create one default organization.
2. Insert existing users as members, preserving the original account owner as
   owner where possible.
3. Assign every existing system to the default organization.
4. Derive task and attachment organization from their system/task.
5. Assign API keys through their owning user.
6. Validate that no `org_id` remains null.

After validation, set `org_id NOT NULL`, add foreign keys and indexes, and
change unique constraints such as system slug from global uniqueness to
organization uniqueness.

Move GitHub installation state out of global application configuration and
into `github_installations`.

## Phase 2 — RLS and organization RPCs

Apply organization-scoped policies:

- Members can read their organization and memberships.
- Owners/admins manage membership and invitations.
- Members read organization business data.
- Owners/admins manage systems and organization configuration.
- Task, attachment, and API-key mutations allow the owner or an
  organization admin as appropriate.
- Storage access derives the organization from the first path segment:
  `{org_id}/{task_id}/...`.

Replace legacy owner-only policies rather than layering conflicting policies on
top of them.

Core RPCs:

- `create_org(name, slug)` creates an organization and its initial owner in one
  transaction.
- `create_org_invite(org_id, email, role)` validates admin permissions,
  normalizes the email, stores only a token hash, and returns the one-time raw
  token.
- `accept_org_invite(token)` validates hash, expiry, email match, and accepted
  state before upserting membership.
- `org_members_with_email(org_id)` exposes member identity to authorized
  organization admins without opening access to `auth.users`.
- Membership role update/removal RPCs enforce last-owner protection.

## Phase 3 — active-organization frontend

Add an organization provider/hook that:

- Loads memberships and organizations.
- Persists the selected organization in `localStorage`.
- Exposes `orgs`, `activeOrg`, `activeRole`, `setActiveOrg`, and `loading`.
- Redirects users with no organization to `/onboarding`.
- Invalidates organization-scoped queries after a switch.

Add:

- `/onboarding` for self-service organization creation.
- `/invite/$token` for invitation acceptance.
- An organization switcher in the header.

Every existing list must filter by `activeOrg.id`, and every insert must include
`org_id`. Query keys must include the active organization ID to prevent cache
leakage across organizations.

## Phase 4 — organization settings

Create an organization settings page for:

- Organization name/slug.
- Member list and roles.
- Email and link invitations.
- Pending invitation revocation.
- Member removal.
- Owner-only organization deletion.

Hide or disable controls by role, but rely on server-side authorization as the
actual security boundary.

The later verified-domain feature extends this phase with `org_domains`,
challenge verification, auto-join policy, and membership blocks.

## Phase 5 — organization-scoped agent API

Change API-key resolution to return both `user_id` and `org_id`. Scope every
`systems`, `tasks`, and `task_attachments` operation to that organization.

Expected behavior:

- `GET /systems` and `GET /tasks` return organization-wide data.
- `claim` remains atomic and cannot cross organizations.
- `complete`, `fail`, `release`, event posting, and output attachment upload
  validate organization ownership.
- Storage paths begin with the organization ID.
- Creating or revoking a key records its organization and owner.

Test with two organizations and verify that each key sees only its own
organization, including when IDs from another organization are supplied
directly.

## Phase 6 — GitHub App installations per organization

`github-app`:

- Persist installation IDs against the organization carried in signed state.
- Validate the user's organization membership before setup or management
  actions.
- List repositories and sync deployments through the organization's
  installation.

`github-webhook`:

- Resolve the installation and repository to the corresponding organization
  and system.
- Scope task transitions by that organization/system.
- Preserve delivery idempotency.

Frontend:

- Show installation status for the active organization.
- Install/manage the App in organization context.
- Configure each system repository from repositories accessible to that
  installation.

## Manual validation checklist

- Create two organizations with overlapping member sets.
- Verify member, admin, and owner permissions.
- Confirm that the last owner cannot leave, be removed, or be demoted.
- Test invitation creation, expiry, email matching, acceptance, and replay.
- Switch organizations and verify query caches and UI data never leak.
- Test API keys from each organization against every agent endpoint.
- Install the GitHub App for separate organizations and verify repository and
  webhook isolation.
- Run the production build and relevant lint checks.

## Explicitly out of scope for the original rewrite

- Billing and plan enforcement.
- Cross-organization task sharing.
- Multiple isolated GitHub Apps per organization.
- Organization-specific Supabase projects.
- A global domain gate for site login.

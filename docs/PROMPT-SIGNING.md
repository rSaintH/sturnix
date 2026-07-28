# Prompt signing (tamper and compromised-server protection)

This is a defense-in-depth layer on top of `require_pr`. It ensures that an
agent executes **exactly** the prompt signed by its author, even if the server
or database is compromised. It complements, but does not replace, human PR
review.

## Principles

- The private key **never leaves the author's browser**. It is a
  non-extractable WebCrypto key stored in IndexedDB.
- The server is an untrusted store for prompts and signatures; it never sees
  the private key.
- Final trust comes from the public key pinned in the repository default branch
  at `sturnix.trusted-keys.json`, committed by an authenticated developer action
  from the Security page. Both the API and CLI verify against this pin.
- Verification happens before and during `claim`. On failure, neither layer
  prints the prompt, so the agent never sees it.
- Adding, replacing, revoking, or distrusting a key linked to an account
  requires 2FA (AAL2), enforced by RLS/RPCs.

## Keys

| Key     | Location                                                                            | Algorithm             |
| ------- | ----------------------------------------------------------------------------------- | --------------------- |
| Private | IndexedDB (non-extractable `CryptoKey`)                                             | Ed25519               |
| Public  | `user_signing_keys` on the server and `sturnix.trusted-keys.json` in the repository | Ed25519 (SPKI base64) |

There is one key per device/browser. An account may authorize multiple public
keys.

## Canonical payload

```js
JSON.stringify(["sturnix-task-v1", org_id, system_id, title, nonce, prompt]);
```

The signature covers the UTF-8 bytes. `nonce` is a client-generated UUID stored
as `sig_nonce`. Binding the signature to the organization, system, title,
nonce, and prompt prevents a compromised server from moving it to a different
prompt or system.

## Flows

1. **Enrollment:** the browser generates a key pair, stores the private key in
   IndexedDB, and inserts the public key into `user_signing_keys`. The first key
   is allowed without AAL2; later key management requires AAL2.
2. **Task creation:** the browser signs the payload and inserts `prompt_sig`,
   `signer_key_id`, and `sig_nonce`.
3. **Repository approval:** an admin/owner with verified 2FA uses **Sync keys**
   on the Security page. The GitHub App commits `sturnix.trusted-keys.json`
   directly to the repository default branch. Agents cannot fetch the
   organization key list or create the pin.
4. **Claim:** before returning the prompt, the API loads the pin from the
   GitHub default branch and verifies the signature. The CLI then verifies
   again against the committed, locally unchanged copy. Either layer refuses
   invalid or unapproved content without printing the prompt.
5. **Rotation and regular synchronization:** require AAL2 and write directly to
   the default branch. Compromise/distrust continues to use a reviewable PR.

## Schema

- `user_signing_keys(key_id, user_id, public_key, label, created_at,
revoked_at, compromised_at)`.
- `tasks(prompt_sig, signer_key_id, sig_nonce)`.
- `systems.require_signed_task boolean default false`.

## Enforcement

| Layer                             | Strength | Protects against                        |
| --------------------------------- | -------- | --------------------------------------- |
| API + CLI verification on `claim` | Hard     | Execution of a tampered prompt          |
| Developer-only default-branch pin | Hard     | Agent self-approval                     |
| AAL2 for key changes              | Hard     | A compromised account                   |
| `require_pr` and diff review      | Hard     | Unsafe code reaching the default branch |

## Limits

Signing does not stop a malicious authorized author, indirect injection through
an attachment/repository, or a compromised author device. It proves integrity
and authenticity, not intent.

Direct synchronization prioritizes convenience: a compromised Sturnix backend
holding the GitHub App credentials could update an unprotected default branch.
Use GitHub branch protection if the threat model must require an independent
repository review. This does not let an agent holding only a queue key sync
keys.

## Dependencies

- Supabase Auth MFA/TOTP must be enabled for AAL2 key management. First-key
  enrollment does not require 2FA.
- Ed25519 support is required in browser WebCrypto and Node's `crypto` module.

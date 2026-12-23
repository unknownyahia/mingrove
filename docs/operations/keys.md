# Keys and secrets

> **Reference only.** There is no hosted deployment (D-33); the parts about a host's secret store apply to the reference deployment in `deploy/`. Local development generates its keys with `npm run env:keys` (README).

Every key has one purpose (ASVS 11.1, 13.3). Keys are 32 random bytes from the operating system CSPRNG, base64url encoded (`npm run env:keys` prints a fresh set). Hosted environments keep them in the host's secret store and pass them to the containers as environment variables; they never appear in the repository, images, logs or backups of the application.

## Inventory

| Variable | Purpose | Algorithm | Rotation |
| --- | --- | --- | --- |
| `CSRF_HMAC_KEY` | CSRF values derived from session and challenge tokens | HMAC-SHA256 | Any time; open pages fetch a new value on the next request after reloading |
| `CURSOR_HMAC_KEY` | Signed list cursors | HMAC-SHA256 | Any time; old cursors are refused and lists restart from the first page |
| `RATE_HMAC_KEY` | Pseudonymous rate-limit subjects | HMAC-SHA256 | Any time; counters restart |
| `INVITE_HMAC_KEY` | Digest of an invitation's intended email | HMAC-SHA256 | Outstanding email-bound invitations stop matching; reissue them |
| `AUDIT_HMAC_KEY` | Pseudonyms for deleted members in the audit log | HMAC-SHA256 | Only with the owner's agreement: pseudonyms before and after rotation no longer match |
| `MFA_KEYRING`, `MFA_ACTIVE_KEY_ID` | Sealing TOTP secrets | AES-256-GCM | Keyring rotation below |
| `WALG_LIBSODIUM_KEY` | Encrypting backups | libsodium secretbox | Keep the previous key until every backup made with it has expired (35 days) |
| Database, storage and mail credentials | Service access | Provider-defined | Provider procedures; one credential per service and environment |

## Rotating the MFA keyring

`MFA_KEYRING` lists `id:key` pairs; `MFA_ACTIVE_KEY_ID` names the key that seals new secrets. Every listed key can open existing secrets.

1. Generate a key and add it to the keyring: `MFA_KEYRING=k2:<new>,k1:<old>`, keep `MFA_ACTIVE_KEY_ID=k1`. Deploy.
2. Switch `MFA_ACTIVE_KEY_ID=k2`. Deploy. New enrollments use `k2`.
3. Existing secrets stay sealed with `k1` until members re-enroll. To retire `k1`, ask the affected members to replace their authenticator (Settings → Security), or keep `k1` in the ring.
4. Remove `k1` only when no active enrollment uses it: `SELECT count(*) FROM "MfaEnrollment" WHERE state = 'ACTIVE' AND "keyVersion" = 'k1'` returns 0.

A missing or wrong key never weakens sign-in: opening a secret fails closed and the member gets a temporary error (ASVS 16.5.3).

## Suspected compromise

1. Pause risky features from Administration → Controls, or set `EMERGENCY_PAUSE_<KEY>=true` and redeploy (D-22).
2. Rotate the affected key as above. For `MFA_KEYRING`, also revoke all sessions (Administration → Controls → Sign everyone out) and require re-enrollment of affected accounts.
3. Rotate database, storage and mail credentials at the provider.
4. Record the incident, the affected period and the actions in the audit notes (docs/operations/incident.md).

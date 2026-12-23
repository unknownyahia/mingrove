// Prints fresh random keys in .env format for a development or test setup:
//   node scripts/dev/generate-keys.mjs >> .env
// Hosted environments generate their keys in the secret store instead.
import { randomBytes } from "node:crypto"

const key = () => randomBytes(32).toString("base64url")
const lines = ["CSRF_HMAC_KEY", "CURSOR_HMAC_KEY", "RATE_HMAC_KEY", "INVITE_HMAC_KEY", "AUDIT_HMAC_KEY"].map(name => `${name}=${key()}`)
const id = `k${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`
lines.push(`MFA_KEYRING=${id}:${key()}`, `MFA_ACTIVE_KEY_ID=${id}`)
process.stdout.write(`${lines.join("\n")}\n`)

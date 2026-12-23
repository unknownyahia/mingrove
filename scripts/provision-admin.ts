// npm run admin:provision -- --email <address>     (D-15)
// Runs on the host with the migration database credentials.
import { disconnectDb } from "../lib/server/db/prisma"
import { provisionAdministrator } from "../lib/server/moderation/provision"

const index = process.argv.indexOf("--email")
const email = index >= 0 ? process.argv[index + 1] : undefined
if (!email) {
    console.error("Usage: npm run admin:provision -- --email <address>")
    process.exit(2)
}
provisionAdministrator(email)
    .then(result => console.log(`Account ${result.userId} is now the administrator. Its sessions were revoked; sign in again to use the new role.`))
    .catch(error => {
        console.error(String(error?.message ?? error))
        process.exitCode = 1
    })
    .finally(() => disconnectDb())

// npm run media:reconcile [-- --dry-run]   (restore runbook step 5)
import { disconnectDb } from "../lib/server/db/prisma"
import { reconcileMedia } from "../lib/server/media/reconcile"

reconcileMedia({ dryRun: process.argv.includes("--dry-run") })
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => {
        console.error(String(error?.stack ?? error))
        process.exitCode = 1
    })
    .finally(() => disconnectDb())

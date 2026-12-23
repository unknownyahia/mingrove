// Privacy-aware restore (D-10; MINGROVE section 6.5, restore runbook).
//   npm run privacy:reconcile -- --verify
//   npm run privacy:reconcile -- --apply
//   npm run privacy:reconcile -- --sign-off "<name>" --note "<counts and checks>"
// Run --apply only with the web and worker containers stopped.
import { withTransaction } from "../lib/server/db/transaction"
import { disconnectDb } from "../lib/server/db/prisma"
import { writeAudit } from "../lib/server/moderation/audit"
import { reconcile, verifyChain } from "../lib/server/privacy/journal"

async function main() {
    const args = process.argv.slice(2)
    if (args.includes("--verify")) {
        const chain = await verifyChain()
        const first = chain[0]?.entries[0]?.createdAt
        const last = chain.at(-1)?.entries.at(-1)?.createdAt
        console.log(`Chain verified: ${chain.length} segments, ${chain.reduce((sum, segment) => sum + segment.entries.length, 0)} entries, ${first ?? "-"} to ${last ?? "-"}`)
        return
    }
    if (args.includes("--apply")) {
        const result = await reconcile()
        console.log(JSON.stringify(result, null, 2))
        console.log("Next: npm run media:reconcile, the smoke suite, then the owner's sign-off.")
        return
    }
    const signOff = args.indexOf("--sign-off")
    if (signOff >= 0 && args[signOff + 1]) {
        const noteIndex = args.indexOf("--note")
        await withTransaction(tx => writeAudit(tx, {
            actor: null, action: "RESTORE_COMPLETED", targetKind: "system", targetRef: "restore",
            reason: `Signed off by ${args[signOff + 1]}`.slice(0, 300), details: { note: noteIndex >= 0 ? args[noteIndex + 1] : null }
        }))
        console.log("Restore sign-off recorded.")
        return
    }
    console.error("Usage: privacy:reconcile -- --verify | --apply | --sign-off <name> [--note <text>]")
    process.exitCode = 2
}

main().catch(error => {
    console.error(String(error?.stack ?? error))
    process.exitCode = 1
}).finally(() => disconnectDb())

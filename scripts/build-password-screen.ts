// Builds data/breached-passwords.txt.gz (D-08) from SecLists'
// Passwords/Common-Credentials/xato-net-10-million-passwords.txt at a pinned commit.
//
//   git clone --filter=blob:none --no-checkout --depth 1 https://github.com/danielmiessler/SecLists.git /tmp/seclists
//   git -C /tmp/seclists checkout 3075205c4515516f99ce22eddb2271a2ff4dd609 -- Passwords/Common-Credentials/xato-net-10-million-passwords.txt
//   npm run password-screen:build -- --source /tmp/seclists/Passwords/Common-Credentials/xato-net-10-million-passwords.txt
//
// Keeps entries of 15 to 128 code points in source order (case-insensitive
// duplicates dropped), writes a deterministic gzip file and records its SHA-256
// in data/breached-passwords.sha256, which CI checks (`--check`).
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { gzipSync } from "node:zlib"

export const SOURCE_COMMIT = "3075205c4515516f99ce22eddb2271a2ff4dd609"
export const SOURCE_SHA256 = "c95989fecfae9c91aa9f5c730344d5cabd6335bb094c9c60aba16bf1742a72fe"
const OUTPUT = "data/breached-passwords.txt.gz"
const DIGEST_FILE = "data/breached-passwords.sha256"

function codePoints(value: string) {
    let count = 0
    for (const _ of value) count++
    return count
}

function sha256(data: Buffer) {
    return createHash("sha256").update(data).digest("hex")
}

function check() {
    const recorded = readFileSync(DIGEST_FILE, "utf8").trim().split(/\s+/)[0]
    const actual = sha256(readFileSync(OUTPUT))
    if (recorded !== actual) {
        console.error(`${OUTPUT}: SHA-256 ${actual} does not match ${DIGEST_FILE} (${recorded})`)
        process.exit(1)
    }
    console.log(`${OUTPUT}: SHA-256 verified (${actual})`)
}

function build(source: string) {
    const raw = readFileSync(source)
    const sourceHash = sha256(raw)
    if (sourceHash !== SOURCE_SHA256) {
        console.error(`Source SHA-256 ${sourceHash} is not the pinned ${SOURCE_SHA256}`)
        process.exit(1)
    }
    const seen = new Set<string>()
    const kept: string[] = []
    for (const line of raw.toString("utf8").split("\n")) {
        const entry = line.replace(/\r$/, "")
        const length = codePoints(entry)
        if (length < 15 || length > 128) continue
        const key = entry.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        kept.push(entry)
    }
    const gz = gzipSync(Buffer.from(kept.join("\n") + "\n", "utf8"), { level: 9 })
    writeFileSync(OUTPUT, gz)
    const digest = sha256(gz)
    writeFileSync(DIGEST_FILE, `${digest}  ${OUTPUT}\n# source: SecLists ${SOURCE_COMMIT} Passwords/Common-Credentials/xato-net-10-million-passwords.txt (sha256 ${SOURCE_SHA256})\n# entries: ${kept.length} (15-128 code points, case-insensitive duplicates removed)\n`)
    console.log(`Wrote ${OUTPUT}: ${kept.length} entries, ${gz.length} bytes, sha256 ${digest}`)
}

const args = process.argv.slice(2)
if (args.includes("--check")) check()
else {
    const index = args.indexOf("--source")
    if (index < 0 || !args[index + 1]) {
        console.error("Usage: password-screen:build -- --source <xato-net-10-million-passwords.txt> | --check")
        process.exit(2)
    }
    build(args[index + 1])
}

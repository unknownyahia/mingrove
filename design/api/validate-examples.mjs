// Validates the example export and journal segments against their schemas.
// Usage (from the repository root):
//   npm install --no-save --prefix design/api ajv@8 ajv-formats@3
//   node design/api/validate-examples.mjs
import { readFileSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(here, "package.json"))
const Ajv2020 = require("ajv/dist/2020").default
const addFormats = require("ajv-formats")
const ajv = new Ajv2020({ allErrors: true, strict: true })
addFormats(ajv)
const load = file => JSON.parse(readFileSync(join(here, file), "utf8"))
const exportSchema = load("export-manifest.schema.json")
const journalSchema = load("journal-segment.schema.json")
ajv.addSchema(exportSchema)
ajv.addSchema(journalSchema)
let failures = 0
function check(label, schemaRef, value) {
    const validate = ajv.getSchema(schemaRef)
    if (validate(value)) return
    failures++
    console.error(`FAIL ${label}:`, JSON.stringify(validate.errors, null, 1))
}
const exportDir = join(here, "examples", "export")
const manifest = JSON.parse(readFileSync(join(exportDir, "manifest.json"), "utf8"))
check("manifest.json", exportSchema.$id, manifest)
for (const file of manifest.files.filter(entry => entry.schema)) {
    const body = readFileSync(join(exportDir, file.path))
    if (createHash("sha256").update(body).digest("hex") !== file.sha256) { failures++; console.error(`FAIL checksum ${file.path}`) }
    check(file.path, `${exportSchema.$id}#/$defs/${file.schema}`, JSON.parse(body))
}
let previous = null
for (const name of readdirSync(join(here, "examples")).filter(name => name.endsWith(".ndjson")).sort()) {
    const body = readFileSync(join(here, "examples", name), "utf8")
    const [header, ...lines] = body.trimEnd().split("\n").map(line => JSON.parse(line))
    check(`${name} header`, `${journalSchema.$id}#/$defs/header`, header)
    lines.forEach((entry, index) => check(`${name} line ${index + 2}`, `${journalSchema.$id}#/$defs/entry`, entry))
    if (header.prevSha256 !== previous) { failures++; console.error(`FAIL chain link ${name}`) }
    previous = createHash("sha256").update(body).digest("hex")
}
// Negative cases: the schemas must reject these.
const bad = [
    ["journal entry with member text", `${journalSchema.$id}#/$defs/entry`, { seq: "9", scope: `profile:00000000-0000-4000-8000-000000000001`, kind: "PROFILE_CHANGED", payload: { fields: ["bio"], bio: "secret", by: "member" }, at: "2026-12-21T10:00:00.000Z" }],
    ["block entry with wrong scope", `${journalSchema.$id}#/$defs/entry`, { seq: "9", scope: "pair:1:2", kind: "BLOCK_STATE", payload: { blocked: true, by: "member" }, at: "2026-12-21T10:00:00.000Z" }],
    ["manifest with unknown file", exportSchema.$id, { ...manifest, files: [...manifest.files, { path: "secrets.json", mediaType: "application/json", bytes: 1, sha256: "0".repeat(64) }] }]
]
for (const [label, schemaRef, value] of bad) {
    if (ajv.getSchema(schemaRef)(value)) { failures++; console.error(`FAIL negative case accepted: ${label}`) }
}
if (failures) { console.error(`${failures} schema check(s) failed`); process.exit(1) }
console.log(`PASS export manifest, ${manifest.files.filter(entry => entry.schema).length} data files, journal segments and ${bad.length} negative cases`)

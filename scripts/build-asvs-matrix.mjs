// Builds docs/security/asvs-matrix.csv and docs/security/asvs-summary.md from
// the pinned OWASP ASVS 5.0.0 catalog and docs/security/asvs-assessment.json
// (PLAN section 6.0). Every Level 1 and Level 2 requirement must be assessed;
// every cited test, file or decision must exist. Pass needs evidence; every
// other status needs a reason.
//
//   node scripts/build-asvs-matrix.mjs                 regenerate the matrix and summary
//   node scripts/build-asvs-matrix.mjs --check         fail if they are stale or evidence is missing (CI)
//   node scripts/build-asvs-matrix.mjs --release <sha> --out <file>
//                                                      write a release copy with the commit and date filled in
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const ASSESSMENT = "docs/security/asvs-assessment.json"
const MATRIX = "docs/security/asvs-matrix.csv"
const SUMMARY = "docs/security/asvs-summary.md"
const STATUSES = ["Pass", "Pending", "Fail", "Not applicable"]

const args = process.argv.slice(2)
const check = args.includes("--check")
const releaseIndex = args.indexOf("--release")
const release = releaseIndex >= 0 ? args[releaseIndex + 1] : null
const outIndex = args.indexOf("--out")
const out = outIndex >= 0 ? args[outIndex + 1] : null

const read = file => readFileSync(path.join(root, file), "utf8")

function parseCsv(text) {
    const rows = []
    let row = []
    let field = ""
    let quoted = false
    for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') {
                field += '"'
                i++
            } else if (c === '"') quoted = false
            else field += c
        } else if (c === '"') quoted = true
        else if (c === ",") {
            row.push(field)
            field = ""
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++
            row.push(field)
            rows.push(row)
            row = []
            field = ""
        } else field += c
    }
    if (field || row.length) {
        row.push(field)
        rows.push(row)
    }
    const [header, ...body] = rows.filter(r => r.length > 1)
    return body.map(r => Object.fromEntries(header.map((name, index) => [name, r[index] ?? ""])))
}

const csvField = value => {
    const text = String(value ?? "")
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

const problems = []
const assessment = JSON.parse(read(ASSESSMENT))
const catalogText = readFileSync(path.join(root, assessment.catalogFile))
const catalogSha = createHash("sha256").update(catalogText).digest("hex")
if (catalogSha !== assessment.catalogSha256) problems.push(`Catalog SHA-256 ${catalogSha} is not the pinned ${assessment.catalogSha256}`)
const catalog = parseCsv(catalogText.toString("utf8")).filter(r => r.L === "1" || r.L === "2")

// Evidence: "file::test title" (the file contains the quoted title),
// "file#anchor" (the file contains the anchor text) or "file".
const evidenceCache = new Map()
function resolveEvidence(reference) {
    const resolved = assessment.evidence[reference] ?? reference
    const [base, anchor] = resolved.includes("#") ? resolved.split("#") : [resolved, null]
    const alias = assessment.evidence[base]
    const full = alias ? (anchor ? `${alias}#${anchor}` : alias) : resolved
    if (evidenceCache.has(full)) return evidenceCache.get(full)
    let ok = true
    const [file, title] = full.split("::")
    const [filePath, fileAnchor] = file.split("#")
    if (!existsSync(path.join(root, filePath))) ok = false
    else if (title && !read(filePath).includes(`"${title}"`)) ok = false
    else if (fileAnchor && !read(filePath).includes(fileAnchor)) ok = false
    const result = { full, ok, automated: Boolean(title) }
    evidenceCache.set(full, result)
    return result
}

const seen = new Set()
const lines = []
const header = ["Requirement ID", "Level", "Chapter", "Section", "Requirement", "Applicability", "Rationale or note", "Component or route",
    "Work package", "Test case or procedure", "Expected outcome", "Actual result", "Evidence", "Status", "Release commit", "Verification date",
    "Independent reviewer", "Remediation owner"]
lines.push(header.join(","))
const counts = Object.fromEntries(STATUSES.map(status => [status, 0]))
const byChapter = new Map()

for (const requirement of catalog) {
    const id = requirement.req_id
    seen.add(id)
    const entry = assessment.requirements[id]
    if (!entry) {
        problems.push(`${id}: not assessed`)
        continue
    }
    if (!STATUSES.includes(entry.status)) problems.push(`${id}: unknown status ${entry.status}`)
    if (entry.status !== "Pass" && !entry.note) problems.push(`${id}: ${entry.status} needs a reason`)
    const evidence = (entry.evidence ?? []).map(resolveEvidence)
    for (const item of evidence) if (!item.ok) problems.push(`${id}: evidence not found: ${item.full}`)
    if (entry.status === "Pass" && evidence.length === 0) problems.push(`${id}: Pass needs evidence`)
    counts[entry.status] = (counts[entry.status] ?? 0) + 1
    const chapter = `${requirement.chapter_id} ${requirement.chapter_name}`
    const tally = byChapter.get(chapter) ?? Object.fromEntries(STATUSES.map(status => [status, 0]))
    tally[entry.status]++
    byChapter.set(chapter, tally)
    const applicable = entry.status !== "Not applicable"
    const expected = { "Pass": "Control in place; cited tests pass in CI", "Pending": "Verified on the staged host or at the release review", "Fail": "Requirement met", "Not applicable": "—" }[entry.status]
    const actual = { "Pass": evidence.some(item => item.automated) ? "Automated tests pass" : "Confirmed by inspection of the cited files", "Pending": "Not yet verified", "Fail": "Not met", "Not applicable": "—" }[entry.status]
    lines.push([
        `v5.0.0-${id.slice(1)}`, requirement.L, chapter, `${requirement.section_id} ${requirement.section_name}`, requirement.req_description,
        applicable ? "Applicable" : "Not applicable", entry.note ?? "", entry.component, entry.wp, entry.verification, expected, actual,
        evidence.map(item => item.full).join(" | "), entry.status, release ?? "", release ? new Date().toISOString().slice(0, 10) : "",
        "", entry.status === "Fail" || entry.status === "Pending" ? "Project owner" : ""
    ].map(csvField).join(","))
}
for (const id of Object.keys(assessment.requirements)) if (!seen.has(id)) problems.push(`${id}: assessed but not a Level 1 or 2 requirement of the catalog`)

const csv = lines.join("\n") + "\n"
const summaryLines = [
    "# ASVS 5.0.0 verification summary",
    "",
    `Generated by \`scripts/build-asvs-matrix.mjs\` from \`${ASSESSMENT}\`. Scope: ${assessment.scope} (${catalog.length} requirements). The full matrix is \`asvs-matrix.csv\`.`,
    "",
    "Pass means the control is in place and the cited automated tests or files show it. It is not an independent verification: Level 2 can only be claimed after the independent review signs off every applicable requirement (PLAN section 6.0).",
    "",
    ...(assessment.deployment ? [`Deployment: ${assessment.deployment}`, ""] : []),
    "| Chapter | Pass | Pending | Fail | Not applicable |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...[...byChapter].map(([chapter, tally]) => `| ${chapter} | ${tally.Pass} | ${tally.Pending} | ${tally.Fail} | ${tally["Not applicable"]} |`),
    `| **Total** | **${counts.Pass}** | **${counts.Pending}** | **${counts.Fail}** | **${counts["Not applicable"]}** |`,
    "",
    "## Open items",
    "",
    "| Requirement | Status | What is needed |",
    "| --- | --- | --- |",
    ...catalog.filter(r => ["Fail", "Pending"].includes(assessment.requirements[r.req_id]?.status))
        .map(r => `| v5.0.0-${r.req_id.slice(1)} | ${assessment.requirements[r.req_id].status} | ${assessment.requirements[r.req_id].note} |`),
    ""
]
const summary = summaryLines.join("\n")

if (problems.length) {
    console.error(problems.map(problem => `- ${problem}`).join("\n"))
    process.exit(1)
}

if (release) {
    if (!out) {
        console.error("--release needs --out <file>")
        process.exit(1)
    }
    writeFileSync(out, csv)
    console.log(`Release matrix for ${release} written to ${out}`)
} else if (check) {
    const stale = [[MATRIX, csv], [SUMMARY, summary]].filter(([file, content]) => !existsSync(path.join(root, file)) || read(file) !== content).map(([file]) => file)
    if (stale.length) {
        console.error(`Out of date: ${stale.join(", ")}. Run node scripts/build-asvs-matrix.mjs`)
        process.exit(1)
    }
    console.log(`ASVS matrix verified: ${catalog.length} requirements, ${counts.Pass} pass, ${counts.Pending} pending, ${counts.Fail} fail, ${counts["Not applicable"]} not applicable`)
} else {
    writeFileSync(path.join(root, MATRIX), csv)
    writeFileSync(path.join(root, SUMMARY), summary)
    console.log(`Wrote ${MATRIX} and ${SUMMARY}: ${counts.Pass} pass, ${counts.Pending} pending, ${counts.Fail} fail, ${counts["Not applicable"]} not applicable`)
}

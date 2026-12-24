// Checks that facts written down in more than one place still agree with
// their source of truth, and that the decision record and the problem log
// keep the fields the principles ask for (PRINCIPLES.md). Each check names
// the problem-log entry it guards, so a failure says which mistake is about
// to repeat.
//
//   node scripts/ci/docs-check.mjs      (CI "verify" job; exits 1 on any failure)
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import YAML from "yaml"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const read = file => readFileSync(path.join(root, file), "utf8")
const failures = []
let checks = 0
function check(guard, condition, message) {
    checks++
    if (!condition) failures.push(`${guard}: ${message}`)
}
const SKIP = new Set(["node_modules", ".next", ".git", "test-results", "playwright-report", "generated", "_canvas"])
function files(dir, pattern) {
    const out = []
    const walk = current => {
        for (const entry of readdirSync(path.join(root, current))) {
            if (SKIP.has(entry)) continue
            const relative = path.join(current, entry)
            if (statSync(path.join(root, relative)).isDirectory()) walk(relative)
            else if (pattern.test(entry)) out.push(relative)
        }
    }
    if (existsSync(path.join(root, dir))) walk(dir)
    return out
}
const count = (text, regex) => (text.match(regex) ?? []).length

// ------------------------------------------------ decision record (P-023, P-027)
const decisions = read("design/DECISIONS.md")
const indexIds = [...decisions.matchAll(/^\| ([DI]-\d{2}) \|/gm)].map(match => match[1])
const sections = [...decisions.matchAll(/^### ([DI]-\d{2}) — (.+)$/gm)].map(match => ({ id: match[1], index: match.index }))
const sectionIds = sections.map(section => section.id)
check("P-023", new Set(sectionIds).size === sectionIds.length, `DECISIONS.md has duplicate sections: ${sectionIds.filter((id, i) => sectionIds.indexOf(id) !== i).join(", ")}`)
for (const id of indexIds) check("P-023", sectionIds.includes(id), `DECISIONS.md index lists ${id} but no section has it`)
for (const id of sectionIds) check("P-023", indexIds.includes(id), `DECISIONS.md section ${id} is missing from its index table`)
sections.forEach((section, i) => {
    const end = sections[i + 1]?.index ?? decisions.indexOf("\n## ", section.index + 1)
    const body = decisions.slice(section.index, end === -1 ? undefined : end)
    for (const field of ["**Why not.**", "**Revisit if.**"]) check("P-027", body.includes(field), `${section.id} has no ${field} field`)
})
const highest = prefix => Math.max(...sectionIds.filter(id => id.startsWith(prefix)).map(id => Number(id.slice(2))))
for (const file of ["design/DECISIONS.md", "docs/progress/STATUS.md", "README.md", "PRINCIPLES.md"]) {
    if (!existsSync(path.join(root, file))) continue
    for (const match of read(file).matchAll(/\b([DI])-01 to \1-(\d{2})\b/g)) {
        check("P-023", Number(match[2]) === highest(match[1]), `${file} says "${match[0]}" but the last ${match[1]} entry is ${match[1]}-${String(highest(match[1])).padStart(2, "0")}`)
    }
}

// --------------------------------------- references to decisions and problems (P-023)
const problemsLog = existsSync(path.join(root, "docs/problems/LOG.md")) ? read("docs/problems/LOG.md") : ""
const problemIds = [...problemsLog.matchAll(/^### (P-\d{3}) — /gm)].map(match => match[1])
const codeFiles = ["lib", "pages", "components", "scripts", "tests", "styles"].flatMap(dir => files(dir, /\.(ts|tsx|mjs|css|sh)$/))
for (const file of [...codeFiles, "proxy.ts", "Dockerfile", ".github/workflows/ci.yml", "PRINCIPLES.md", "docs/progress/STATUS.md", "CHANGELOG.md"]) {
    if (!existsSync(path.join(root, file))) continue
    const text = read(file)
    for (const ref of new Set(text.match(/\b[DI]-\d{2}\b/g))) check("P-023", sectionIds.includes(ref), `${file} refers to ${ref}, which DECISIONS.md does not have`)
    for (const ref of new Set(text.match(/\bP-\d{3}\b/g))) check("P-023", problemIds.includes(ref), `${file} refers to ${ref}, which the problem log does not have`)
}

// ----------------------------------------------------- one branch: main (P-023)
for (const file of files(".github/workflows", /\.ya?ml$/)) {
    const workflow = YAML.parse(read(file))
    const branches = workflow?.on?.push?.branches ?? []
    check("P-023", branches.every(branch => branch === "main"), `${file} runs on pushes to ${branches.join(", ")}; main is the only branch (D-34)`)
}
const HISTORY = /^(design\/DECISIONS\.md|CHANGELOG\.md|docs\/problems\/|docs\/review\/)/
for (const file of [...files(".", /\.md$/)].filter(file => !file.startsWith("node_modules") && !HISTORY.test(file))) {
    // Saying the branch was merged is history; pointing at it as current is drift.
    check("P-023", !/(?<!merged )`implementation` branch|branch `implementation`/.test(read(file)), `${file} still points at the merged \`implementation\` branch`)
}

// --------------------- claims that depend on a fact someone can change
// Some sentences are true only while a setting or a decision stays as it is.
// Phrase lists missed new wordings of the same claim (P-030, P-036), so every
// sentence on such a topic in the files listed must be one a person has
// checked against the fact and recorded here. A new or reworded sentence fails
// until someone checks it; a change to the fact fails until someone checks the
// whole list again.
function reviewedClaims(guard, { topic, fact, reviewedFor, scope, matches, reviewed }) {
    check(guard, fact === reviewedFor, `${topic}: the fact is now "${fact ?? "unknown"}"; check every reviewed sentence against it, then update reviewedFor`)
    for (const [file, sentences] of Object.entries(reviewed)) {
        check(guard, scope.includes(file), `${topic}: ${file} is listed as reviewed but is not scanned`)
        for (const sentence of sentences) check(guard, read(file).includes(sentence), `${topic}: ${file} no longer contains the reviewed sentence "${sentence}"; remove it from the list`)
    }
    for (const file of scope) {
        for (const sentence of read(file).split(/(?<=[.!?])\s+|\n/)) {
            if (!matches(sentence)) continue
            const ok = (reviewed[file] ?? []).some(text => sentence.includes(text))
            check(guard, ok, `${topic}: ${file}: "${sentence.trim().slice(0, 140)}" needs checking against "${fact}" and a place in the reviewed list`)
        }
    }
}

// Who may create an account (P-020, P-030, P-036): registration is open unless
// the operator sets DEMO_INVITES_REQUIRED. Upper-case keys such as
// REGISTRATION and INVITES are identifiers, not prose.
reviewedClaims("P-036", {
    topic: "invitations and new accounts",
    fact: `DEMO_INVITES_REQUIRED defaults to ${read("lib/server/config.ts").match(/DEMO_INVITES_REQUIRED: bool\.default\((true|false)\)/)?.[1]}`,
    reviewedFor: "DEMO_INVITES_REQUIRED defaults to false",
    scope: ["README.md", "TESTING.md", "SECURITY.md", "docs/progress/STATUS.md", ...files("docs/operations", /\.md$/),
        ...files("pages", /\.tsx$/), ...files("components", /\.tsx$/), ...files("lib/client", /\.tsx?$/),
        "lib/server/mail/templates.ts", "lib/server/moderation/provision.ts", "design/api/build_openapi.py"],
    matches: sentence => {
        const prose = sentence.replace(/\b[A-Z][A-Z_]{2,}\b/g, "")
        return /invit/i.test(prose) && /regist|sign[- ]?up|new accounts?|create an account|\bjoin|\bonly\b|\bbased\b|by invitation|\bopen\b/i.test(prose)
    },
    reviewed: {
        "README.md": ["Accounts: open registration, or invitation-only when the operator sets `DEMO_INVITES_REQUIRED`"],
        "docs/operations/deploy.md": ["Administrators pause registration, invitations, uploads, exports, search, live notifications or analytics"],
        "docs/operations/incident.md": ["Pause the affected features in Administration → Controls (registration, invitations,", "pause invitations, registration, uploads and exports"],
        "pages/admin/controls.tsx": ["New accounts, invited or not."],
        "pages/register.tsx": ["You're joining with an invitation."],
        "design/api/build_openapi.py": ["An invitation is required only when the operator sets DEMO_INVITES_REQUIRED"]
    }
})

// Whether Mingrove is hosted (P-039): D-33 says it is not. The runbooks in
// docs/operations describe the reference deployment and must say so at the top.
const d33 = /^### D-33 — (.+)$/m.exec(read("design/DECISIONS.md"))?.[1]
reviewedClaims("P-039", {
    topic: "hosting",
    fact: `D-33: ${d33}${/D-33[^\n]*superseded|superseded by[^\n]*D-33/i.test(read("design/DECISIONS.md")) ? " (superseded)" : ""}`,
    reviewedFor: "D-33: No hosted deployment for now",
    scope: ["README.md", "SECURITY.md", "TESTING.md", "PRINCIPLES.md", "docs/progress/STATUS.md", "docs/security/asvs-summary.md", "docs/security/threat-model.md"],
    matches: sentence => /\bhost(?:ed|ing|'s)\b/i.test(sentence),
    reviewed: {
        "README.md": ["the reference design for a hosted deployment (none is planned; the app runs locally)"],
        "SECURITY.md": ["social-engineering tests against a hosted Mingrove environment", "There is no hosted release (D-33).", "hosted environments take their secrets from the host's secret store"],
        "TESTING.md": ["There is no hosted deployment (docs/progress/STATUS.md)."],
        "PRINCIPLES.md": ["with the hosted parts tagged", "Runbooks for a hosted deployment are kept, marked \"reference only\" (D-33)."],
        "docs/progress/STATUS.md": ["**Scope: no hosted deployment**", "| WP15 Deployment and operations | Reference only (no hosting) |",
            "With no hosted deployment, these no longer apply: hosting and its budget", "**No hosted deployment** (D-33).", "so a hosted arm64 server would need another asset",
            "Sentences about who may create an account (P-036) and about hosting (P-039) have automated checks"],
        "docs/security/asvs-summary.md": ["Deployment: No hosted deployment is planned (owner decision, 22 December 2026): Mingrove runs locally.", "The Pending rows and the three Fail rows concern the hosted reference deployment in deploy/"],
        "docs/security/threat-model.md": ["Scope note (22 December 2026): there is no hosted deployment; Mingrove runs locally (README).", "With no hosted deployment, none of these needs a decision now",
            "so the ingress, hosting and internal-network rows apply only if it is ever deployed", "| CI/CD ↔ registries and hosting |", "Hosting provider, secret store and log service (ASVS 13.3.1, 16.4.2, 16.4.3)"]
    }
})
for (const file of files("docs/operations", /\.md$/)) {
    check("P-039", read(file).split("\n").slice(0, 5).some(line => line.startsWith("> **Reference only.**")), `${file} must open with a "> **Reference only.**" note: there is no hosted deployment (D-33)`)
}

// ------------------------------------------ ids in URLs in the tests (P-042)
// Report ids are UUIDs, so a test that waits for an id with \d+ passes only
// when the id happens to start with a digit. Tests use URL_ID from helpers.ts.
for (const file of files("tests/e2e", /\.spec\.ts$/)) {
    check("P-042", !/waitForURL\(\/[^)]*\\d/.test(read(file)), `${file} waits for a URL with \\d; use URL_ID from tests/e2e/helpers.ts`)
}

// ----------------------------------------- only example addresses (P-038)
// Fixtures, seeds and examples use reserved domains (RFC 2606 and RFC 6761,
// and .local from RFC 6762), so no real person's address is published.
const TEXT = /\.(?:[cm]?[jt]sx?|md|json|ya?ml|py|sh|sql|prisma|css|html|txt|csv|example)$/
const RESERVED_EMAIL = /@(?:[a-z0-9-]+\.)*(?:example|test|invalid|localhost|local)$|@example\.(?:com|net|org)$/i
const textFiles = files(".", TEXT)
for (const file of textFiles) {
    const real = (read(file).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g) ?? []).filter(address => !RESERVED_EMAIL.test(address))
    check("P-038", real.length === 0, `${file} contains ${real.join(", ")}; use an address on a reserved domain such as example.test`)
}

// ---------------------------------------- nothing from the private origin (D-40)
// The public repository leaves out the material from Mingrove's origin, which
// stays in the private development history. These are the first 16 hex digits
// of the SHA-256 of the lower-case words and word groups (up to three) that
// would reveal it, so this check does not publish them. Text is split into
// words on anything that is not a letter or digit.
const ORIGIN_TERMS = new Set(["0c37041ebb99149d", "2ccea672160f83da", "483331f962ab592b", "5cdb778cb86d9a0a", "927a126db3fbd186", "98f74176ad6ce26c", "b48ab14c941506c9", "cf2eb894cc40f5c6", "ed8cede714473c3f"])
const digest = text => createHash("sha256").update(text).digest("hex").slice(0, 16)
for (const file of textFiles) {
    const hits = []
    read(file).split("\n").forEach((line, index) => {
        const words = line.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
        for (let size = 1; size <= 3; size++) {
            for (let i = 0; i + size <= words.length; i++) if (ORIGIN_TERMS.has(digest(words.slice(i, i + size).join(" ")))) hits.push(index + 1)
        }
    })
    check("D-40", hits.length === 0, `${file} has a term from the private origin on line ${[...new Set(hits)].join(", ")} (D-40)`)
}

// ----------------------------- architecture figure against the code (P-023)
const figure = read("design/architecture/source/views.py")
const figureReadme = read("design/architecture/README.md")
const contract = read("lib/api/contract.generated.ts")
const errorCodes = count(contract.slice(contract.indexOf("export const ERROR_STATUS")).split("} as const")[0], /^\s+"[A-Z_]+": \d{3},?$/gm)
const v1Tables = count(read("design/schema/v1.prisma"), /^model /gm)
const allTables = count(read("prisma/schema.prisma"), /^model /gm)
const worker = read("scripts/worker.ts")
const everyMs = name => Number((new RegExp(`name: "${name}", everyMs: ([\\d_]+)`).exec(worker)?.[1] ?? "NaN").replace(/_/g, ""))
const idleMs = Number(/setTimeout\(resolve, (\d+)\)/.exec(worker)?.[1])
const statsSeconds = Number(/STATS_REFRESH_SECONDS: z\.coerce\.number\(\)\.int\(\)\.min\(0\)\.default\((\d+)\)/.exec(read("lib/server/config.ts"))?.[1])
const archiveTimeout = Number(/^archive_timeout = (\d+)/m.exec(read("deploy/postgres/postgresql.conf"))?.[1])
const facts = [
    [`${errorCodes} error codes`, figure, "views.py"], [`${errorCodes} error codes`, figureReadme, "architecture README"],
    [`${v1Tables} tables, ${allTables} with V2`, figure, "views.py"],
    [`claims due jobs every ${idleMs / 1000} s`, figure, "views.py"],
    [`journal shipping · ${everyMs("journal") / 1000} s`, figure, "views.py"],
    [`Every ${everyMs("journal") / 1000} s the worker ships`, figure, "views.py"],
    [`due lifecycle work · ${everyMs("lifecycle") / 1000} s`, figure, "views.py"],
    [`retention sweep · ${everyMs("retention") === 3_600_000 ? "hourly" : `${everyMs("retention") / 1000} s`}`, figure, "views.py"],
    [`statistics refresh · ${statsSeconds} s`, figure, "views.py"],
    [`WAL archived every ${archiveTimeout} s`, figure, "views.py"]
]
for (const [fact, text, where] of facts) check("P-023", text.includes(fact), `${where} should say "${fact}" (the code says so)`)

// --------------------------------- retired colours (P-021, P-028, I-15)
// The revision-1 palette, replaced by the Tidewater tokens on 22 December 2026.
const RETIRED = ["#101A17", "#10231B", "#192822", "#1C4A3D", "#21332C", "#245B4C", "#4B6257", "#51675D", "#74877D", "#748F82", "#90D6BB", "#AABFB4", "#CBD9D1", "#DCEBE3", "#E8F2ED", "#EEF2EC", "#F6F7F2"]
for (const file of [...files("styles", /\.css$/), ...files("components", /\.tsx?$/), ...files("pages", /\.tsx?$/), ...files("public", /\.(svg|webmanifest|json)$/), ...files("design/architecture/source", /\.py$/)]) {
    const text = read(file).toUpperCase()
    for (const colour of RETIRED) check("P-028", !text.includes(colour), `${file} still uses the retired colour ${colour}`)
}
// The architecture figure takes every colour from the interface's tokens (D-42).
const figureColours = [...new Set(figure.match(/#[0-9A-Fa-f]{6}\b/g) ?? [])]
check("D-42", figureColours.length === 0, `views.py picks raw colours (${figureColours.join(", ")}); take them from the interface's tokens (design/architecture/source/tokens.py)`)

// ------------------------------------------- links between documents (P-035)
// Every relative link must resolve.
for (const file of files(".", /\.md$/)) {
    for (const match of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1]
        if (/^(https?:|mailto:|#)/.test(target)) continue
        const relative = decodeURIComponent(target.split("#")[0])
        if (relative) check("P-035", existsSync(path.join(root, path.dirname(file), relative)), `${file} links to ${target}, which does not exist`)
    }
}

// --------------------------------------------------- problem log (P-027)
const REQUIRED = ["Found", "Area", "Caught at", "Symptom", "Root cause", "Fix", "Guard", "Status"]
const STAGES = ["Design review", "Local tests", "CI", "Review before merge", "After merge"]
const indexRows = new Map([...problemsLog.matchAll(/^\| (P-\d{3}) \| (.+?) \| (.+?) \| (Open|Closed) \|$/gm)].map(match => [match[1], { caught: match[3], status: match[4] }]))
const entries = [...problemsLog.matchAll(/^### (P-\d{3}) — .+$/gm)]
check("P-027", entries.length > 0, "docs/problems/LOG.md has no entries")
entries.forEach((entry, i) => {
    const id = entry[1]
    check("P-027", id === `P-${String(i + 1).padStart(3, "0")}`, `problem log entries must be numbered in order; found ${id} at position ${i + 1}`)
    const body = problemsLog.slice(entry.index, entries[i + 1]?.index ?? undefined)
    const field = name => new RegExp(`^- \\*\\*${name}:\\*\\* (.+)$`, "m").exec(body)?.[1]?.trim()
    for (const name of REQUIRED) check("P-027", Boolean(field(name)), `${id} has no "${name}" field`)
    const status = field("Status") ?? ""
    check("P-027", /^(Open|Closed)\b/.test(status), `${id} status must start with Open or Closed`)
    if (status.startsWith("Closed")) check("P-027", !/^None\b/i.test(field("Guard") ?? ""), `${id} is closed without a guard`)
    check("P-027", /^(Automated|Process|None)\b/.test(field("Guard") ?? ""), `${id} guard must start with Automated, Process or None`)
    check("P-027", STAGES.includes(field("Caught at")), `${id} "Caught at" must be one of: ${STAGES.join(", ")}`)
    const row = indexRows.get(id)
    check("P-027", Boolean(row), `${id} is missing from the problem log index`)
    if (row) {
        check("P-027", status.startsWith(row.status), `${id} is ${status.split(" ")[0]} but the index says ${row.status}`)
        check("P-027", row.caught === field("Caught at"), `${id} was caught at "${field("Caught at")}" but the index says "${row.caught}"`)
    }
    for (const [ref] of body.matchAll(/\bP-\d{3}\b/g)) check("P-027", problemIds.includes(ref), `${id} refers to ${ref}, which does not exist`)
})
check("P-027", indexRows.size === entries.length, `the problem log index has ${indexRows.size} rows for ${entries.length} entries`)

// ------------------------------------------------------ changelog (P-027)
const changelog = existsSync(path.join(root, "CHANGELOG.md")) ? read("CHANGELOG.md") : ""
check("P-027", changelog.includes("## [Unreleased]"), "CHANGELOG.md needs an [Unreleased] section at the top")
const dates = [...changelog.matchAll(/^## \[[^\]]+\] - (\d{4}-\d{2}-\d{2})/gm)].map(match => match[1])
check("P-027", dates.length > 0, "CHANGELOG.md has no dated releases")
check("P-027", dates.every((date, i) => i === 0 || dates[i - 1] >= date), "CHANGELOG.md releases must run newest first")
const released = /^## \[(\d+\.\d+\.\d+)\] - /m.exec(changelog)?.[1]
const packageVersion = JSON.parse(read("package.json")).version
check("P-023", released === packageVersion, `package.json says ${packageVersion} but the latest release in CHANGELOG.md is ${released}`)

if (failures.length) {
    console.error(`docs-check: ${failures.length} of ${checks} checks failed`)
    for (const failure of failures) console.error(`  - ${failure}`)
    process.exit(1)
}
console.log(`docs-check: ${checks} checks passed`)

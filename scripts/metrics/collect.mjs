// Objective measures of Mingrove, their budgets and their history
// (PRINCIPLES.md, "Measure performance objectively"; D-35).
//
//   node scripts/metrics/collect.mjs                 print the measures
//   node scripts/metrics/collect.mjs --check         also fail when a budget in docs/metrics/budgets.json
//                                                    is broken (CI, after `npm run build`)
//   node scripts/metrics/collect.mjs --record --label "<milestone>"
//                                                    append the measures of HEAD to docs/metrics/history.jsonl
//                                                    and regenerate docs/metrics/scorecard.md
//   node scripts/metrics/collect.mjs --backfill <commit> --label "<milestone>"
//                                                    measure an earlier commit in a temporary worktree and
//                                                    append it, marked "measured later" (run oldest first)
//   node scripts/metrics/collect.mjs --root <checkout> --json
//                                                    measure another checkout and print JSON
//
// Everything is counted from files in the repository, so any commit can be
// measured again and two people get the same numbers. Bundle sizes need a
// production build (.next) of the same commit; they are skipped without one.
import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const args = process.argv.slice(2)
const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const root = path.resolve(option("--root") ?? here)
const has = file => existsSync(path.join(root, file))
const read = file => readFileSync(path.join(root, file), "utf8")

const SKIP = new Set(["node_modules", ".next", ".git", "test-results", "playwright-report", "generated", "_canvas", "archive", "legacy"])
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
    if (has(dir)) walk(dir)
    return out
}
const count = (text, regex) => (text.match(regex) ?? []).length
const lines = list => list.reduce((sum, file) => sum + read(file).split("\n").filter(line => line.trim()).length, 0)

// RFC 4180 CSV: quoted fields may hold commas, quotes and line breaks.
function parseCsv(text) {
    const rows = []
    let row = [], field = "", quoted = false
    for (let i = 0; i < text.length; i++) {
        const c = text[i]
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
            else if (c === '"') quoted = false
            else field += c
        } else if (c === '"') quoted = true
        else if (c === ",") { row.push(field); field = "" }
        else if (c === "\n") { row.push(field); rows.push(row); row = []; field = "" }
        else if (c !== "\r") field += c
    }
    if (field || row.length) { row.push(field); rows.push(row) }
    const [header, ...body] = rows
    return body.filter(r => r.length > 1).map(r => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ""])))
}

function measure() {
    const m = {}
    // Tests: cases with a title, per suite.
    const cases = dir => files(dir, /\.(test|spec)\.(ts|mjs|js)$/).reduce((sum, file) => sum + count(read(file), /^\s*(?:it|test)(?:\.(?:only|skip|fails))?\(\s*["'`]/gm), 0)
    m["tests.unit"] = cases("tests/unit")
    m["tests.integration"] = cases("tests/integration")
    m["tests.e2e"] = cases("tests/e2e")
    m["tests.total"] = m["tests.unit"] + m["tests.integration"] + m["tests.e2e"]

    // Interface and data model.
    if (has("lib/api/contract.generated.ts")) {
        const contract = read("lib/api/contract.generated.ts")
        m["api.operations"] = count(contract, /"id":"/g)
        m["api.operationsV2"] = count(contract, /"release":"V2"/g)
        m["api.errorCodes"] = count(contract.slice(contract.indexOf("export const ERROR_STATUS")).split("} as const")[0], /^\s+"[A-Z_]+": \d{3},?$/gm)
    }
    if (has("prisma/schema.prisma")) m["data.tables"] = count(read("prisma/schema.prisma"), /^model /gm)

    // Security verification (OWASP ASVS 5.0 Level 1 and 2).
    if (has("docs/security/asvs-matrix.csv")) {
        const rows = parseCsv(read("docs/security/asvs-matrix.csv"))
        for (const [key, status] of [["pass", "Pass"], ["pending", "Pending"], ["fail", "Fail"], ["notApplicable", "Not applicable"]]) {
            m[`asvs.${key}`] = rows.filter(row => row.Status === status).length
        }
    }

    // Decisions and problems (the learning record).
    if (has("design/DECISIONS.md")) {
        const decisions = read("design/DECISIONS.md")
        m["decisions.total"] = count(decisions, /^### [DI]-\d{2} — /gm)
        m["decisions.withAlternatives"] = count(decisions, /^\*\*Why not\.\*\*/gm)
    }
    if (has("docs/problems/LOG.md")) {
        const log = read("docs/problems/LOG.md")
        const entries = log.split(/^### (?=P-\d{3} — )/m).slice(1)
        const field = (entry, name) => new RegExp(`^- \\*\\*${name}:\\*\\* (.+)$`, "m").exec(entry)?.[1]?.trim() ?? ""
        m["problems.total"] = entries.length
        m["problems.open"] = entries.filter(entry => field(entry, "Status").startsWith("Open")).length
        m["problems.closedWithoutGuard"] = entries.filter(entry => field(entry, "Status").startsWith("Closed") && /^None\b/i.test(field(entry, "Guard"))).length
        m["problems.automatedGuards"] = entries.filter(entry => field(entry, "Guard").startsWith("Automated")).length
        m["problems.processGuards"] = entries.filter(entry => field(entry, "Guard").startsWith("Process")).length
        m["problems.repeats"] = entries.filter(entry => /^Repeat of P-\d{3}/.test(field(entry, "Repeat"))).length
        for (const [key, stage] of [["design", "Design review"], ["local", "Local tests"], ["ci", "CI"], ["review", "Review before merge"], ["afterMerge", "After merge"]]) {
            m[`problems.caught.${key}`] = entries.filter(entry => field(entry, "Caught at").startsWith(stage)).length
        }
    }

    // Size: non-blank lines, generated files excluded.
    // .js and css/ count too, so the original JavaScript app is measured as well.
    const source = /\.(ts|tsx|js|jsx)$/
    const app = [...files("pages", source), ...files("components", source), ...files("lib", source).filter(file => !file.includes(".generated.")), ...files("styles", /\.css$/), ...files("css", /\.css$/), ...(has("proxy.ts") ? ["proxy.ts"] : [])]
    m["code.appLines"] = lines(app)
    m["code.testLines"] = lines(files("tests", /\.(ts|mjs|js)$/))
    m["code.scriptLines"] = lines([...files("scripts", /\.(ts|mjs|sh)$/), ...files("prisma/seed", /\.ts$/)])
    m["docs.lines"] = lines(files(".", /\.md$/))
    if (has("package.json")) {
        const pkg = JSON.parse(read("package.json"))
        m["dependencies.runtime"] = Object.keys(pkg.dependencies ?? {}).length
        m["dependencies.dev"] = Object.keys(pkg.devDependencies ?? {}).length
    }

    // JavaScript a browser downloads on first load of a page, gzip-compressed.
    if (has(".next/build-manifest.json")) {
        const manifest = JSON.parse(read(".next/build-manifest.json"))
        for (const [route, key] of [["/", "home"], ["/login", "login"], ["/post/[id]", "post"], ["/admin/reports", "staffReports"]]) {
            const chunks = new Set([...(manifest.pages?.["/_app"] ?? []), ...(manifest.pages?.[route] ?? []), ...(manifest.polyfillFiles ?? []), ...(manifest.rootMainFiles ?? [])])
            if (!manifest.pages?.[route]) continue
            const bytes = [...chunks].reduce((sum, chunk) => sum + gzipSync(readFileSync(path.join(root, ".next", chunk))).length, 0)
            m[`bundle.${key}.gzipKiB`] = Math.round(bytes / 102.4) / 10
        }
    }

    // Load-test evidence: p95 per operation against its target (docs/performance).
    const results = files("docs/performance/results", /\.json$/).sort()
    const latest = suffix => results.filter(file => file.endsWith(suffix)).pop()
    const standard = latest("-load-standard.json")
    if (standard) {
        for (const [operation, value] of Object.entries(JSON.parse(read(standard)).operations ?? {})) {
            m[`performance.${operation}.p95Ms`] = Math.round(value.p95 * 10) / 10
            m[`performance.${operation}.targetMs`] = value.targetP95
        }
    }
    const notify = latest("-notify-latency.json")
    if (notify) {
        const value = JSON.parse(read(notify))
        m["performance.notify.p95Ms"] = Math.round(value.p95 * 10) / 10
        m["performance.notify.targetMs"] = value.targetP95
    }
    return m
}

function checkBudgets(m) {
    const budgets = JSON.parse(read("docs/metrics/budgets.json")).budgets
    const broken = []
    for (const budget of budgets) {
        const value = m[budget.metric]
        if (value === undefined) { if (!budget.optional) broken.push(`${budget.metric}: not measured`); continue }
        if (budget.max !== undefined && value > budget.max) broken.push(`${budget.metric} = ${value}, above the budget of ${budget.max} (${budget.why})`)
        if (budget.min !== undefined && value < budget.min) broken.push(`${budget.metric} = ${value}, below the budget of ${budget.min} (${budget.why})`)
    }
    // Every measured p95 must meet the target recorded with it.
    for (const [key, value] of Object.entries(m)) {
        const target = key.endsWith(".p95Ms") ? m[key.replace(".p95Ms", ".targetMs")] : undefined
        if (target !== undefined && value > target) broken.push(`${key} = ${value} ms, above its ${target} ms target`)
    }
    return { broken, checked: budgets.length }
}

const LABELS = {
    "tests.total": "Test cases (unit + integration + end-to-end)",
    "tests.unit": "Unit test cases", "tests.integration": "Integration test cases", "tests.e2e": "End-to-end test cases",
    "api.operations": "API operations (V2 of them)", "api.errorCodes": "Error codes", "data.tables": "Database tables",
    "asvs.pass": "ASVS L1–L2 requirements: pass", "asvs.pending": "ASVS: pending", "asvs.fail": "ASVS: fail", "asvs.notApplicable": "ASVS: not applicable",
    "decisions.total": "Decisions recorded", "decisions.withAlternatives": "Decisions with their rejected alternatives",
    "problems.total": "Problems logged", "problems.open": "Problems open", "problems.closedWithoutGuard": "Problems closed without a guard",
    "problems.automatedGuards": "Problems guarded by an automated check", "problems.processGuards": "Problems guarded by a process step", "problems.repeats": "Repeats of an earlier problem",
    "problems.caught.design": "Caught in design review", "problems.caught.local": "Caught by local tests", "problems.caught.ci": "Caught by CI",
    "problems.caught.review": "Caught in review before merge", "problems.caught.afterMerge": "Caught after merge (escaped to main)",
    "code.appLines": "Application code (non-blank lines)", "code.testLines": "Test code (non-blank lines)", "code.scriptLines": "Scripts and seeds (non-blank lines)", "docs.lines": "Documentation (non-blank lines)",
    "dependencies.runtime": "Runtime dependencies", "dependencies.dev": "Development dependencies",
    "bundle.home.gzipKiB": "First-load JS, home (KiB gzip)", "bundle.login.gzipKiB": "First-load JS, sign-in (KiB gzip)",
    "bundle.post.gzipKiB": "First-load JS, post page (KiB gzip)", "bundle.staffReports.gzipKiB": "First-load JS, staff reports (KiB gzip)"
}
const label = key => LABELS[key] ?? (key.startsWith("performance.") ? `p95 ${key.split(".")[1].replace(/_/g, " ")} (ms)` : key)

function table(m, previous, budgets) {
    const budgetOf = key => {
        const budget = budgets.find(item => item.metric === key)
        return budget ? (budget.max !== undefined ? `≤ ${budget.max}` : `≥ ${budget.min}`) : key.endsWith(".p95Ms") ? `≤ ${m[key.replace(".p95Ms", ".targetMs")]}` : ""
    }
    const rows = Object.keys(m).filter(key => !key.endsWith(".targetMs") && key !== "api.operationsV2").map(key => {
        const value = key === "api.operations" ? `${m[key]} (${m["api.operationsV2"]})` : m[key]
        const before = previous?.[key] === undefined ? "—" : previous[key]
        return `| ${label(key)} | ${value} | ${before} | ${budgetOf(key)} |`
    })
    return ["| Measure | Value | Previous record | Budget today |", "| --- | ---: | ---: | --- |", ...rows].join("\n")
}

const git = (...gitArgs) => execFileSync("git", gitArgs, { cwd: here, encoding: "utf8" }).trim()
const metrics = measure()

if (args.includes("--json")) {
    console.log(JSON.stringify(metrics))
    process.exit(0)
}

const budgets = existsSync(path.join(here, "docs/metrics/budgets.json")) ? JSON.parse(readFileSync(path.join(here, "docs/metrics/budgets.json"), "utf8")).budgets : []
const historyFile = path.join(here, "docs/metrics/history.jsonl")
const history = existsSync(historyFile) ? readFileSync(historyFile, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) : []

if (args.includes("--backfill")) {
    const commit = git("rev-parse", "--short=7", option("--backfill"))
    const dir = mkdtempSync(path.join(os.tmpdir(), "mingrove-measure-"))
    git("worktree", "add", "--detach", dir, commit)
    try {
        const measured = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--root", dir, "--json"], { encoding: "utf8" }))
        const record = { date: git("show", "-s", "--format=%cs", commit), commit, label: option("--label") ?? "", backfilled: true, metrics: measured }
        appendFileSync(historyFile, `${JSON.stringify(record)}\n`)
        writeScorecard([...history, record])
        console.log(`recorded ${commit} (${record.date}), measured later`)
    } finally {
        git("worktree", "remove", "--force", dir)
    }
    process.exit(0)
}
const output = table(metrics, history.at(-1)?.metrics, budgets)
console.log(output)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Mingrove measures\n\n${output}\n`)

if (args.includes("--check")) {
    const { broken, checked } = checkBudgets(metrics)
    if (broken.length) {
        console.error(`\nmetrics: ${broken.length} budget(s) broken`)
        for (const line of broken) console.error(`  - ${line}`)
        console.error("Fix the cause, or change the budget in docs/metrics/budgets.json with the reason (PRINCIPLES.md).")
        process.exit(1)
    }
    console.log(`\nmetrics: ${checked} budgets and every performance target hold`)
}

if (args.includes("--record")) {
    if (git("status", "--porcelain", "--untracked-files=no")) {
        console.error("Commit first: a record measures one commit, and the working tree has changes.")
        process.exit(2)
    }
    const record = { date: git("show", "-s", "--format=%cs", "HEAD"), commit: git("rev-parse", "--short=7", "HEAD"), label: option("--label") ?? "", metrics }
    appendFileSync(historyFile, `${JSON.stringify(record)}\n`)
    writeScorecard([...history, record])
    console.log(`\nrecorded ${record.commit} (${record.date}) in docs/metrics/history.jsonl and docs/metrics/scorecard.md`)
}

function writeScorecard(records) {
    const last = records.at(-1)
    const before = records.at(-2)
    const trendKeys = ["tests.total", "asvs.pass", "asvs.fail", "decisions.withAlternatives", "problems.total", "problems.open", "problems.caught.afterMerge", "code.appLines", "dependencies.runtime", "bundle.home.gzipKiB"]
    const trend = [
        `| Date | Commit | Milestone | ${trendKeys.map(label).join(" | ")} |`,
        `| --- | --- | --- | ${trendKeys.map(() => "---:").join(" | ")} |`,
        ...records.map(record => `| ${record.date} | ${record.commit} | ${record.label}${record.backfilled ? " (measured later)" : ""} | ${trendKeys.map(key => record.metrics[key] ?? "—").join(" | ")} |`)
    ].join("\n")
    writeFileSync(path.join(here, "docs/metrics/scorecard.md"), `# Mingrove scorecard

Generated by \`node scripts/metrics/collect.mjs --record\`; do not edit by hand. This is a snapshot of commit \`${last.commit}\` (${last.date}, "${last.label}"). CI prints the current values in each run's summary and fails when a budget in [budgets.json](budgets.json) breaks. Every value is counted from the repository, so anyone can measure any commit again ([PRINCIPLES.md](../../PRINCIPLES.md), "Measure performance objectively").

## Latest record

${table(last.metrics, before?.metrics, budgets)}

Performance rows come from the committed load-test results in [docs/performance](../performance/README.md), measured on ${files("docs/performance/results", /-load-standard\.json$/).sort().pop()?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "—"}, not from this commit's code.

## History

Records marked "measured later" were computed on 23 December 2026 from the commits as they were, with this script; they have no bundle sizes because those commits were not built again. The commits recorded before the public repository began on 23 December 2026 are in the private development history (D-40), so only the owner can measure them again.

${trend}
`)
}

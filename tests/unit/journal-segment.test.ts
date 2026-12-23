import { readFileSync } from "node:fs"
import Ajv2020 from "ajv/dist/2020.js"
import addFormats from "ajv-formats"
import { describe, expect, it } from "vitest"
import { parseSegment, SEGMENT_FORMAT, segmentBody } from "@/lib/server/privacy/journal"
import { journalScope } from "@/lib/server/privacyJournal"

// Every payload shape the services write (D-10, D-11), validated against the
// published segment schema so the shipped NDJSON stays consumable.

const schema = JSON.parse(readFileSync(new URL("../../design/api/journal-segment.schema.json", import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: false })
addFormats(ajv)
ajv.addSchema(schema)
const header = ajv.compile({ $ref: `${schema.$id}#/$defs/header` })
const entry = ajv.compile({ $ref: `${schema.$id}#/$defs/entry` })

const member = "55555555-5555-4555-8555-555555555555"
const other = "66666666-6666-4666-8666-666666666666"
const action = "77777777-7777-4777-8777-777777777777"

const samples: Array<{ scopeKey: string; kind: string; payload: unknown }> = [
    { scopeKey: journalScope.account(member), kind: "ACCOUNT_STATE", payload: { lifecycle: "ACTIVE", moderation: "CLEAR", role: "MEMBER", by: "member" } },
    { scopeKey: journalScope.account(member), kind: "ACCOUNT_STATE", payload: { lifecycle: "DELETION_PENDING", moderation: "CLEAR", role: "MEMBER", graceEndsAt: "2027-01-05T10:00:00.000Z", by: "member" } },
    { scopeKey: journalScope.account(member), kind: "ACCOUNT_STATE", payload: { lifecycle: "ACTIVE", moderation: "SUSPENDED", role: "MEMBER", by: "staff", actionId: action } },
    { scopeKey: journalScope.account(member), kind: "ACCOUNT_STATE", payload: { purged: true, by: "system" } },
    { scopeKey: journalScope.credentials(member), kind: "CREDENTIALS_CHANGED", payload: { reason: "FACTOR_RECOVERED", by: "member" } },
    { scopeKey: journalScope.profile(member), kind: "PROFILE_CHANGED", payload: { fields: ["username", "avatar"], by: "member" } },
    { scopeKey: journalScope.block(member, other), kind: "BLOCK_STATE", payload: { blocked: true, by: "member" } },
    { scopeKey: journalScope.post(other), kind: "CONTENT_STATE", payload: { state: "EDITED", version: 2, by: "member" } },
    { scopeKey: journalScope.comment(other), kind: "CONTENT_STATE", payload: { state: "HIDDEN", by: "staff", actionId: action } }
]

describe("privacy journal segments", () => {
    const rows = samples.map((sample, index) => ({ ...sample, seq: BigInt(index + 1), createdAt: new Date(Date.UTC(2026, 11, 22, 10, index)) }))

    it("writes deterministic NDJSON whose lines match the schema", () => {
        const body = segmentBody([...rows].reverse(), null)
        expect(body).toBe(segmentBody(rows, null))
        const [first, ...lines] = body.trimEnd().split("\n")
        expect(header(JSON.parse(first)), JSON.stringify(header.errors)).toBe(true)
        for (const line of lines) expect(entry(JSON.parse(line)), `${line} ${JSON.stringify(entry.errors)}`).toBe(true)
        expect(JSON.parse(first)).toMatchObject({ format: SEGMENT_FORMAT, minSeq: "1", maxSeq: String(rows.length), entryCount: rows.length, prevSha256: null })
    })

    it("parses its own output and chains on the previous digest", () => {
        const first = parseSegment("a", segmentBody(rows.slice(0, 4), null))
        const second = parseSegment("b", segmentBody(rows.slice(4), first.sha256))
        expect(second.header.prevSha256).toBe(first.sha256.toString("hex"))
        expect(second.entries.map(item => item.seq)).toEqual(rows.slice(4).map(row => row.seq))
    })

    it("rejects a segment whose entry count was altered", () => {
        const body = segmentBody(rows, null)
        const truncated = body.split("\n").slice(0, -2).join("\n") + "\n"
        expect(() => parseSegment("c", truncated)).toThrow(/count/)
        expect(() => parseSegment("d", body.replace(SEGMENT_FORMAT, "other/9"))).toThrow(/format/)
    })

    it("refuses member text in payloads", () => {
        expect(entry({ seq: "1", scope: journalScope.profile(member), kind: "PROFILE_CHANGED", payload: { fields: ["bio"], by: "member", bio: "secret text" }, at: "2026-12-22T10:00:00.000Z" })).toBe(false)
    })
})

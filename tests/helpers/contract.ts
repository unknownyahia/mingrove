import { readFileSync } from "node:fs"
import Ajv2020 from "ajv/dist/2020"
import addFormats from "ajv-formats"
import { parse } from "yaml"
import { OPERATIONS } from "../../lib/api/contract.generated"

// Validates every JSON response the tests receive against the OpenAPI
// response schema for its operation and status (or the error envelope), so
// the whole integration suite doubles as a contract-conformance check.

const document = parse(readFileSync(new URL("../../design/api/openapi.yaml", import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: true })
addFormats(ajv)
ajv.addSchema(document, "openapi")

interface Entry {
    id: string
    method: string
    regex: RegExp
    template: string
}

const entries: Entry[] = Object.values(OPERATIONS).map(op => ({
    id: op.id,
    method: op.method,
    template: op.path,
    regex: new RegExp(`^${op.path.replace(/\{\w+\}/g, "[^/]+")}$`)
}))

function pointer(...parts: string[]) {
    return parts.map(part => part.replace(/~/g, "~0").replace(/\//g, "~1")).join("/")
}

const validators = new Map<string, ReturnType<typeof ajv.compile> | null>()

function validatorFor(entry: Entry, status: number, contentType: string) {
    const key = `${entry.id}:${status}:${contentType}`
    if (validators.has(key)) return validators.get(key)!
    const operation = document.paths[entry.template]?.[entry.method.toLowerCase()]
    let response = operation?.responses?.[String(status)] ?? operation?.responses?.default
    if (response?.$ref) response = document.components.responses[response.$ref.split("/").pop()]
    const schemaPath = response?.content?.[contentType]?.schema
    let validator: ReturnType<typeof ajv.compile> | null = null
    if (schemaPath) {
        // Resolve through the registered document so nested $refs work.
        const responseRef = operation.responses[String(status)]?.$ref
            ? `openapi#/${pointer("components", "responses", operation.responses[String(status)].$ref.split("/").pop(), "content", contentType, "schema")}`
            : `openapi#/${pointer("paths", entry.template, entry.method.toLowerCase(), "responses", String(status), "content", contentType, "schema")}`
        validator = ajv.compile({ $ref: responseRef })
    }
    validators.set(key, validator)
    return validator
}

const errorValidator = ajv.compile({ $ref: "openapi#/components/schemas/ErrorEnvelope" })

export interface ContractProblem {
    operation: string
    status: number
    problem: string
}

export const contractProblems: ContractProblem[] = []

export function checkResponse(method: string, path: string, status: number, contentType: string | null, body: unknown) {
    const pathname = new URL(path, "http://internal").pathname
    const entry = entries.find(candidate => candidate.method === method && candidate.regex.test(pathname))
    if (!entry) return
    const op = OPERATIONS[entry.id as keyof typeof OPERATIONS]
    if (!contentType?.includes("application/json")) return
    if (status >= 400) {
        if (!errorValidator(body)) {
            contractProblems.push({ operation: entry.id, status, problem: ajv.errorsText(errorValidator.errors) })
            return
        }
        const code = (body as { error: { code: string } }).error.code
        if (code !== "METHOD_NOT_ALLOWED" && !(op.errorCodes as readonly string[]).includes(code)) {
            contractProblems.push({ operation: entry.id, status, problem: `error code ${code} is not listed for the operation` })
        }
        return
    }
    if (!(op.successStatuses as readonly number[]).includes(status) && status !== 304) {
        contractProblems.push({ operation: entry.id, status, problem: "status not in the contract" })
        return
    }
    const validator = validatorFor(entry, status, "application/json")
    if (validator && !validator(body)) {
        contractProblems.push({ operation: entry.id, status, problem: ajv.errorsText(validator.errors, { separator: "; " }) })
    }
}

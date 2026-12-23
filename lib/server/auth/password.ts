import { readFileSync } from "node:fs"
import { gunzipSync } from "node:zlib"
import { hash, parseOptions, verify } from "@node-rs/argon2"
import { getConfig } from "../config"
import { AppError } from "../errors"
import { log } from "../observability/logger"
import { codePointLength } from "../text"

// Password hashing and screening (MINGROVE section 4, "Credentials"; D-08).

// @node-rs/argon2 exports Algorithm as an ambient const enum, which isolatedModules
// cannot inline. The documented value 2 is Argon2id.
export const ARGON2ID = 2

function options() {
    const config = getConfig()
    return { algorithm: ARGON2ID, memoryCost: config.ARGON2_MEMORY_KIB, timeCost: config.ARGON2_TIME_COST, parallelism: 1 }
}

// At most four concurrent Argon2id computations per process; excess requests
// wait up to two seconds, then fail with SERVICE_UNAVAILABLE.
const MAX_CONCURRENT = 4
const MAX_WAIT_MS = 2000
let running = 0
const queue: Array<{ grant: () => void; timer: NodeJS.Timeout }> = []

async function withHashSlot<T>(work: () => Promise<T>): Promise<T> {
    if (running >= MAX_CONCURRENT) {
        await new Promise<void>((resolve, reject) => {
            const entry = {
                grant: () => {
                    clearTimeout(entry.timer)
                    resolve()
                },
                timer: setTimeout(() => {
                    const index = queue.indexOf(entry)
                    if (index >= 0) queue.splice(index, 1)
                    reject(new AppError("SERVICE_UNAVAILABLE", { retryAfterSeconds: 2 }))
                }, MAX_WAIT_MS)
            }
            queue.push(entry)
        })
    } else {
        running++
    }
    try {
        return await work()
    } finally {
        const next = queue.shift()
        if (next) next.grant()
        else running--
    }
}

export async function hashPassword(password: string): Promise<string> {
    return withHashSlot(() => hash(password, options()))
}

let dummyHash: Promise<string> | null = null

function dummy(): Promise<string> {
    dummyHash ??= hash("mingrove-dummy-password-for-timing", options())
    return dummyHash
}

// Verifies against the stored hash, or a dummy hash when the account is absent
// or has no usable password, so both paths cost about the same.
export async function verifyPassword(stored: string | null | undefined, password: string): Promise<boolean> {
    const usable = typeof stored === "string" && stored.startsWith("$argon2id$")
    const target = usable ? stored : await dummy()
    const ok = await withHashSlot(() => verify(target, password).catch(() => false))
    return usable && ok
}

export function needsRehash(stored: string): boolean {
    try {
        const current = options()
        const parsed = parseOptions(stored)
        return parsed.algorithm !== ARGON2ID || parsed.memoryCost < current.memoryCost || parsed.timeCost < current.timeCost
            || parsed.parallelism !== current.parallelism
    } catch {
        return true
    }
}

// A hash that never verifies: used after a privacy restore resets credentials.
export const UNUSABLE_PASSWORD_HASH = "$argon2id$v=19$m=19456,t=2,p=1$dW51c2FibGU$dW51c2FibGUtdW51c2FibGUtdW51c2FibGUtdW51c2FibGU"

let breached: Set<string> | null = null

function breachedList(): Set<string> {
    if (breached) return breached
    const file = getConfig().PASSWORD_SCREEN_FILE
    try {
        const text = gunzipSync(readFileSync(file)).toString("utf8")
        breached = new Set(text.split("\n").map(line => line.replace(/\r$/, "")).filter(Boolean).map(line => line.toLowerCase()))
    } catch (error) {
        // Fail closed: without the list, new passwords cannot be screened.
        log.error("breached-password list unavailable", { file, error })
        throw new AppError("SERVICE_UNAVAILABLE", { cause: error })
    }
    return breached
}

export function resetPasswordScreenForTests() {
    breached = null
}

export interface PersonalInfo {
    username?: string | null
    displayName?: string | null
    email?: string | null
}

// Returns a field message when the new password is not acceptable, else null.
export function screenPassword(password: string, info: PersonalInfo): string | null {
    const length = codePointLength(password)
    if (length < 15) return "Use at least 15 characters."
    if (length > 128) return "Use at most 128 characters."
    const lower = password.toLowerCase()
    const personal = [info.username, info.displayName, info.email?.split("@")[0], "mingrove"]
        .map(value => value?.trim().toLowerCase())
        .filter((value): value is string => Boolean(value) && value!.length >= 3)
    if (personal.some(value => lower.includes(value))) {
        return "Don't use your name, handle, email or \"mingrove\" in your password."
    }
    if (breachedList().has(lower)) return "This password appears in known data breaches. Choose another."
    return null
}

export function assertAcceptablePassword(password: string, info: PersonalInfo, field = "password") {
    const problem = screenPassword(password, info)
    if (problem) throw new AppError("VALIDATION_ERROR", { fields: { [field]: problem } })
}

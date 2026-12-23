import { ALL_FEATURE_KEYS, type FeatureKey, getConfig } from "./config"
import { db } from "./db/prisma"
import { log } from "./observability/logger"

// Feature controls (D-22, MINGROVE section 6.7):
//   effective = release includes the key && no deployment emergency pause
//               && stored control enabled
// A missing stored row means "enabled" (the documented default); a database
// error fails safe (paused). Values are cached for a few seconds per process.

export const RELEASE_FEATURES: Record<FeatureKey, "V1" | "V2"> = {
    REGISTRATION: "V1",
    INVITES: "V1",
    UPLOADS: "V1",
    EXPORTS: "V1",
    SEARCH: "V2",
    NOTIFICATIONS_STREAM: "V2",
    ANALYTICS: "V2"
}

export function isFeatureKey(value: string): value is FeatureKey {
    return (ALL_FEATURE_KEYS as readonly string[]).includes(value)
}

let cache: { at: number; values: Map<string, boolean> } | null = null
const TTL_MS = 3000

async function storedControls(): Promise<Map<string, boolean>> {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.values
    const rows = await db().featureControl.findMany({ select: { key: true, enabled: true } })
    const values = new Map(rows.map(row => [row.key, row.enabled]))
    cache = { at: Date.now(), values }
    return values
}

export function invalidateFeatureCache() {
    cache = null
}

export interface FeatureState {
    key: FeatureKey
    configuredEnabled: boolean
    effectiveEnabled: boolean
    reason: "ENABLED" | "PAUSED_BY_ADMIN" | "EMERGENCY_PAUSE" | "UNAVAILABLE"
}

export async function featureState(key: FeatureKey): Promise<FeatureState> {
    const config = getConfig()
    let stored: boolean | undefined
    try {
        stored = (await storedControls()).get(key)
    } catch (error) {
        log.warn("feature control read failed", { key, error })
        return { key, configuredEnabled: false, effectiveEnabled: false, reason: "UNAVAILABLE" }
    }
    const configuredEnabled = stored ?? true
    if (config.emergencyPauses.has(key)) return { key, configuredEnabled, effectiveEnabled: false, reason: "EMERGENCY_PAUSE" }
    if (!configuredEnabled) return { key, configuredEnabled, effectiveEnabled: false, reason: "PAUSED_BY_ADMIN" }
    return { key, configuredEnabled, effectiveEnabled: true, reason: "ENABLED" }
}

export async function isFeatureEnabled(key: FeatureKey): Promise<boolean> {
    return (await featureState(key)).effectiveEnabled
}

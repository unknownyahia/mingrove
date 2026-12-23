import { afterEach, describe, expect, it } from "vitest"
import { getConfig, resetConfigForTests } from "@/lib/server/config"

// .env.example leaves optional settings and the keys blank; a copied .env
// sets them to empty strings, which must behave as if they were not set.
const touched = ["JOURNAL_S3_ACCESS_KEY_ID", "JOURNAL_S3_SECRET_ACCESS_KEY", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "DEMO_DATASET_LABEL", "STORAGE_FS_ROOT", "CSRF_HMAC_KEY",
    "APP_ENV", "APP_URL", "TRUSTED_PROXY_CIDRS", "JOURNAL_STORAGE_DRIVER", "JOURNAL_OBJECT_LOCK"]
const saved = Object.fromEntries(touched.map(name => [name, process.env[name]]))

afterEach(() => {
    for (const name of touched) {
        if (saved[name] === undefined) delete process.env[name]
        else process.env[name] = saved[name]
    }
    resetConfigForTests()
})

describe("configuration", () => {
    it("treats empty values as unset", () => {
        process.env.S3_ACCESS_KEY_ID = "media-key"
        process.env.S3_SECRET_ACCESS_KEY = "media-secret"
        process.env.JOURNAL_S3_ACCESS_KEY_ID = ""
        process.env.JOURNAL_S3_SECRET_ACCESS_KEY = ""
        process.env.DEMO_DATASET_LABEL = ""
        process.env.STORAGE_FS_ROOT = ""
        resetConfigForTests()
        const config = getConfig()
        expect(config.JOURNAL_S3_ACCESS_KEY_ID).toBeUndefined()
        expect(config.JOURNAL_S3_SECRET_ACCESS_KEY).toBeUndefined()
        expect(config.DEMO_DATASET_LABEL).toBeUndefined()
        expect(config.STORAGE_FS_ROOT).toBe(".data/storage")
    })

    it("reports an empty required key as missing", () => {
        process.env.CSRF_HMAC_KEY = ""
        resetConfigForTests()
        expect(() => getConfig()).toThrow(/CSRF_HMAC_KEY/)
    })

    it("keeps object-lock retention on for an S3 journal in hosted environments (D-10)", () => {
        Object.assign(process.env, { APP_ENV: "production", APP_URL: "https://mingrove.example", TRUSTED_PROXY_CIDRS: "10.0.0.0/8", JOURNAL_STORAGE_DRIVER: "s3" })
        resetConfigForTests()
        expect(getConfig().JOURNAL_OBJECT_LOCK).toBe(true)
        process.env.JOURNAL_OBJECT_LOCK = "false"
        resetConfigForTests()
        expect(() => getConfig()).toThrow(/JOURNAL_OBJECT_LOCK/)
        // A local stack (SeaweedFS without object lock) may turn it off.
        process.env.APP_ENV = "development"
        resetConfigForTests()
        expect(getConfig().JOURNAL_OBJECT_LOCK).toBe(false)
    })
})

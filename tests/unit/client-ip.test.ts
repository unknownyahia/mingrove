import type { IncomingMessage } from "node:http"
import { afterEach, describe, expect, it } from "vitest"
import { resetConfigForTests } from "@/lib/server/config"
import { clientIp, inCidr } from "@/lib/server/http/clientIp"

function request(peer: string, forwarded?: string) {
    return { socket: { remoteAddress: peer }, headers: forwarded ? { "x-forwarded-for": forwarded } : {} } as unknown as Pick<IncomingMessage, "headers" | "socket">
}

afterEach(() => {
    delete process.env.TRUSTED_PROXY_CIDRS
    resetConfigForTests()
})

describe("client IP (D-07)", () => {
    it("matches IPv4 and IPv6 ranges", () => {
        expect(inCidr("10.1.2.3", "10.0.0.0/8")).toBe(true)
        expect(inCidr("11.1.2.3", "10.0.0.0/8")).toBe(false)
        expect(inCidr("::ffff:172.18.0.5", "172.16.0.0/12")).toBe(true)
        expect(inCidr("fd00::1", "fd00::/8")).toBe(true)
        expect(inCidr("2001:db8::1", "fd00::/8")).toBe(false)
        expect(inCidr("10.0.0.1", "not-a-cidr")).toBe(false)
    })

    it("ignores X-Forwarded-For from an untrusted peer", () => {
        resetConfigForTests()
        expect(clientIp(request("203.0.113.9", "198.51.100.1"))).toBe("203.0.113.9")
    })

    it("uses the last forwarded entry from a trusted proxy", () => {
        process.env.TRUSTED_PROXY_CIDRS = "172.16.0.0/12"
        resetConfigForTests()
        expect(clientIp(request("::ffff:172.18.0.2", "1.1.1.1, 198.51.100.7"))).toBe("198.51.100.7")
        expect(clientIp(request("172.18.0.2", "garbage"))).toBe("172.18.0.2")
    })
})

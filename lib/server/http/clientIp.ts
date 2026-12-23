import { isIP } from "node:net"
import type { IncomingMessage } from "node:http"
import { getConfig } from "../config"

// D-07: read the last X-Forwarded-For entry only when the TCP peer is a trusted
// proxy (Caddy overwrites the header); otherwise use the peer address.

function parseCidr(cidr: string): { bytes: Buffer; bits: number } | null {
    const [address, bitsText] = cidr.split("/")
    const bytes = toBytes(address)
    if (!bytes) return null
    const max = bytes.length * 8
    const bits = bitsText === undefined ? max : Number(bitsText)
    if (!Number.isInteger(bits) || bits < 0 || bits > max) return null
    return { bytes, bits }
}

function toBytes(address: string | undefined): Buffer | null {
    if (!address) return null
    let value = address.trim()
    if (value.startsWith("::ffff:") && isIP(value.slice(7)) === 4) value = value.slice(7)
    const version = isIP(value)
    if (version === 4) return Buffer.from(value.split(".").map(Number))
    if (version === 6) {
        const [head, tail = ""] = value.split("::")
        const left = head ? head.split(":") : []
        const right = tail ? tail.split(":") : []
        const fill = value.includes("::") ? 8 - left.length - right.length : 0
        const groups = [...left, ...Array(fill).fill("0"), ...right]
        const out = Buffer.alloc(16)
        groups.forEach((group, index) => out.writeUInt16BE(parseInt(group || "0", 16), index * 2))
        return out
    }
    return null
}

export function inCidr(address: string, cidr: string): boolean {
    const range = parseCidr(cidr)
    const bytes = toBytes(address)
    if (!range || !bytes || bytes.length !== range.bytes.length) return false
    let remaining = range.bits
    for (let i = 0; i < bytes.length && remaining > 0; i++) {
        const take = Math.min(8, remaining)
        const mask = (0xff << (8 - take)) & 0xff
        if ((bytes[i] & mask) !== (range.bytes[i] & mask)) return false
        remaining -= take
    }
    return true
}

export function clientIp(req: Pick<IncomingMessage, "headers" | "socket">): string {
    const peer = (req.socket?.remoteAddress ?? "").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "") || "unknown"
    const trusted = getConfig().trustedProxyCidrs
    if (trusted.length && trusted.some(cidr => inCidr(peer, cidr))) {
        const header = req.headers["x-forwarded-for"]
        const value = Array.isArray(header) ? header[header.length - 1] : header
        const last = value?.split(",").map(s => s.trim()).filter(Boolean).pop()
        if (last && isIP(last.replace(/^::ffff:/, ""))) return last.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "")
    }
    return peer
}

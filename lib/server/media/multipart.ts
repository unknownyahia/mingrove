import type { IncomingMessage } from "node:http"
import busboy from "busboy"
import { AppError } from "../errors"
import { INPUT_LIMITS } from "./images"

// Bounded multipart parsing for POST /api/uploads (MINGROVE section 6.3):
// exactly one "purpose" field and one "file" part; anything else is refused
// before any decoding.

export interface ParsedUpload {
    purpose: "AVATAR" | "POST"
    file: Buffer
    mimeType: string | null
}

const MAX_FILE = Math.max(INPUT_LIMITS.AVATAR, INPUT_LIMITS.POST)

export function parseUpload(req: IncomingMessage): Promise<ParsedUpload> {
    const contentType = req.headers["content-type"] ?? ""
    if (!/^multipart\/form-data;/i.test(contentType)) return Promise.reject(new AppError("UNSUPPORTED_MEDIA"))
    const declared = Number(req.headers["content-length"] ?? "0")
    if (declared > MAX_FILE + 64 * 1024) return Promise.reject(new AppError("PAYLOAD_TOO_LARGE"))
    return new Promise((resolve, reject) => {
        let settled = false
        const fail = (error: AppError) => {
            if (settled) return
            settled = true
            req.unpipe()
            req.resume()
            reject(error)
        }
        let parser: busboy.Busboy
        try {
            parser = busboy({ headers: req.headers, limits: { fields: 1, files: 1, fileSize: MAX_FILE, fieldSize: 16, fieldNameSize: 16 } })
        } catch {
            return reject(new AppError("UNSUPPORTED_MEDIA"))
        }
        let purpose: string | null = null
        let file: Buffer | null = null
        let mimeType: string | null = null
        let truncated = false
        parser.on("field", (name, value) => {
            if (name !== "purpose") return fail(new AppError("VALIDATION_ERROR", { fields: { [name]: "Unexpected field." } }))
            purpose = value
        })
        parser.on("file", (name, stream, info) => {
            if (name !== "file") {
                stream.resume()
                return fail(new AppError("VALIDATION_ERROR", { fields: { [name]: "Unexpected file." } }))
            }
            mimeType = info.mimeType?.toLowerCase() ?? null
            const chunks: Buffer[] = []
            stream.on("data", (chunk: Buffer) => chunks.push(chunk))
            stream.on("limit", () => {
                truncated = true
            })
            stream.on("close", () => {
                file = Buffer.concat(chunks)
            })
        })
        parser.on("filesLimit", () => fail(new AppError("VALIDATION_ERROR", { fields: { file: "Send one file." } })))
        parser.on("fieldsLimit", () => fail(new AppError("VALIDATION_ERROR", { fields: { purpose: "Unexpected fields." } })))
        parser.on("error", () => fail(new AppError("VALIDATION_ERROR", { fields: { file: "Malformed upload." } })))
        parser.on("close", () => {
            if (settled) return
            if (truncated) return fail(new AppError("PAYLOAD_TOO_LARGE"))
            if (purpose !== "AVATAR" && purpose !== "POST") return fail(new AppError("VALIDATION_ERROR", { fields: { purpose: "Use AVATAR or POST." } }))
            if (!file || file.length === 0) return fail(new AppError("VALIDATION_ERROR", { fields: { file: "Choose an image." } }))
            if (file.length > INPUT_LIMITS[purpose]) return fail(new AppError("PAYLOAD_TOO_LARGE"))
            settled = true
            resolve({ purpose, file, mimeType })
        })
        req.pipe(parser)
    })
}

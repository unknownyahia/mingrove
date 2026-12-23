import sharp, { type Metadata, type OutputInfo, type Sharp } from "sharp"
import { type Bytes, sha256 } from "../crypto"
import { AppError } from "../errors"

// The image pipeline (MINGROVE section 6.3; D-16): actual-format detection,
// a 20-megapixel and 8192-pixel bound, single-frame rasters only, a decoder
// that fails on warnings, metadata stripped by re-encoding to WebP, and at most
// two decodes at a time per process.

sharp.concurrency(1)
sharp.cache(false)

export const INPUT_LIMITS = { AVATAR: 2 * 1024 * 1024, POST: 5 * 1024 * 1024 } as const
const MAX_PIXELS = 20_000_000
const MAX_DIMENSION = 8192
const MAX_VARIANT_BYTES = 2 * 1024 * 1024
const ALLOWED = new Map([["jpeg", "image/jpeg"], ["png", "image/png"], ["webp", "image/webp"]])

export interface Variant {
    kind: "SMALL" | "LARGE"
    data: Buffer
    width: number
    height: number
    checksum: Bytes
}

class Semaphore {
    private active = 0
    private readonly waiting: Array<() => void> = []
    constructor(private readonly size: number) {}

    async run<T>(work: () => Promise<T>): Promise<T> {
        if (this.active >= this.size) await new Promise<void>(resolve => this.waiting.push(resolve))
        else this.active++
        try {
            return await work()
        } finally {
            const next = this.waiting.shift()
            if (next) next()
            else this.active--
        }
    }
}

const decoder = new Semaphore(2)

function input(buffer: Buffer) {
    return sharp(buffer, { failOn: "warning", limitInputPixels: MAX_PIXELS, animated: false, sequentialRead: true })
}

async function encode(pipeline: Sharp): Promise<{ data: Buffer; info: OutputInfo }> {
    for (const quality of [82, 70, 55]) {
        const result = await pipeline.clone().webp({ quality, effort: 4 }).toBuffer({ resolveWithObject: true })
        if (result.data.length <= MAX_VARIANT_BYTES) return result
    }
    throw new AppError("PAYLOAD_TOO_LARGE")
}

export async function processImage(buffer: Buffer, purpose: "AVATAR" | "POST", declaredType: string | null): Promise<Variant[]> {
    if (buffer.length === 0) throw new AppError("VALIDATION_ERROR", { fields: { file: "Choose an image." } })
    if (buffer.length > INPUT_LIMITS[purpose]) throw new AppError("PAYLOAD_TOO_LARGE")
    return decoder.run(async () => {
        let metadata: Metadata
        try {
            metadata = await input(buffer).metadata()
        } catch {
            throw new AppError("UNSUPPORTED_MEDIA")
        }
        const mime = metadata.format ? ALLOWED.get(metadata.format) : undefined
        if (!mime) throw new AppError("UNSUPPORTED_MEDIA")
        // The declared type must agree with the bytes.
        if (declaredType && declaredType !== mime && !(declaredType === "image/jpg" && mime === "image/jpeg")) throw new AppError("UNSUPPORTED_MEDIA")
        if ((metadata.pages ?? 1) > 1) throw new AppError("UNSUPPORTED_MEDIA")
        const width = metadata.width ?? 0
        const height = metadata.height ?? 0
        if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
            throw new AppError("VALIDATION_ERROR", { fields: { file: "Use an image of at most 20 megapixels and 8192 pixels per side." } })
        }
        // Apply the EXIF orientation, then drop all metadata (the default on output).
        const base = input(buffer).rotate()
        const orientedSwap = (metadata.orientation ?? 1) >= 5
        const sourceWidth = orientedSwap ? height : width
        const sourceHeight = orientedSwap ? width : height
        const targets = purpose === "AVATAR" ? { SMALL: 128, LARGE: 512 } : { SMALL: 640, LARGE: 1600 }
        const variants: Variant[] = []
        for (const kind of ["SMALL", "LARGE"] as const) {
            const target = targets[kind]
            const pipeline = purpose === "AVATAR"
                ? base.clone().resize({ width: Math.min(target, sourceWidth, sourceHeight), height: Math.min(target, sourceWidth, sourceHeight), fit: "cover", position: "attention" })
                : base.clone().resize({ width: target, height: target, fit: "inside", withoutEnlargement: true })
            let encoded: { data: Buffer; info: OutputInfo }
            try {
                encoded = await encode(pipeline)
            } catch (error) {
                // A decoder warning or corrupt data: refuse the file as unsupported.
                if (error instanceof AppError) throw error
                throw new AppError("UNSUPPORTED_MEDIA", { cause: error })
            }
            const { data, info } = encoded
            variants.push({ kind, data, width: info.width, height: info.height, checksum: sha256(data) })
        }
        return variants
    })
}

import assert from "node:assert/strict"
import { randomBytes, createHash, createCipheriv, createDecipheriv } from "node:crypto"
import { setTimeout as pause } from "node:timers/promises"
import { hash, verify as verifyPassword } from "@node-rs/argon2"
import { generateSecret, generate, verify } from "otplib"
import sharp from "sharp"
import { S3Client, CreateBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteBucketCommand, HeadObjectCommand } from "@aws-sdk/client-s3"

assert.equal(process.env.DESIGN_PROOF, "1", "Run only in the disposable design proof")

const secret = randomBytes(24).toString("base64url")
const encoded = await hash(secret, {
    algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1
})
assert(encoded.startsWith("$argon2id$"))
assert(await verifyPassword(encoded, secret))
assert.equal(await verifyPassword(encoded, secret + "x"), false)
console.log("PASS Argon2id native hash and positive/negative verification")

// D-21: only the current 30-second step is accepted (ASVS V6.5.5), so a code
// is valid for at most 30 seconds; the step is recorded to refuse replays.
const totpSecret = generateSecret()
const epoch = Math.floor(Date.now() / 1000)
const otp = await generate({ secret: totpSecret, epoch })
const verified = await verify({ secret: totpSecret, token: otp, epoch, epochTolerance: [0, 0] })
assert.equal(verified.valid, true)
assert(Number.isInteger(verified.timeStep), "TOTP verification must identify the accepted time step")
assert.equal((await verify({
    secret: totpSecret, token: otp, epoch, epochTolerance: [0, 0],
    afterTimeStep: verified.timeStep
})).valid, false)
const previousStep = await generate({ secret: totpSecret, epoch: epoch - 30 })
assert.equal((await verify({ secret: totpSecret, token: previousStep, epoch, epochTolerance: [0, 0] })).valid, false)
console.log("PASS TOTP current-step verification, previous-step and same-step replay rejection")

const key = randomBytes(32), nonce = randomBytes(12)
const aad = Buffer.from("design-proof:mfa:v1")
const cipher = createCipheriv("aes-256-gcm", key, nonce)
cipher.setAAD(aad)
const encrypted = Buffer.concat([cipher.update(totpSecret, "utf8"), cipher.final()])
const tag = cipher.getAuthTag()
const decrypt = createDecipheriv("aes-256-gcm", key, nonce)
decrypt.setAAD(aad)
decrypt.setAuthTag(tag)
assert.equal(Buffer.concat([decrypt.update(encrypted), decrypt.final()]).toString(), totpSecret)
const wrong = createDecipheriv("aes-256-gcm", randomBytes(32), nonce)
wrong.setAAD(aad)
wrong.setAuthTag(tag)
wrong.update(encrypted)
assert.throws(() => wrong.final())
console.log("PASS authenticated MFA-secret encryption and wrong-key rejection")

const raw = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#245b4c" } }).png().toBuffer()
const image = await sharp(raw, { failOn: "warning", limitInputPixels: 20_000_000 }).resize(32, 32).webp().toBuffer()
const metadata = await sharp(image).metadata()
assert.equal(metadata.format, "webp")
assert.equal(metadata.width, 32)
assert.equal(metadata.height, 32)
await assert.rejects(sharp(Buffer.from("not a valid image"), { failOn: "warning" }).toBuffer())
await assert.rejects(sharp(raw, { limitInputPixels: 100 }).toBuffer())
console.log("PASS native image conversion, malformed input and pixel limit")

const endpoint = process.env.PROOF_S3_ENDPOINT
assert(endpoint && new URL(endpoint).hostname === "s3")
const storage = new S3Client({
    endpoint, region: "us-east-1", forcePathStyle: true,
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    },
    maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED"
})
const bucket = "design-proof-" + randomBytes(6).toString("hex")
const objectKey = "fixture/sample.webp"
try {
    for (let attempt = 0; ; attempt++) {
        try {
            await storage.send(new CreateBucketCommand({ Bucket: bucket }))
            break
        } catch (error) {
            if (attempt >= 15) throw error
            await pause(1000)
        }
    }
    await storage.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey, Body: image, ContentType: "image/webp" }))
    const head = await storage.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }))
    assert.equal(head.ContentLength, image.length)
    const returned = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }))
    const bytes = Buffer.from(await returned.Body.transformToByteArray())
    assert.equal(createHash("sha256").update(bytes).digest("hex"), createHash("sha256").update(image).digest("hex"))
    const anonymous = await fetch(endpoint + "/" + bucket + "/" + objectKey)
    assert(anonymous.status === 401 || anonymous.status === 403 || anonymous.status === 404,
        "Anonymous fixture access must be denied")
    console.log("PASS S3-compatible private object upload, retrieval, checksum and anonymous denial")
} finally {
    await storage.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })).catch(() => {})
    await storage.send(new DeleteBucketCommand({ Bucket: bucket })).catch(() => {})
    storage.destroy()
}

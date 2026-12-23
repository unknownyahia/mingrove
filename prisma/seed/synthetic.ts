// Deterministic synthetic development data (MINGROVE section 8). Refuses to run
// in hosted environments. Every account starts without an authenticator, so
// the first sign-in walks through MFA enrollment.
//
//   npm run db:seed            (development database only)
//
// All accounts use the development password printed at the end.
import { hashPassword } from "../../lib/server/auth/password"
import { getConfig } from "../../lib/server/config"
import { db, disconnectDb } from "../../lib/server/db/prisma"
import { refreshStatistics } from "../../lib/server/stats/service"

export const DEV_PASSWORD = "mingrove grove walk at dawn"

const MEMBERS = [
    { username: "yahia", displayName: "Yahia", bio: "Building Mingrove. Coffee, code and coastlines.", role: "ADMIN" as const },
    { username: "noura", displayName: "Noura Al-Kuwari", bio: "Marine biology student. Mangroves are underrated.", role: "MODERATOR" as const },
    { username: "abdulaziz", displayName: "Abdulaziz", bio: "Photography on weekends, networks on weekdays." },
    { username: "saleh", displayName: "Saleh", bio: "Runner. Reader. Occasional poet." },
    { username: "maryam", displayName: "Maryam", bio: "Design, typography and too many plants." },
    { username: "omar_k", displayName: "Omar K.", bio: "Backend engineer who likes small, sharp tools." },
    { username: "layla", displayName: "Layla", bio: "Learning Arabic calligraphy one stroke at a time." },
    { username: "hamad", displayName: "Hamad", bio: "Football, falcons and family." },
    { username: "fatima_z", displayName: "Fatima Z.", bio: "Data science and desert stargazing." },
    { username: "khalid", displayName: "Khalid", bio: "Cyclist exploring the corniche at sunrise." },
    { username: "aisha", displayName: "Aisha", bio: "Cooking my grandmother's recipes from memory." },
    { username: "yousef", displayName: "Yousef", bio: "Security student. Ask me about TOTP." }
]

const POSTS = [
    "First walk through the mangrove reserve this morning. The roots look like a city under the water.",
    "Reminder: the library is open late during exam week. Bring snacks, not noise.",
    "Tried a new route along the corniche. Twelve kilometres and one very curious cat.",
    "Hot take: good error messages are a kindness to your future self.",
    "Finished reading a book about tides. Everything is cycles if you look long enough.",
    "Plant update: the basil survived another week. Small victories.",
    "Who else is studying networks tonight? Propagation models are wild.",
    "Sunset over the water, no filter needed.",
    "Grandmother's machboos, attempt number four. Getting closer.",
    "Practised the letter ه for an hour. It is harder than it looks.",
    "Stargazing in the desert: the Milky Way was so clear we could see its dust lanes.",
    "Two-factor authentication is not optional anymore. Set it up today.",
    "Morning ride done before the heat. The roads were empty and calm.",
    "Coffee, code and a quiet morning. Perfect start.",
    "The falcon show this weekend was incredible. So much patience in that training.",
    "Design tip: spacing does more work than colour.",
    "Our study group finished the project two days early. Celebrating with karak.",
    "New photo series: doors of the old souq.",
    "Small tools, sharp edges, clear contracts. That is the whole philosophy.",
    "If your app logs passwords, stop reading this and go fix it."
]

const COMMENTS = [
    "Love this!", "So true.", "Where was this taken?", "Saving this for later.", "Congrats!",
    "Same here, every single time.", "This made my day.", "Great point.", "Can you share more?", "Beautiful."
]

// Small deterministic generator (mulberry32).
function random(seed: number) {
    return () => {
        seed |= 0
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export async function seedSynthetic() {
    const config = getConfig()
    if (config.isHosted) throw new Error("The synthetic seed never runs in demo or production environments")
    if ((await db().user.count()) > 0) throw new Error("The database already has accounts; seed an empty development database")
    const rand = random(20261222)
    const hash = await hashPassword(DEV_PASSWORD)
    const now = Date.now()
    const day = 86_400_000
    const users: number[] = []
    for (const [index, member] of MEMBERS.entries()) {
        const createdAt = new Date(now - (60 - index * 2) * day)
        const user = await db().user.create({
            data: {
                username: member.username, displayName: member.displayName, email: `${member.username}@mingrove.test`, bio: member.bio,
                passwordHash: hash, role: member.role ?? "MEMBER", lifecycle: "ACTIVE", emailVerifiedAt: createdAt, createdAt
            }
        })
        users.push(user.id)
        await db().activityEvent.create({ data: { kind: "ACCOUNT_VERIFIED", actorId: user.id, occurredAt: createdAt } })
    }
    const posts: Array<{ id: number; authorId: number; resourceKey: string }> = []
    for (const [index, content] of POSTS.entries()) {
        const authorId = users[index % users.length]
        const createdAt = new Date(now - (30 - index * 1.4) * day - Math.floor(rand() * 3_600_000))
        const post = await db().post.create({ data: { authorId, content, createdAt }, select: { id: true, resourceKey: true } })
        posts.push({ id: post.id, authorId, resourceKey: post.resourceKey })
        await db().activityEvent.create({ data: { kind: "POST_CREATED", actorId: authorId, subjectKey: post.resourceKey, occurredAt: createdAt } })
    }
    for (const follower of users) {
        for (const following of users) {
            if (follower === following || rand() > 0.45) continue
            const createdAt = new Date(now - Math.floor(rand() * 28 * day))
            await db().follow.create({ data: { followerId: follower, followingId: following, createdAt } })
            await db().activityEvent.create({ data: { kind: "FOLLOW_ADDED", actorId: follower, recipientId: following, occurredAt: createdAt } })
        }
    }
    for (const post of posts) {
        for (const userId of users) {
            if (userId === post.authorId) continue
            if (rand() < 0.35) {
                const createdAt = new Date(now - Math.floor(rand() * 20 * day))
                await db().like.create({ data: { userId, postId: post.id, createdAt } })
                await db().activityEvent.create({ data: { kind: "LIKE_ADDED", actorId: userId, recipientId: post.authorId, subjectKey: post.resourceKey, occurredAt: createdAt } })
            }
            if (rand() < 0.12) {
                const createdAt = new Date(now - Math.floor(rand() * 15 * day))
                const comment = await db().comment.create({ data: { postId: post.id, authorId: userId, content: COMMENTS[Math.floor(rand() * COMMENTS.length)], createdAt }, select: { resourceKey: true } })
                await db().activityEvent.create({ data: { kind: "COMMENT_CREATED", actorId: userId, recipientId: post.authorId, subjectKey: comment.resourceKey, occurredAt: createdAt } })
            }
        }
    }
    await db().featureControl.createMany({
        data: ["REGISTRATION", "INVITES", "UPLOADS", "EXPORTS", "SEARCH", "NOTIFICATIONS_STREAM", "ANALYTICS"].map(key => ({ key, enabled: true })),
        skipDuplicates: true
    })
    await refreshStatistics()
    return { members: users.length, posts: posts.length }
}

if (process.argv[1]?.endsWith("synthetic.ts")) {
    seedSynthetic()
        .then(result => {
            console.log(`Seeded ${result.members} members and ${result.posts} posts.`)
            console.log(`Sign in as any of: ${MEMBERS.map(member => `${member.username}@mingrove.test`).join(", ")}`)
            console.log(`Development password for every seeded account: ${DEV_PASSWORD}`)
            console.log("The first sign-in asks each account to set up an authenticator app.")
        })
        .catch(error => {
            console.error(String(error?.message ?? error))
            process.exitCode = 1
        })
        .finally(() => disconnectDb())
}

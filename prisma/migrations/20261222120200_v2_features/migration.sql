-- Mingrove V2.0, step 2 of 2: additive feature tables and columns
-- (design/schema/v2.prisma) and design/schema/v2.constraints.sql.

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('LIKE', 'COMMENT', 'FOLLOW');

-- CreateEnum
CREATE TYPE "ActivityKind" AS ENUM ('ACCOUNT_VERIFIED', 'ACCOUNT_DEACTIVATED', 'ACCOUNT_REACTIVATED', 'ACCOUNT_DELETED', 'POST_CREATED', 'POST_DELETED', 'COMMENT_CREATED', 'COMMENT_DELETED', 'LIKE_ADDED', 'LIKE_REMOVED', 'FOLLOW_ADDED', 'FOLLOW_REMOVED');


-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "editedAt" TIMESTAMPTZ(3),
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "Bookmark" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "postId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bookmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" INTEGER NOT NULL,
    "likes" BOOLEAN NOT NULL DEFAULT true,
    "comments" BOOLEAN NOT NULL DEFAULT true,
    "follows" BOOLEAN NOT NULL DEFAULT true,
    "pauseAll" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "recipientId" INTEGER NOT NULL,
    "actorId" INTEGER NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "targetKey" UUID NOT NULL,
    "postId" INTEGER,
    "commentId" INTEGER,
    "dedupeKey" VARCHAR(180) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "withdrawnAt" TIMESTAMPTZ(3),
    "suppressedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEvent" (
    "id" BIGSERIAL NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "actorId" INTEGER,
    "recipientId" INTEGER,
    "subjectKey" UUID,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bookmark_userId_createdAt_id_idx" ON "Bookmark"("userId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Bookmark_postId_idx" ON "Bookmark"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "Bookmark_userId_postId_key" ON "Bookmark"("userId", "postId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_recipientId_occurredAt_id_idx" ON "Notification"("recipientId", "occurredAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Notification_recipientId_actorId_idx" ON "Notification"("recipientId", "actorId");

-- CreateIndex
CREATE INDEX "Notification_postId_idx" ON "Notification"("postId");

-- CreateIndex
CREATE INDEX "Notification_commentId_idx" ON "Notification"("commentId");

-- CreateIndex
CREATE INDEX "ActivityEvent_kind_occurredAt_idx" ON "ActivityEvent"("kind", "occurredAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_actorId_occurredAt_idx" ON "ActivityEvent"("actorId", "occurredAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_recipientId_occurredAt_idx" ON "ActivityEvent"("recipientId", "occurredAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_occurredAt_idx" ON "ActivityEvent"("occurredAt");

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityEvent" ADD CONSTRAINT "ActivityEvent_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Supplemental V2.0 constraints and indexes
-- ---------------------------------------------------------------------------
-- Append to the generated additive migration from v1.prisma to v2.prisma.
-- The V1 constraints remain in the preceding migration history.
-- Design revision 2: see design/DECISIONS.md (D-25).

ALTER TABLE "Post"
  ADD CONSTRAINT "post_edit_version" CHECK ("version" > 0 AND ("editedAt" IS NULL OR "editedAt" >= "createdAt"));

-- D-25 / review L5: dedupe keys name the source row only and never embed an
-- identity or resource key (like:<Like.id>, comment:<Comment.id>, follow:<Follow.id>).
ALTER TABLE "Notification"
  ADD CONSTRAINT "notification_no_self" CHECK ("recipientId" <> "actorId"),
  ADD CONSTRAINT "notification_dedupe_key" CHECK ("dedupeKey" ~ '^(like|comment|follow):[1-9][0-9]{0,18}$'),
  ADD CONSTRAINT "notification_target_kind" CHECK (
    ("kind" = 'LIKE' AND "postId" IS NOT NULL AND "commentId" IS NULL)
    OR ("kind" = 'COMMENT' AND "postId" IS NOT NULL AND "commentId" IS NOT NULL)
    OR ("kind" = 'FOLLOW' AND "postId" IS NULL AND "commentId" IS NULL)
  );
CREATE INDEX "notification_unread_cursor"
  ON "Notification" ("recipientId", "occurredAt" DESC, "id" DESC)
  WHERE "readAt" IS NULL AND "withdrawnAt" IS NULL AND "suppressedAt" IS NULL;

DROP INDEX "report_one_open_per_reporter_target";
CREATE UNIQUE INDEX "report_one_open_per_reporter_target"
  ON "Report" ("reporterId", "targetKind", "targetKey")
  WHERE "reporterId" IS NOT NULL AND "state" IN ('PENDING', 'IN_REVIEW');

-- Use the same expression and configuration in post full-text search queries.
CREATE INDEX "post_visible_text_search"
  ON "Post" USING gin (to_tsvector('simple'::regconfig, "content"))
  WHERE "moderation" = 'VISIBLE';

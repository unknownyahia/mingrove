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

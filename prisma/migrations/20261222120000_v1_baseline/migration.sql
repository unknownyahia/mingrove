-- Mingrove V1.0 baseline (design/schema/v1.prisma, generated with Prisma 7.10.1)
-- followed by the supplemental constraints in design/schema/v1.constraints.sql.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AccountLifecycle" AS ENUM ('PENDING_EMAIL', 'PENDING_MFA', 'ACTIVE', 'DEACTIVATED', 'DELETION_PENDING');

-- CreateEnum
CREATE TYPE "AccountModeration" AS ENUM ('CLEAR', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('MEMBER', 'MODERATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "ContentModeration" AS ENUM ('VISIBLE', 'HIDDEN');

-- CreateEnum
CREATE TYPE "AccountTokenPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD', 'RECOVER_FACTOR');

-- CreateEnum
CREATE TYPE "ChallengePurpose" AS ENUM ('EMAIL_PENDING', 'ENROLL_MFA', 'LOGIN_MFA', 'REAUTH', 'PRIVACY_ACCESS', 'REACTIVATE', 'CANCEL_DELETION');

-- CreateEnum
CREATE TYPE "EnrollmentState" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "MediaPurpose" AS ENUM ('AVATAR', 'POST');

-- CreateEnum
CREATE TYPE "MediaState" AS ENUM ('UPLOADING', 'STAGED', 'ATTACHED', 'DELETE_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "VariantKind" AS ENUM ('SMALL', 'LARGE');

-- CreateEnum
CREATE TYPE "ExportState" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DeletionState" AS ENUM ('REQUESTED', 'PURGING', 'CANCELED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('SEND_EMAIL', 'GENERATE_EXPORT', 'FINALIZE_DELETION', 'DELETE_MEDIA', 'SHIP_PRIVACY_JOURNAL', 'RETENTION_SWEEP', 'REFRESH_STATISTICS');

-- CreateEnum
CREATE TYPE "JobState" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "ReportTarget" AS ENUM ('USER', 'POST', 'COMMENT');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('HARASSMENT', 'SPAM', 'HATE_OR_ABUSE', 'INAPPROPRIATE_CONTENT', 'IMPERSONATION', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportState" AS ENUM ('PENDING', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ReservationState" AS ENUM ('RESERVED', 'SETTLED', 'RELEASED');

-- CreateEnum
CREATE TYPE "PrivacyKind" AS ENUM ('ACCOUNT_STATE', 'CREDENTIALS_CHANGED', 'BLOCK_STATE', 'CONTENT_STATE', 'PROFILE_CHANGED');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "identityKey" UUID NOT NULL DEFAULT gen_random_uuid(),
    "username" VARCHAR(30) NOT NULL,
    "displayName" VARCHAR(60) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(512) NOT NULL,
    "bio" VARCHAR(200) NOT NULL DEFAULT '',
    "lifecycle" "AccountLifecycle" NOT NULL DEFAULT 'PENDING_EMAIL',
    "moderation" "AccountModeration" NOT NULL DEFAULT 'CLEAR',
    "role" "Role" NOT NULL DEFAULT 'MEMBER',
    "emailVerifiedAt" TIMESTAMPTZ(3),
    "deactivatedAt" TIMESTAMPTZ(3),
    "suspendedAt" TIMESTAMPTZ(3),
    "authVersion" INTEGER NOT NULL DEFAULT 0,
    "avatarAssetId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Post" (
    "id" SERIAL NOT NULL,
    "resourceKey" UUID NOT NULL DEFAULT gen_random_uuid(),
    "authorId" INTEGER NOT NULL,
    "content" VARCHAR(280) NOT NULL,
    "imageAssetId" UUID,
    "imageAltText" VARCHAR(300),
    "moderation" "ContentModeration" NOT NULL DEFAULT 'VISIBLE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Comment" (
    "id" SERIAL NOT NULL,
    "resourceKey" UUID NOT NULL DEFAULT gen_random_uuid(),
    "postId" INTEGER NOT NULL,
    "authorId" INTEGER NOT NULL,
    "content" VARCHAR(220) NOT NULL,
    "moderation" "ContentModeration" NOT NULL DEFAULT 'VISIBLE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Like" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "postId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Like_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Follow" (
    "id" SERIAL NOT NULL,
    "followerId" INTEGER NOT NULL,
    "followingId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Follow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Block" (
    "id" SERIAL NOT NULL,
    "blockerId" INTEGER NOT NULL,
    "blockedId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mute" (
    "id" SERIAL NOT NULL,
    "muterId" INTEGER NOT NULL,
    "mutedId" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" INTEGER NOT NULL,
    "tokenDigest" BYTEA NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "authenticatedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
    "idleExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "absoluteExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "deviceLabel" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountToken" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" INTEGER NOT NULL,
    "purpose" "AccountTokenPurpose" NOT NULL,
    "tokenDigest" BYTEA NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "notBefore" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "invalidatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthChallenge" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" INTEGER NOT NULL,
    "linkedSessionId" UUID,
    "tokenDigest" BYTEA NOT NULL,
    "purpose" "ChallengePurpose" NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "factorVerifiedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfaEnrollment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" INTEGER NOT NULL,
    "state" "EnrollmentState" NOT NULL DEFAULT 'PENDING',
    "encryptedSecret" BYTEA NOT NULL,
    "nonce" BYTEA NOT NULL,
    "authenticationTag" BYTEA NOT NULL,
    "keyVersion" VARCHAR(40) NOT NULL,
    "lastAcceptedStep" BIGINT,
    "pendingExpiresAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecoveryCode" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "enrollmentId" UUID NOT NULL,
    "codeDigest" BYTEA NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoInvite" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tokenDigest" BYTEA NOT NULL,
    "intendedEmailDigest" BYTEA,
    "issuedById" INTEGER,
    "consumedById" INTEGER,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DemoInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "scope" VARCHAR(64) NOT NULL,
    "subjectHash" BYTEA NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("scope","subjectHash","windowStart")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ownerId" INTEGER,
    "ownerIdentityKey" UUID NOT NULL,
    "purpose" "MediaPurpose" NOT NULL,
    "state" "MediaState" NOT NULL DEFAULT 'UPLOADING',
    "stagedExpiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attachedAt" TIMESTAMPTZ(3),
    "removedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaVariant" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "assetId" UUID NOT NULL,
    "kind" "VariantKind" NOT NULL,
    "objectKey" VARCHAR(200) NOT NULL,
    "mimeType" VARCHAR(40) NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "checksum" BYTEA NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountExport" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "ownerId" INTEGER,
    "ownerIdentityKey" UUID NOT NULL,
    "requestAuthVersion" INTEGER NOT NULL,
    "state" "ExportState" NOT NULL DEFAULT 'QUEUED',
    "objectKey" VARCHAR(200),
    "byteSize" INTEGER,
    "checksum" BYTEA,
    "readyAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "errorCode" VARCHAR(60),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AccountExport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountDeletion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" INTEGER,
    "userIdentityKey" UUID NOT NULL,
    "previousLifecycle" "AccountLifecycle" NOT NULL,
    "state" "DeletionState" NOT NULL DEFAULT 'REQUESTED',
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "graceEndsAt" TIMESTAMPTZ(3) NOT NULL,
    "canceledAt" TIMESTAMPTZ(3),
    "purgeStartedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AccountDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceJob" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" "JobKind" NOT NULL,
    "resourceKey" UUID,
    "dedupeKey" VARCHAR(200) NOT NULL,
    "payload" JSONB,
    "state" "JobState" NOT NULL DEFAULT 'QUEUED',
    "runAfter" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" UUID,
    "leaseUntil" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(60),
    "finishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MaintenanceJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationalQuota" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "scope" VARCHAR(32) NOT NULL,
    "subjectKey" VARCHAR(96) NOT NULL,
    "metric" VARCHAR(64) NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "windowEnd" TIMESTAMPTZ(3),
    "limitUnits" BIGINT NOT NULL,
    "usedUnits" BIGINT NOT NULL DEFAULT 0,
    "reservedUnits" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OperationalQuota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotaReservation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "operationKey" UUID NOT NULL,
    "state" "ReservationState" NOT NULL DEFAULT 'RESERVED',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "settledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuotaReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotaReservationItem" (
    "reservationId" UUID NOT NULL,
    "quotaId" UUID NOT NULL,
    "reservedUnits" BIGINT NOT NULL,
    "settledUnits" BIGINT,

    CONSTRAINT "QuotaReservationItem_pkey" PRIMARY KEY ("reservationId","quotaId")
);

-- CreateTable
CREATE TABLE "FeatureControl" (
    "key" VARCHAR(64) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeatureControl_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reporterId" INTEGER,
    "reporterRef" BYTEA,
    "targetKind" "ReportTarget" NOT NULL,
    "targetKey" UUID NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "explanation" VARCHAR(500),
    "state" "ReportState" NOT NULL DEFAULT 'PENDING',
    "reviewerId" INTEGER,
    "resolutionNote" VARCHAR(300),
    "resolvedAt" TIMESTAMPTZ(3),
    "retentionUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModerationAction" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actorId" INTEGER,
    "actorRef" BYTEA,
    "reportId" UUID,
    "operationKey" UUID,
    "action" VARCHAR(60) NOT NULL,
    "targetKind" VARCHAR(40) NOT NULL,
    "targetRef" VARCHAR(128) NOT NULL,
    "reason" VARCHAR(300),
    "details" JSONB,
    "retentionUntil" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModerationAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MutationReceipt" (
    "userId" INTEGER NOT NULL,
    "route" VARCHAR(64) NOT NULL,
    "key" UUID NOT NULL,
    "requestDigest" BYTEA NOT NULL,
    "resourceRef" VARCHAR(128),
    "httpStatus" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MutationReceipt_pkey" PRIMARY KEY ("userId","route","key")
);

-- CreateTable
CREATE TABLE "StatisticsSnapshot" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "members" INTEGER NOT NULL,
    "posts" INTEGER NOT NULL,
    "comments" INTEGER NOT NULL,
    "likes" INTEGER NOT NULL,
    "follows" INTEGER NOT NULL,
    "topWord" VARCHAR(280),
    "topWordCount" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StatisticsSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivacyJournal" (
    "seq" BIGSERIAL NOT NULL,
    "scopeKey" VARCHAR(140) NOT NULL,
    "kind" "PrivacyKind" NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "segmentId" BIGINT,

    CONSTRAINT "PrivacyJournal_pkey" PRIMARY KEY ("seq")
);

-- CreateTable
CREATE TABLE "JournalSegment" (
    "id" BIGSERIAL NOT NULL,
    "objectKey" VARCHAR(200) NOT NULL,
    "entryCount" INTEGER NOT NULL,
    "minSeq" BIGINT NOT NULL,
    "maxSeq" BIGINT NOT NULL,
    "sha256" BYTEA NOT NULL,
    "prevSha256" BYTEA,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedAt" TIMESTAMPTZ(3),

    CONSTRAINT "JournalSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_identityKey_key" ON "User"("identityKey");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_avatarAssetId_key" ON "User"("avatarAssetId");

-- CreateIndex
CREATE INDEX "User_lifecycle_moderation_username_id_idx" ON "User"("lifecycle", "moderation", "username", "id");

-- CreateIndex
CREATE INDEX "User_lifecycle_createdAt_id_idx" ON "User"("lifecycle", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Post_resourceKey_key" ON "Post"("resourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "Post_imageAssetId_key" ON "Post"("imageAssetId");

-- CreateIndex
CREATE INDEX "Post_authorId_createdAt_id_idx" ON "Post"("authorId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Post_moderation_createdAt_id_idx" ON "Post"("moderation", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Comment_resourceKey_key" ON "Comment"("resourceKey");

-- CreateIndex
CREATE INDEX "Comment_postId_createdAt_id_idx" ON "Comment"("postId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Comment_authorId_createdAt_id_idx" ON "Comment"("authorId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Like_postId_userId_idx" ON "Like"("postId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Like_userId_postId_key" ON "Like"("userId", "postId");

-- CreateIndex
CREATE INDEX "Follow_followingId_followerId_idx" ON "Follow"("followingId", "followerId");

-- CreateIndex
CREATE INDEX "Follow_followerId_createdAt_id_idx" ON "Follow"("followerId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Follow_followingId_createdAt_id_idx" ON "Follow"("followingId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Follow_followerId_followingId_key" ON "Follow"("followerId", "followingId");

-- CreateIndex
CREATE INDEX "Block_blockedId_blockerId_idx" ON "Block"("blockedId", "blockerId");

-- CreateIndex
CREATE INDEX "Block_blockerId_createdAt_id_idx" ON "Block"("blockerId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Block_blockerId_blockedId_key" ON "Block"("blockerId", "blockedId");

-- CreateIndex
CREATE INDEX "Mute_muterId_createdAt_id_idx" ON "Mute"("muterId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Mute_mutedId_idx" ON "Mute"("mutedId");

-- CreateIndex
CREATE UNIQUE INDEX "Mute_muterId_mutedId_key" ON "Mute"("muterId", "mutedId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenDigest_key" ON "Session"("tokenDigest");

-- CreateIndex
CREATE INDEX "Session_userId_revokedAt_createdAt_idx" ON "Session"("userId", "revokedAt", "createdAt");

-- CreateIndex
CREATE INDEX "Session_idleExpiresAt_idx" ON "Session"("idleExpiresAt");

-- CreateIndex
CREATE INDEX "Session_absoluteExpiresAt_idx" ON "Session"("absoluteExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AccountToken_tokenDigest_key" ON "AccountToken"("tokenDigest");

-- CreateIndex
CREATE INDEX "AccountToken_userId_purpose_idx" ON "AccountToken"("userId", "purpose");

-- CreateIndex
CREATE INDEX "AccountToken_expiresAt_idx" ON "AccountToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthChallenge_tokenDigest_key" ON "AuthChallenge"("tokenDigest");

-- CreateIndex
CREATE INDEX "AuthChallenge_userId_purpose_idx" ON "AuthChallenge"("userId", "purpose");

-- CreateIndex
CREATE INDEX "AuthChallenge_expiresAt_idx" ON "AuthChallenge"("expiresAt");

-- CreateIndex
CREATE INDEX "MfaEnrollment_userId_state_idx" ON "MfaEnrollment"("userId", "state");

-- CreateIndex
CREATE INDEX "MfaEnrollment_pendingExpiresAt_idx" ON "MfaEnrollment"("pendingExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryCode_codeDigest_key" ON "RecoveryCode"("codeDigest");

-- CreateIndex
CREATE INDEX "RecoveryCode_enrollmentId_consumedAt_idx" ON "RecoveryCode"("enrollmentId", "consumedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DemoInvite_tokenDigest_key" ON "DemoInvite"("tokenDigest");

-- CreateIndex
CREATE INDEX "DemoInvite_expiresAt_idx" ON "DemoInvite"("expiresAt");

-- CreateIndex
CREATE INDEX "DemoInvite_issuedById_createdAt_idx" ON "DemoInvite"("issuedById", "createdAt");

-- CreateIndex
CREATE INDEX "RateLimit_expiresAt_idx" ON "RateLimit"("expiresAt");

-- CreateIndex
CREATE INDEX "MediaAsset_ownerId_state_idx" ON "MediaAsset"("ownerId", "state");

-- CreateIndex
CREATE INDEX "MediaAsset_state_stagedExpiresAt_idx" ON "MediaAsset"("state", "stagedExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MediaVariant_objectKey_key" ON "MediaVariant"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "MediaVariant_assetId_kind_key" ON "MediaVariant"("assetId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "AccountExport_objectKey_key" ON "AccountExport"("objectKey");

-- CreateIndex
CREATE INDEX "AccountExport_ownerId_createdAt_idx" ON "AccountExport"("ownerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AccountExport_state_expiresAt_idx" ON "AccountExport"("state", "expiresAt");

-- CreateIndex
CREATE INDEX "AccountDeletion_state_graceEndsAt_idx" ON "AccountDeletion"("state", "graceEndsAt");

-- CreateIndex
CREATE INDEX "AccountDeletion_userIdentityKey_requestedAt_idx" ON "AccountDeletion"("userIdentityKey", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceJob_dedupeKey_key" ON "MaintenanceJob"("dedupeKey");

-- CreateIndex
CREATE INDEX "MaintenanceJob_state_runAfter_idx" ON "MaintenanceJob"("state", "runAfter");

-- CreateIndex
CREATE INDEX "MaintenanceJob_state_leaseUntil_idx" ON "MaintenanceJob"("state", "leaseUntil");

-- CreateIndex
CREATE INDEX "OperationalQuota_windowEnd_idx" ON "OperationalQuota"("windowEnd");

-- CreateIndex
CREATE UNIQUE INDEX "OperationalQuota_scope_subjectKey_metric_windowStart_key" ON "OperationalQuota"("scope", "subjectKey", "metric", "windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "QuotaReservation_operationKey_key" ON "QuotaReservation"("operationKey");

-- CreateIndex
CREATE INDEX "QuotaReservation_state_expiresAt_idx" ON "QuotaReservation"("state", "expiresAt");

-- CreateIndex
CREATE INDEX "QuotaReservationItem_quotaId_idx" ON "QuotaReservationItem"("quotaId");

-- CreateIndex
CREATE INDEX "Report_state_createdAt_id_idx" ON "Report"("state", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Report_targetKind_targetKey_idx" ON "Report"("targetKind", "targetKey");

-- CreateIndex
CREATE INDEX "Report_retentionUntil_idx" ON "Report"("retentionUntil");

-- CreateIndex
CREATE UNIQUE INDEX "ModerationAction_operationKey_key" ON "ModerationAction"("operationKey");

-- CreateIndex
CREATE INDEX "ModerationAction_createdAt_id_idx" ON "ModerationAction"("createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "ModerationAction_targetKind_targetRef_createdAt_idx" ON "ModerationAction"("targetKind", "targetRef", "createdAt");

-- CreateIndex
CREATE INDEX "ModerationAction_retentionUntil_idx" ON "ModerationAction"("retentionUntil");

-- CreateIndex
CREATE INDEX "MutationReceipt_expiresAt_idx" ON "MutationReceipt"("expiresAt");

-- CreateIndex
CREATE INDEX "PrivacyJournal_scopeKey_seq_idx" ON "PrivacyJournal"("scopeKey", "seq" DESC);

-- CreateIndex
CREATE INDEX "PrivacyJournal_segmentId_idx" ON "PrivacyJournal"("segmentId");

-- CreateIndex
CREATE INDEX "PrivacyJournal_createdAt_idx" ON "PrivacyJournal"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "JournalSegment_objectKey_key" ON "JournalSegment"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "JournalSegment_sha256_key" ON "JournalSegment"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "JournalSegment_prevSha256_key" ON "JournalSegment"("prevSha256");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_avatarAssetId_fkey" FOREIGN KEY ("avatarAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_imageAssetId_fkey" FOREIGN KEY ("imageAssetId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Like" ADD CONSTRAINT "Like_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followingId_fkey" FOREIGN KEY ("followingId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mute" ADD CONSTRAINT "Mute_muterId_fkey" FOREIGN KEY ("muterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mute" ADD CONSTRAINT "Mute_mutedId_fkey" FOREIGN KEY ("mutedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountToken" ADD CONSTRAINT "AccountToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_linkedSessionId_fkey" FOREIGN KEY ("linkedSessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MfaEnrollment" ADD CONSTRAINT "MfaEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "MfaEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoInvite" ADD CONSTRAINT "DemoInvite_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoInvite" ADD CONSTRAINT "DemoInvite_consumedById_fkey" FOREIGN KEY ("consumedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaVariant" ADD CONSTRAINT "MediaVariant_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountExport" ADD CONSTRAINT "AccountExport_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountDeletion" ADD CONSTRAINT "AccountDeletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotaReservationItem" ADD CONSTRAINT "QuotaReservationItem_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "QuotaReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotaReservationItem" ADD CONSTRAINT "QuotaReservationItem_quotaId_fkey" FOREIGN KEY ("quotaId") REFERENCES "OperationalQuota"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureControl" ADD CONSTRAINT "FeatureControl_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAction" ADD CONSTRAINT "ModerationAction_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MutationReceipt" ADD CONSTRAINT "MutationReceipt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivacyJournal" ADD CONSTRAINT "PrivacyJournal_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "JournalSegment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Supplemental constraints, triggers and partial indexes (design revision 2)
-- ---------------------------------------------------------------------------
-- Append to the generated PostgreSQL V1.0 baseline migration after table creation.
-- These constraints complement (and are versioned with) v1.prisma.
-- Design revision 2: see design/DECISIONS.md (D-02, D-03, D-06, D-10, D-12, D-13).

ALTER TABLE "User"
  ADD CONSTRAINT "user_canonical_handle" CHECK ("username" ~ '^[a-z0-9_]{3,30}$'),
  ADD CONSTRAINT "user_canonical_email" CHECK ("email" = lower(btrim("email")) AND char_length("email") > 0),
  ADD CONSTRAINT "user_display_name" CHECK (char_length(btrim("displayName")) BETWEEN 1 AND 60),
  ADD CONSTRAINT "user_argon2id_hash" CHECK ("passwordHash" LIKE '$argon2id$%'),
  ADD CONSTRAINT "user_auth_version" CHECK ("authVersion" >= 0),
  ADD CONSTRAINT "user_verified_eligibility" CHECK ("lifecycle" NOT IN ('ACTIVE', 'PENDING_MFA') OR "emailVerifiedAt" IS NOT NULL),
  ADD CONSTRAINT "user_suspension_timestamp" CHECK (("moderation" = 'SUSPENDED') = ("suspendedAt" IS NOT NULL));

ALTER TABLE "Post"
  ADD CONSTRAINT "post_nonempty_content" CHECK (char_length(btrim("content")) BETWEEN 1 AND 280),
  ADD CONSTRAINT "post_image_description" CHECK (
    ("imageAssetId" IS NULL AND "imageAltText" IS NULL)
    OR ("imageAssetId" IS NOT NULL AND "imageAltText" IS NOT NULL AND char_length(btrim("imageAltText")) BETWEEN 1 AND 300)
  );

ALTER TABLE "Comment"
  ADD CONSTRAINT "comment_nonempty_content" CHECK (char_length(btrim("content")) BETWEEN 1 AND 220);

ALTER TABLE "Follow" ADD CONSTRAINT "follow_no_self" CHECK ("followerId" <> "followingId");
ALTER TABLE "Block" ADD CONSTRAINT "block_no_self" CHECK ("blockerId" <> "blockedId");
ALTER TABLE "Mute" ADD CONSTRAINT "mute_no_self" CHECK ("muterId" <> "mutedId");

ALTER TABLE "Session"
  ADD CONSTRAINT "session_digest_length" CHECK (octet_length("tokenDigest") = 32),
  -- D-06: no comparison with createdAt. A rotated session may carry an earlier
  -- authentication time, and createdAt comes from the database default.
  ADD CONSTRAINT "session_lifetime" CHECK (
    "authenticatedAt" <= "lastSeenAt"
    AND "lastSeenAt" < "idleExpiresAt"
    AND "idleExpiresAt" <= "absoluteExpiresAt"
    AND ("revokedAt" IS NULL OR "revokedAt" >= "authenticatedAt")
    AND "authVersion" >= 0
  );

ALTER TABLE "AccountToken"
  ADD CONSTRAINT "account_token_digest_length" CHECK (octet_length("tokenDigest") = 32),
  ADD CONSTRAINT "account_token_lifecycle" CHECK (
    "expiresAt" > "createdAt"
    AND ("consumedAt" IS NULL OR "consumedAt" >= "createdAt")
    AND ("invalidatedAt" IS NULL OR "invalidatedAt" >= "createdAt")
    AND ("consumedAt" IS NULL OR "invalidatedAt" IS NULL)
    AND "authVersion" >= 0
  );
ALTER TABLE "AccountToken"
  ADD CONSTRAINT "account_token_not_before" CHECK (
    ("purpose" = 'RECOVER_FACTOR') = ("notBefore" IS NOT NULL)
    AND ("notBefore" IS NULL OR "notBefore" < "expiresAt")
  );
CREATE UNIQUE INDEX "account_token_one_outstanding"
  ON "AccountToken" ("userId", "purpose")
  WHERE "consumedAt" IS NULL AND "invalidatedAt" IS NULL;

ALTER TABLE "AuthChallenge"
  ADD CONSTRAINT "challenge_digest_length" CHECK (octet_length("tokenDigest") = 32),
  ADD CONSTRAINT "challenge_lifecycle" CHECK (
    -- D-02: at most five wrong second-factor codes per challenge.
    "expiresAt" > "createdAt" AND "failedAttempts" BETWEEN 0 AND 5 AND "authVersion" >= 0
    AND ("factorVerifiedAt" IS NULL OR "factorVerifiedAt" BETWEEN "createdAt" AND "expiresAt")
    AND ("consumedAt" IS NULL OR "consumedAt" >= "createdAt")
  );

ALTER TABLE "MfaEnrollment"
  ADD CONSTRAINT "mfa_encryption_shape" CHECK (
    octet_length("nonce") = 12
    AND octet_length("authenticationTag") = 16
    AND octet_length("encryptedSecret") > 0
    AND char_length("keyVersion") > 0
  ),
  ADD CONSTRAINT "mfa_valid_step" CHECK ("lastAcceptedStep" IS NULL OR "lastAcceptedStep" >= 0),
  ADD CONSTRAINT "mfa_lifecycle" CHECK (
    ("state" = 'PENDING' AND "pendingExpiresAt" IS NOT NULL AND "pendingExpiresAt" > "createdAt" AND "confirmedAt" IS NULL AND "revokedAt" IS NULL)
    OR ("state" = 'ACTIVE' AND "confirmedAt" IS NOT NULL AND "pendingExpiresAt" IS NULL AND "revokedAt" IS NULL)
    OR ("state" = 'REVOKED' AND "revokedAt" IS NOT NULL)
  );
CREATE UNIQUE INDEX "mfa_one_active" ON "MfaEnrollment" ("userId") WHERE "state" = 'ACTIVE';
CREATE UNIQUE INDEX "mfa_one_pending" ON "MfaEnrollment" ("userId") WHERE "state" = 'PENDING';

ALTER TABLE "RecoveryCode"
  ADD CONSTRAINT "recovery_code_digest_length" CHECK (octet_length("codeDigest") = 32);

ALTER TABLE "DemoInvite"
  ADD CONSTRAINT "invite_digest_length" CHECK (
    octet_length("tokenDigest") = 32
    AND ("intendedEmailDigest" IS NULL OR octet_length("intendedEmailDigest") = 32)
  ),
  ADD CONSTRAINT "invite_lifecycle" CHECK (
    "expiresAt" > "createdAt"
    AND ("consumedAt" IS NULL OR "revokedAt" IS NULL)
    AND ("consumedAt" IS NULL OR "consumedAt" >= "createdAt")
    AND ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
  );

ALTER TABLE "RateLimit"
  ADD CONSTRAINT "rate_limit_valid_counter" CHECK (
    "count" >= 0 AND octet_length("subjectHash") = 32 AND "expiresAt" > "windowStart"
  );

ALTER TABLE "MediaAsset"
  ADD CONSTRAINT "media_requires_live_owner" CHECK (
    "ownerId" IS NOT NULL OR "state" IN ('DELETE_PENDING', 'DELETED')
  ),
  ADD CONSTRAINT "media_staging_expiry" CHECK ("stagedExpiresAt" > "createdAt"),
  ADD CONSTRAINT "media_attachment_timestamp" CHECK ("state" <> 'ATTACHED' OR "attachedAt" IS NOT NULL),
  ADD CONSTRAINT "media_removal_timestamp" CHECK ("state" <> 'DELETED' OR "removedAt" IS NOT NULL);

ALTER TABLE "MediaVariant"
  ADD CONSTRAINT "variant_raster_and_bounds" CHECK (
    "mimeType" = 'image/webp'
    AND "byteSize" BETWEEN 1 AND 2097152
    AND "width" BETWEEN 1 AND 1600
    AND "height" BETWEEN 1 AND 1600
    AND octet_length("checksum") = 32
  );

-- Cross-table reference invariants: a staged asset is only attached by its owner
-- for its intended purpose. Attach, detach, and mark the asset in one service
-- transaction. The FK and unique asset IDs enforce existence and uniqueness;
-- this trigger adds the owner/purpose guard for both attachment entry points.
CREATE FUNCTION check_media_attachment() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  asset "MediaAsset"%ROWTYPE;
  target_asset uuid;
  expected_owner integer;
  expected_purpose "MediaPurpose";
BEGIN
  IF TG_TABLE_NAME = 'User' THEN
    target_asset := NEW."avatarAssetId";
    expected_owner := NEW.id;
    expected_purpose := 'AVATAR';
  ELSE
    target_asset := NEW."imageAssetId";
    expected_owner := NEW."authorId";
    expected_purpose := 'POST';
  END IF;
  IF target_asset IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO asset FROM "MediaAsset" WHERE id = target_asset FOR UPDATE;
  IF NOT FOUND OR asset."ownerId" IS DISTINCT FROM expected_owner
      OR asset.purpose <> expected_purpose OR asset.state <> 'ATTACHED' THEN
    RAISE EXCEPTION 'Invalid media attachment' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "user_avatar_owner" BEFORE INSERT OR UPDATE OF "avatarAssetId" ON "User"
  FOR EACH ROW EXECUTE FUNCTION check_media_attachment();
CREATE TRIGGER "post_image_owner" BEFORE INSERT OR UPDATE OF "imageAssetId", "authorId" ON "Post"
  FOR EACH ROW EXECUTE FUNCTION check_media_attachment();

CREATE FUNCTION guard_attached_media() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."ownerId" IS DISTINCT FROM OLD."ownerId" OR NEW.purpose <> OLD.purpose OR NEW.state <> 'ATTACHED')
    AND (EXISTS (SELECT 1 FROM "User" WHERE "avatarAssetId" = OLD.id)
         OR EXISTS (SELECT 1 FROM "Post" WHERE "imageAssetId" = OLD.id)) THEN
    RAISE EXCEPTION 'Detach media before changing its ownership, purpose or availability' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "media_attached_guard" BEFORE UPDATE OF "ownerId", purpose, state ON "MediaAsset"
  FOR EACH ROW EXECUTE FUNCTION guard_attached_media();

-- D-13: when a parent row stops referencing an attached asset, queue the asset for
-- cleanup in the same transaction. Covers post deletion (direct or cascaded from an
-- account purge), avatar replacement or removal, and V2 post image replacement.
-- Account purge still runs the ordered steps in MINGROVE section 6.6: the avatar
-- must be detached before the User row is deleted, and the database rejects a
-- purge that skips that step (media_requires_live_owner).
CREATE FUNCTION release_detached_media() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  released uuid;
BEGIN
  IF TG_TABLE_NAME = 'User' THEN
    released := OLD."avatarAssetId";
    IF NEW."avatarAssetId" IS NOT DISTINCT FROM released THEN
      RETURN NULL;
    END IF;
  ELSE
    released := OLD."imageAssetId";
    IF TG_OP = 'UPDATE' AND NEW."imageAssetId" IS NOT DISTINCT FROM released THEN
      RETURN NULL;
    END IF;
  END IF;
  IF released IS NOT NULL THEN
    UPDATE "MediaAsset" SET state = 'DELETE_PENDING', "updatedAt" = now()
     WHERE id = released AND state = 'ATTACHED';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER "post_image_release_on_delete" AFTER DELETE ON "Post"
  FOR EACH ROW WHEN (OLD."imageAssetId" IS NOT NULL)
  EXECUTE FUNCTION release_detached_media();
CREATE TRIGGER "post_image_release_on_update" AFTER UPDATE OF "imageAssetId" ON "Post"
  FOR EACH ROW WHEN (OLD."imageAssetId" IS NOT NULL)
  EXECUTE FUNCTION release_detached_media();
CREATE TRIGGER "user_avatar_release" AFTER UPDATE OF "avatarAssetId" ON "User"
  FOR EACH ROW WHEN (OLD."avatarAssetId" IS NOT NULL)
  EXECUTE FUNCTION release_detached_media();

-- D-13: reconciliation query run by RETENTION_SWEEP (defence in depth). Any row it
-- returns is an ATTACHED asset that no parent references; the sweep marks it
-- DELETE_PENDING and raises an operational alert, because the triggers above
-- should make the set empty.
--   SELECT a.id FROM "MediaAsset" a
--    WHERE a.state = 'ATTACHED'
--      AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u."avatarAssetId" = a.id)
--      AND NOT EXISTS (SELECT 1 FROM "Post" p WHERE p."imageAssetId" = a.id);

ALTER TABLE "AccountExport"
  ADD CONSTRAINT "export_ready_artifact" CHECK (
    "state" <> 'READY' OR (
      "ownerId" IS NOT NULL AND "objectKey" IS NOT NULL AND "byteSize" IS NOT NULL
      AND "byteSize" > 0 AND "checksum" IS NOT NULL AND octet_length("checksum") = 32
      AND "readyAt" IS NOT NULL AND "expiresAt" IS NOT NULL AND "expiresAt" > "readyAt"
    )
  );
CREATE UNIQUE INDEX "export_one_outstanding"
  ON "AccountExport" ("ownerIdentityKey")
  WHERE "state" IN ('QUEUED', 'RUNNING', 'READY');

ALTER TABLE "AccountDeletion"
  ADD CONSTRAINT "deletion_grace_period" CHECK ("graceEndsAt" >= "requestedAt"),
  ADD CONSTRAINT "deletion_prior_state" CHECK ("previousLifecycle" <> 'DELETION_PENDING'),
  ADD CONSTRAINT "deletion_state_dates" CHECK (
    ("state" = 'REQUESTED' AND "userId" IS NOT NULL AND "canceledAt" IS NULL AND "purgeStartedAt" IS NULL AND "completedAt" IS NULL)
    OR ("state" = 'CANCELED' AND "canceledAt" IS NOT NULL AND "purgeStartedAt" IS NULL AND "completedAt" IS NULL)
    OR ("state" = 'PURGING' AND "purgeStartedAt" IS NOT NULL AND "completedAt" IS NULL AND "canceledAt" IS NULL)
    OR ("state" = 'COMPLETED' AND "purgeStartedAt" IS NOT NULL AND "completedAt" IS NOT NULL AND "canceledAt" IS NULL)
  );
CREATE UNIQUE INDEX "deletion_one_outstanding"
  ON "AccountDeletion" ("userIdentityKey")
  WHERE "state" IN ('REQUESTED', 'PURGING');

ALTER TABLE "MaintenanceJob"
  ADD CONSTRAINT "job_nonnegative_attempts" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "job_running_lease" CHECK (
    ("state" = 'RUNNING' AND "leaseToken" IS NOT NULL AND "leaseUntil" IS NOT NULL)
    OR ("state" <> 'RUNNING' AND "leaseToken" IS NULL AND "leaseUntil" IS NULL)
  );

ALTER TABLE "OperationalQuota"
  ADD CONSTRAINT "quota_capacity" CHECK (
    "limitUnits" >= 0 AND "usedUnits" >= 0 AND "reservedUnits" >= 0
    AND "usedUnits" + "reservedUnits" <= "limitUnits"
    AND ("windowEnd" IS NULL OR "windowEnd" > "windowStart")
  );
ALTER TABLE "QuotaReservationItem"
  ADD CONSTRAINT "reservation_units" CHECK (
    "reservedUnits" > 0 AND ("settledUnits" IS NULL OR "settledUnits" BETWEEN 0 AND "reservedUnits")
  );

ALTER TABLE "FeatureControl"
  ADD CONSTRAINT "feature_control_shape" CHECK ("key" ~ '^[A-Z][A-Z0-9_]{0,63}$' AND "version" > 0);

ALTER TABLE "Report"
  ADD CONSTRAINT "report_resolution_state" CHECK (
    ("state" IN ('RESOLVED', 'DISMISSED') AND "resolvedAt" IS NOT NULL AND "retentionUntil" IS NOT NULL)
    OR ("state" NOT IN ('RESOLVED', 'DISMISSED') AND "resolvedAt" IS NULL AND "retentionUntil" IS NULL)
  );
CREATE UNIQUE INDEX "report_one_open_per_reporter_target"
  ON "Report" ("reporterId", "targetKind", "targetKey")
  WHERE "reporterId" IS NOT NULL AND "state" = 'PENDING';

ALTER TABLE "ModerationAction"
  ADD CONSTRAINT "audit_retention" CHECK ("retentionUntil" > "createdAt");
ALTER TABLE "MutationReceipt"
  ADD CONSTRAINT "mutation_receipt_shape" CHECK (
    octet_length("requestDigest") = 32 AND "expiresAt" > "createdAt" AND "httpStatus" BETWEEN 200 AND 299
  );
-- D-12: single-row statistics snapshot.
ALTER TABLE "StatisticsSnapshot"
  ADD CONSTRAINT "statistics_singleton" CHECK (
    "id" = 1 AND "members" >= 0 AND "posts" >= 0 AND "comments" >= 0 AND "likes" >= 0 AND "follows" >= 0
    AND "topWordCount" >= 0 AND (("topWord" IS NULL) = ("topWordCount" = 0))
  );

-- D-10: privacy journal and its segments. Scope keys use stable UUID keys only:
-- account:, credentials:, profile: take User.identityKey; post: and comment: take
-- resourceKey; block: takes the blocker's then the blocked member's identityKey.
ALTER TABLE "PrivacyJournal"
  ADD CONSTRAINT "privacy_journal_shape" CHECK (
    "scopeKey" ~ '^((account|credentials|profile|post|comment):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|block:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
    AND jsonb_typeof("payload") = 'object'
  );
CREATE INDEX "privacy_journal_unshipped" ON "PrivacyJournal" ("seq") WHERE "segmentId" IS NULL;
ALTER TABLE "JournalSegment"
  ADD CONSTRAINT "journal_segment_shape" CHECK (
    "entryCount" > 0 AND "minSeq" > 0 AND "minSeq" <= "maxSeq"
    AND octet_length("sha256") = 32
    AND ("prevSha256" IS NULL OR octet_length("prevSha256") = 32)
    AND ("uploadedAt" IS NULL OR "uploadedAt" >= "createdAt")
  );
-- One chain: a single root, and prevSha256 is unique (schema), so no forks.
CREATE UNIQUE INDEX "journal_segment_single_root" ON "JournalSegment" ((true)) WHERE "prevSha256" IS NULL;
-- At most one allocated segment awaits upload at a time.
CREATE UNIQUE INDEX "journal_segment_one_pending" ON "JournalSegment" ((true)) WHERE "uploadedAt" IS NULL;

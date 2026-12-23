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

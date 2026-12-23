#!/usr/bin/env python3
"""Generates design/api/openapi.yaml from the compact operation table below.

Run from the repository root:  python3 design/api/build_openapi.py
The generated file is committed; edit this script, regenerate, then lint with
`npx @redocly/cli lint design/api/openapi.yaml`.
"""
import pathlib
import yaml

HERE = pathlib.Path(__file__).resolve().parent

# ---------------------------------------------------------------- primitives
def ref(name):
    return {"$ref": f"#/components/schemas/{name}"}

def nullable(schema):
    return {"oneOf": [schema, {"type": "null"}]}

def obj(props, required=None, extra=False, description=None):
    out = {"type": "object", "properties": props}
    out["required"] = list(props.keys()) if required is None else required
    if not out["required"]:
        del out["required"]
    out["additionalProperties"] = extra
    if description:
        out["description"] = description
    return out

def enum(*values):
    return {"type": "string", "enum": list(values)}

def text(max_len, min_len=None, description=None):
    out = {"type": "string", "maxLength": max_len}
    if min_len is not None:
        out["minLength"] = min_len
    if description:
        out["description"] = description
    return out

def array(schema, max_items=None):
    out = {"type": "array", "items": schema}
    if max_items:
        out["maxItems"] = max_items
    return out

BOOL = {"type": "boolean"}
INT = {"type": "integer", "minimum": 0}
NUM = {"type": "number", "minimum": 0}
ID = ref("Id")
UUID = ref("Uuid")
INSTANT = ref("Instant")

ERROR_CODES = {
    "VALIDATION_ERROR": (400, "Check the highlighted fields and try again."),
    "TOKEN_INVALID": (400, "This link or code is no longer valid. Request a new one."),
    "INVITE_INVALID": (400, "This invitation is not valid. Ask for a new invitation."),
    "AUTH_REQUIRED": (401, "Sign in to continue."),
    "SESSION_EXPIRED": (401, "Your session has ended. Sign in again."),
    "INVALID_CREDENTIALS": (401, "That email and password, or code, did not match."),
    "FORBIDDEN": (403, "You can't do that."),
    "ACCOUNT_RESTRICTED": (403, "Your account can't do this right now. Check your account status."),
    "MFA_REQUIRED": (403, "Set up your authenticator app to continue."),
    "REAUTH_REQUIRED": (403, "Confirm it's you to continue."),
    "CSRF_INVALID": (403, "This page is out of date. Reload and try again."),
    "NOT_FOUND": (404, "This item isn't available."),
    "METHOD_NOT_ALLOWED": (405, "This action isn't supported."),
    "CONFLICT": (409, "This conflicts with the current state. Reload and try again."),
    "STALE_VERSION": (409, "This changed since you opened it. Reload to see the latest version."),
    "IDEMPOTENCY_CONFLICT": (409, "This request was already used for something else. Start again."),
    "OPERATION_PENDING": (409, "This is still being prepared. Try again shortly."),
    "EXPORT_TOO_LARGE": (409, "Your export is larger than the current limit. Contact an administrator."),
    "PAYLOAD_TOO_LARGE": (413, "That file or request is too large."),
    "UNSUPPORTED_MEDIA": (415, "Use a JPEG, PNG or WebP image."),
    "RATE_LIMITED": (429, "Too many attempts. Wait a moment and try again."),
    "QUOTA_EXCEEDED": (429, "This limit has been reached for now."),
    "INTERNAL_ERROR": (500, "Something went wrong on our side. Try again."),
    "FEATURE_PAUSED": (503, "This feature is paused right now."),
    "SERVICE_UNAVAILABLE": (503, "Mingrove is temporarily unavailable. Try again soon."),
}

# ---------------------------------------------------------------- schemas
S = {}
S["Id"] = {"type": "integer", "minimum": 1, "maximum": 2147483647, "description": "Positive integer route ID (users, posts, comments)."}
S["Uuid"] = {"type": "string", "format": "uuid"}
S["Instant"] = {"type": "string", "format": "date-time", "description": "UTC ISO-8601 timestamp with milliseconds."}
S["Cursor"] = {"type": "string", "maxLength": 512, "description": "Opaque signed cursor (MINGROVE section 5, pagination)."}
S["Meta"] = obj({"requestId": {"type": "string"}, "nextCursor": nullable(ref("Cursor"))}, required=["requestId"])
S["ErrorCode"] = enum(*ERROR_CODES.keys())
S["ErrorEnvelope"] = obj({
    "error": obj({
        "code": ref("ErrorCode"),
        "message": {"type": "string", "description": "Safe, generic text. Clients show the per-code message from x-user-messages."},
        "fields": {"type": "object", "additionalProperties": {"type": "string"}, "description": "Field path to problem, for VALIDATION_ERROR."},
        "retryAfterSeconds": {"type": "integer", "minimum": 1},
    }, required=["code", "message"]),
    "meta": obj({"requestId": {"type": "string"}}),
})
# Extended shapes repeat their base properties instead of using allOf: with
# additionalProperties false on each part, an allOf of closed objects can never
# validate (implementation finding, design revision 3).
IMAGE_REF = {"id": UUID, "smallUrl": {"type": "string"}, "largeUrl": {"type": "string"},
             "width": {"type": "integer", "minimum": 1}, "height": {"type": "integer", "minimum": 1}}
S["ImageRef"] = obj(IMAGE_REF)
S["PostImage"] = obj({**IMAGE_REF, "altText": text(300, 1)}, description="ImageRef with its description.")
MEMBER_SUMMARY = {"id": ID, "username": text(30, 3), "displayName": text(60, 1), "avatar": nullable(ref("ImageRef"))}
S["MemberSummary"] = obj(MEMBER_SUMMARY)
MEMBER_PROFILE = {**MEMBER_SUMMARY,
    "bio": text(200), "createdAt": INSTANT,
    "counts": obj({"posts": INT, "followers": INT, "following": INT}),
    "relationship": obj({"isSelf": BOOL, "isFollowing": BOOL, "isMuted": BOOL, "canInteract": BOOL}),
}
S["MemberProfile"] = obj(MEMBER_PROFILE, description="MemberSummary with profile fields.")
S["OwnProfile"] = obj({**MEMBER_PROFILE, "updatedAt": INSTANT},
                      description="MemberProfile plus updatedAt. Returned only to the owner; updatedAt is the edit concurrency stamp.")
S["SafetyListItem"] = obj({"id": ID, "username": nullable(text(30)), "displayName": nullable(text(60)), "createdAt": INSTANT})
S["PostDto"] = obj({
    "id": ID, "author": ref("MemberSummary"), "content": text(280, 1),
    "image": nullable(ref("PostImage")), "createdAt": INSTANT,
    "editedAt": nullable(INSTANT), "version": {"type": "integer", "minimum": 1},
    "counts": obj({"likes": INT, "comments": INT}),
    "viewer": obj({"liked": BOOL, "saved": BOOL}, required=["liked"]),
    "capabilities": obj({"canDelete": BOOL, "canEdit": BOOL, "canReply": BOOL, "canReport": BOOL}),
}, required=["id", "author", "content", "image", "createdAt", "counts", "viewer", "capabilities"],
    description="editedAt, version and viewer.saved are present from V2.")
S["CommentDto"] = obj({"id": ID, "postId": ID, "author": ref("MemberSummary"), "content": text(220, 1), "createdAt": INSTANT,
                       "capabilities": obj({"canDelete": BOOL, "canReport": BOOL})})
LIFECYCLE = enum("PENDING_EMAIL", "PENDING_MFA", "ACTIVE", "DEACTIVATED", "DELETION_PENDING")
PRIVACY_STATUS = {"lifecycle": LIFECYCLE, "moderation": enum("CLEAR", "SUSPENDED"), "deletionGraceEndsAt": nullable(INSTANT)}
S["OwnPrivacyStatus"] = obj(PRIVACY_STATUS)
S["OwnAccount"] = obj({**PRIVACY_STATUS,
    "id": ID, "username": text(30, 3), "displayName": text(60, 1), "email": {"type": "string", "format": "email", "maxLength": 254},
    "role": enum("MEMBER", "MODERATOR", "ADMIN"), "emailVerified": BOOL, "mfaEnrolled": BOOL,
    "profile": ref("OwnProfile"), "updatedAt": INSTANT}, description="OwnPrivacyStatus plus the own account fields.")
S["PendingChallenge"] = obj({"next": enum("VERIFY_EMAIL", "ENROLL_MFA", "VERIFY_FACTOR"), "csrfToken": {"type": "string"}, "expiresAt": INSTANT})
S["AnonymousView"] = obj({"state": {"const": "ANONYMOUS"}})
S["ChallengeView"] = obj({"state": {"const": "CHALLENGE"}, "next": enum("VERIFY_EMAIL", "ENROLL_MFA", "VERIFY_FACTOR"),
                          "csrfToken": {"type": "string"}, "expiresAt": INSTANT})
S["RestrictedView"] = obj({"state": {"const": "RESTRICTED"}, "next": enum("REACTIVATE", "CANCEL_DELETION", "PRIVACY_STATUS"),
                           "accountStatus": ref("OwnPrivacyStatus"), "csrfToken": {"type": "string"}, "expiresAt": INSTANT})
S["MemberView"] = obj({"state": {"const": "MEMBER"}, "account": ref("OwnAccount"), "csrfToken": {"type": "string"},
                       "expiresAt": INSTANT, "authenticatedAt": INSTANT, "pendingReauth": ref("PendingChallenge")},
                      required=["state", "account", "csrfToken", "expiresAt", "authenticatedAt"])
S["AuthView"] = {"oneOf": [ref("AnonymousView"), ref("ChallengeView"), ref("RestrictedView"), ref("MemberView")],
                 "discriminator": {"propertyName": "state", "mapping": {
                     "ANONYMOUS": "#/components/schemas/AnonymousView", "CHALLENGE": "#/components/schemas/ChallengeView",
                     "RESTRICTED": "#/components/schemas/RestrictedView", "MEMBER": "#/components/schemas/MemberView"}}}
S["SessionDto"] = obj({"id": UUID, "deviceLabel": nullable(text(100)), "createdAt": INSTANT, "lastSeenAt": INSTANT,
                       "expiresAt": INSTANT, "isCurrent": BOOL})
S["StagedAssetDto"] = obj({**IMAGE_REF, "purpose": enum("AVATAR", "POST"), "state": {"const": "STAGED"}, "expiresAt": INSTANT},
                          description="ImageRef of a staged upload.")
S["ExportDto"] = obj({"id": UUID, "state": enum("QUEUED", "RUNNING", "READY", "FAILED", "CANCELED", "EXPIRED"),
                      "createdAt": INSTANT, "expiresAt": nullable(INSTANT), "byteSize": nullable(INT),
                      "errorCode": nullable(enum("EXPORT_TOO_LARGE", "INTERNAL_ERROR"))},
                     description="errorCode is set when state is FAILED (D-14).")
S["DeletionDto"] = obj({"state": enum("REQUESTED", "PURGING", "CANCELED", "COMPLETED"), "graceEndsAt": INSTANT})
S["CommunityStatsDto"] = obj({
    "totalUsers": INT, "totalPosts": INT, "totalComments": INT, "totalLikes": INT, "totalFollows": INT,
    "averagePostsPerUser": NUM, "averageFollowersPerUser": NUM,
    "mostFrequentWord": obj({"word": nullable({"type": "string"}), "count": INT}),
    "computedAt": INSTANT,
}, description="D-12: community-level, eligible members and visible content, refreshed every STATS_REFRESH_SECONDS.")
S["ReportReceipt"] = obj({"reportId": UUID, "state": enum("PENDING", "IN_REVIEW")})
REPORT_REASON = enum("HARASSMENT", "SPAM", "HATE_OR_ABUSE", "INAPPROPRIATE_CONTENT", "IMPERSONATION", "OTHER")
S["ReportDto"] = obj({
    "id": UUID, "targetKind": enum("USER", "POST", "COMMENT"),
    "target": obj({"id": nullable(ID), "available": BOOL, "excerpt": nullable(text(280))}),
    "reason": REPORT_REASON, "explanation": nullable(text(500)),
    "state": enum("PENDING", "IN_REVIEW", "RESOLVED", "DISMISSED"),
    "reporter": nullable(obj({"id": nullable(ID), "username": nullable(text(30))})),
    "reviewer": nullable(obj({"label": text(60)})),
    "resolutionNote": nullable(text(300)), "createdAt": INSTANT, "updatedAt": INSTANT, "resolvedAt": nullable(INSTANT),
    "capabilities": obj({"canResolve": BOOL, "canDismiss": BOOL, "canHideTarget": BOOL, "canSuspendTarget": BOOL}),
}, description="Staff view. Reporter identity only where the moderation task needs it; never an email.")
S["AuditDto"] = obj({"id": UUID, "actor": obj({"label": text(60), "ref": nullable({"type": "string"})}),
                     "action": text(60), "targetKind": text(40), "targetRef": text(128), "reason": nullable(text(300)),
                     "reportId": nullable(UUID), "createdAt": INSTANT})
S["StaffAccountStatusDto"] = obj({"id": ID, "username": text(30), "displayName": text(60),
                                  "role": enum("MEMBER", "MODERATOR", "ADMIN"), "lifecycle": LIFECYCLE,
                                  "moderation": enum("CLEAR", "SUSPENDED"), "createdAt": INSTANT, "updatedAt": INSTANT})
FEATURE_KEYS = enum("REGISTRATION", "INVITES", "UPLOADS", "EXPORTS", "SEARCH", "NOTIFICATIONS_STREAM", "ANALYTICS")
S["FeatureKey"] = FEATURE_KEYS
S["FeatureControlDto"] = obj({"key": ref("FeatureKey"), "configuredEnabled": BOOL, "effectiveEnabled": BOOL,
                              "version": {"type": "integer", "minimum": 1}, "updatedAt": INSTANT, "reason": nullable({"type": "string"})})
S["InviteDto"] = obj({"id": UUID, "state": enum("AVAILABLE", "USED", "EXPIRED", "REVOKED"), "emailBound": BOOL,
                      "createdAt": INSTANT, "expiresAt": INSTANT})
S["InviteIssued"] = obj({"inviteId": UUID, "inviteUrl": nullable({"type": "string"}), "expiresAt": INSTANT},
                        description="inviteUrl is shown once; a retried request returns null.")
S["NotificationDto"] = obj({"id": UUID, "kind": enum("LIKE", "COMMENT", "FOLLOW"), "actor": ref("MemberSummary"),
                            "postId": nullable(ID), "commentId": nullable(ID), "occurredAt": INSTANT, "readAt": nullable(INSTANT)})
S["NotificationPreferences"] = obj({"likes": BOOL, "comments": BOOL, "follows": BOOL, "pauseAll": BOOL})
S["TrendDto"] = obj({
    "range": enum("7", "30", "90"), "timezone": text(64), "coverageStart": INSTANT, "demoDataset": BOOL,
    "definitions": {"type": "object", "additionalProperties": {"type": "string"}},
    "buckets": array(obj({"start": INSTANT, "values": {"type": "object", "additionalProperties": INT}})),
    "comparison": nullable({"type": "object", "additionalProperties": {"type": "number"}}),
})

def page_of(name):
    return obj({"items": array(ref(name), 50)})

# ---------------------------------------------------------------- operations
OPS = []

def op(method, path, op_id, summary, access, release="V1", tag=None, params=None, body=None, ok=None,
       errors=None, idem="natural", idem_note=None, rate=None, feature=None, csrf=None, content_type="application/json",
       envelope=True, notes=None):
    OPS.append(dict(method=method, path=path, id=op_id, summary=summary, access=access, release=release,
                    tag=tag, params=params or [], body=body, ok=ok, errors=errors or {}, idem=idem,
                    idem_note=idem_note, rate=rate, feature=feature, csrf=csrf, content_type=content_type,
                    envelope=envelope, notes=notes))

P_CURSOR = {"$ref": "#/components/parameters/Cursor"}
P_LIMIT = {"$ref": "#/components/parameters/Limit"}
P_ID = {"$ref": "#/components/parameters/RouteId"}
P_UUID = {"$ref": "#/components/parameters/RouteUuid"}
P_TARGET = {"name": "targetId", "in": "query", "required": True, "schema": ID}
P_POST = {"name": "postId", "in": "query", "required": True, "schema": ID}

# `repeat` declares the status a repeated request answers with (same body).
ok = lambda status, schema, desc="Success", repeat=None: (status, schema, desc, repeat)
def items(name):
    return page_of(name)

PASSWORD = {"type": "string", "minLength": 15, "maxLength": 1024,
            "description": "15-128 Unicode code points, 1,024 bytes at most; not trimmed; screened (D-08)."}
EMAIL = {"type": "string", "format": "email", "maxLength": 254}
CODE6 = {"type": "string", "pattern": "^[0-9]{6}$"}
TOKEN = {"type": "string", "minLength": 43, "maxLength": 43, "pattern": "^[A-Za-z0-9_-]{43}$", "description": "32 random bytes, base64url."}

# --- V1 authentication and account security
T = "Authentication"
op("post", "/api/auth/register", "register", "Create an account", "A", tag=T,
   body=obj({"username": {"type": "string", "pattern": "^[a-z0-9_]{3,30}$"}, "displayName": text(60, 1),
             "email": EMAIL, "password": PASSWORD, "inviteToken": TOKEN}, required=["username", "email", "password"]),
   ok=ok(202, obj({"accepted": {"const": True}}), "Accepted; a verification email is queued when eligible."),
   errors={400: ["VALIDATION_ERROR", "INVITE_INVALID"], 409: ["CONFLICT"], 429: ["RATE_LIMITED", "QUOTA_EXCEEDED"], 503: ["FEATURE_PAUSED"]},
   rate="auth.register.ip, auth.email.identity", feature="REGISTRATION",
   notes="An invitation is required only when the operator sets DEMO_INVITES_REQUIRED; a token that is sent must be valid (INVITE_INVALID). "
         "Handles starting with restored_ or legacy_ are reserved (D-11, D-24). CONFLICT only for a taken handle.")
op("post", "/api/auth/login", "login", "Check the password and start a challenge", "A", tag=T,
   body=obj({"email": EMAIL, "password": {"type": "string", "minLength": 1, "maxLength": 1024}}),
   ok=ok(200, ref("AuthView"), "CHALLENGE or RESTRICTED view; sets the challenge cookie."),
   errors={401: ["INVALID_CREDENTIALS"], 429: ["RATE_LIMITED"]}, rate="auth.password.account, auth.password.ip")
op("get", "/api/auth/me", "getAuthView", "Current authentication view", "A/C/M", tag=T,
   ok=ok(200, ref("AuthView")), errors={}, csrf=False)
op("post", "/api/auth/verify-email", "verifyEmail", "Confirm an email verification token", "A", tag=T,
   body=obj({"token": TOKEN}), ok=ok(200, obj({"verified": {"const": True}, "next": {"const": "LOGIN"}})),
   errors={400: ["TOKEN_INVALID"], 429: ["RATE_LIMITED"]}, rate="auth.token.ip")
op("post", "/api/auth/resend-verification", "resendVerification", "Request a new verification email", "A", tag=T,
   body=obj({"email": EMAIL}), ok=ok(202, obj({"accepted": {"const": True}}), "Always the same response."),
   errors={429: ["RATE_LIMITED"]}, rate="auth.email.identity, auth.email.ip")
op("post", "/api/auth/forgot-password", "forgotPassword", "Request a password reset email", "A", tag=T,
   body=obj({"email": EMAIL}), ok=ok(202, obj({"accepted": {"const": True}}), "Always the same response."),
   errors={429: ["RATE_LIMITED"]}, rate="auth.email.identity, auth.email.ip")
op("post", "/api/auth/reset-password", "resetPassword", "Set a new password with a reset token", "A", tag=T,
   body=obj({"token": TOKEN, "newPassword": PASSWORD}), ok=ok(200, obj({"reset": {"const": True}, "next": {"const": "LOGIN"}})),
   errors={400: ["TOKEN_INVALID", "VALIDATION_ERROR"], 429: ["RATE_LIMITED"]}, rate="auth.token.ip",
   notes="Revokes sessions and challenges, keeps MFA, cancels a pending factor recovery, journals CREDENTIALS_CHANGED.")
op("post", "/api/auth/reauth", "reauthenticate", "Start a fresh-authentication challenge", "M", tag=T,
   body=obj({"currentPassword": {"type": "string", "minLength": 1, "maxLength": 1024}}),
   ok=ok(200, ref("AuthView"), "MEMBER view with pendingReauth; sets a linked REAUTH challenge cookie."),
   errors={401: ["INVALID_CREDENTIALS"], 429: ["RATE_LIMITED"]}, rate="auth.password.account")
op("post", "/api/auth/mfa/enroll", "beginMfaEnrollment", "Start TOTP enrollment", "C(ENROLL_MFA) or F", tag=T,
   body=obj({}), ok=ok(201, obj({"enrollmentId": UUID, "provisioningUri": {"type": "string"}, "expiresAt": INSTANT})),
   errors={403: ["REAUTH_REQUIRED"]})
op("post", "/api/auth/mfa/confirm", "confirmMfaEnrollment", "Confirm TOTP enrollment", "C(ENROLL_MFA) or F", tag=T,
   body=obj({"enrollmentId": UUID, "code": CODE6}),
   ok=ok(200, obj({"auth": ref("AuthView"), "recoveryCodes": array({"type": "string"}, 8)}), "Recovery codes are shown once."),
   errors={400: ["TOKEN_INVALID"], 401: ["INVALID_CREDENTIALS"], 403: ["REAUTH_REQUIRED"], 429: ["RATE_LIMITED"]},
   rate="auth.factor.account", notes="Re-enrollment journals CREDENTIALS_CHANGED.")
op("post", "/api/auth/mfa/challenge", "verifyFactor", "Verify a TOTP code", "C", tag=T,
   body=obj({"code": CODE6}), ok=ok(200, ref("AuthView"), "Issues a member session or a verified restricted context."),
   errors={401: ["INVALID_CREDENTIALS", "SESSION_EXPIRED"], 429: ["RATE_LIMITED"]}, rate="auth.factor.account",
   notes="D-02: the fifth wrong code consumes the challenge (later calls get SESSION_EXPIRED). D-21: current step only. A success cancels a pending factor recovery.")
op("post", "/api/auth/mfa/recovery", "useRecoveryCode", "Verify a recovery code", "C", tag=T,
   body=obj({"recoveryCode": {"type": "string", "minLength": 10, "maxLength": 32}}), ok=ok(200, ref("AuthView")),
   errors={401: ["INVALID_CREDENTIALS", "SESSION_EXPIRED"], 429: ["RATE_LIMITED"]}, rate="auth.factor.account")
op("post", "/api/auth/mfa/lost", "startFactorRecovery", "Start lost-factor recovery (D-03)", "C(LOGIN_MFA)", tag=T,
   body=obj({}), ok=ok(202, obj({"accepted": {"const": True}, "notBefore": INSTANT}), "Repeat calls return the outstanding request."),
   errors={401: ["SESSION_EXPIRED"], 429: ["RATE_LIMITED"]}, rate="auth.mfa-lost.account")
op("post", "/api/auth/recover-factor", "completeFactorRecovery", "Complete lost-factor recovery (D-03)", "A + RECOVER_FACTOR token", tag=T,
   body=obj({"token": TOKEN, "password": {"type": "string", "minLength": 1, "maxLength": 1024}}),
   ok=ok(200, obj({"recovered": {"const": True}, "next": {"const": "LOGIN"}}), "MFA and sessions revoked; next sign-in enrolls a new factor."),
   errors={400: ["TOKEN_INVALID"], 401: ["INVALID_CREDENTIALS"], 409: ["CONFLICT"], 429: ["RATE_LIMITED"]},
   rate="auth.token.ip, auth.password.account", notes="CONFLICT before notBefore, with the date in the message.")
op("post", "/api/auth/change-password", "changePassword", "Change the password", "F", tag=T,
   body=obj({"currentPassword": {"type": "string", "minLength": 1, "maxLength": 1024}, "newPassword": PASSWORD}),
   ok=ok(200, ref("AuthView"), "Rotated session."), errors={400: ["VALIDATION_ERROR"], 401: ["INVALID_CREDENTIALS"], 403: ["REAUTH_REQUIRED"]},
   rate="auth.password.account")
op("get", "/api/auth/sessions", "listSessions", "List own sessions", "M", tag=T,
   ok=ok(200, items("SessionDto")), errors={}, csrf=False)
op("delete", "/api/auth/sessions/{id}", "revokeSession", "Revoke one own session", "F", tag=T, params=[P_UUID],
   ok=ok(200, obj({"revoked": {"const": True}})), errors={403: ["REAUTH_REQUIRED"], 404: ["NOT_FOUND"]})
op("post", "/api/auth/logout", "logout", "Sign out", "M/C/anonymous", tag=T, body=obj({}),
   ok=ok(200, obj({"loggedOut": {"const": True}})), errors={403: ["CSRF_INVALID"]},
   notes="With a session or challenge cookie the CSRF token is required; without one the call is a no-op.")
op("post", "/api/auth/logout-all", "logoutAll", "Sign out everywhere", "F", tag=T, body=obj({}),
   ok=ok(200, obj({"loggedOut": {"const": True}})), errors={403: ["REAUTH_REQUIRED"]})

# --- V1 privacy and lifecycle
T = "Account"
op("post", "/api/account/deactivate", "deactivateAccount", "Deactivate own account", "F", tag=T,
   body=obj({"confirm": {"const": "DEACTIVATE"}}), ok=ok(200, obj({"lifecycle": {"const": "DEACTIVATED"}})),
   errors={403: ["REAUTH_REQUIRED"], 409: ["CONFLICT"]}, notes="Journals ACCOUNT_STATE; revokes sessions.")
op("post", "/api/account/reactivate", "reactivateAccount", "Reactivate own account", "C(REACTIVATE, factor verified)", tag=T,
   body=obj({}), ok=ok(200, ref("AuthView")), errors={403: ["ACCOUNT_RESTRICTED"], 409: ["CONFLICT"]})
op("post", "/api/account/deletion", "requestDeletion", "Request account deletion", "P", tag=T,
   body=obj({"confirm": {"const": "DELETE"}}), ok=ok(202, ref("DeletionDto"), "Deletion requested.", repeat=(200, "A repeat returns the open request.")),
   errors={403: ["REAUTH_REQUIRED"], 409: ["CONFLICT"]}, notes="14-day grace; journals ACCOUNT_STATE.")
op("post", "/api/account/deletion/cancel", "cancelDeletion", "Cancel a pending deletion", "C(CANCEL_DELETION, factor verified)", tag=T,
   body=obj({}), ok=ok(200, obj({"lifecycle": LIFECYCLE})), errors={409: ["CONFLICT"]})
op("post", "/api/account/exports", "requestExport", "Request a data export", "P", tag=T, body=obj({}),
   ok=ok(202, ref("ExportDto"), "Export queued.", repeat=(200, "A repeat returns the outstanding export.")),
   errors={403: ["REAUTH_REQUIRED"], 429: ["RATE_LIMITED", "QUOTA_EXCEEDED"], 503: ["FEATURE_PAUSED"]},
   rate="export.member", feature="EXPORTS")
op("get", "/api/account/exports", "listExports", "List own exports", "M or verified restricted owner", tag=T,
   params=[P_CURSOR, P_LIMIT], ok=ok(200, items("ExportDto")), errors={}, csrf=False)
op("get", "/api/account/exports/{id}", "getExport", "Get one own export", "M or verified restricted owner", tag=T,
   params=[P_UUID], ok=ok(200, ref("ExportDto")), errors={404: ["NOT_FOUND"]}, csrf=False)
op("get", "/api/account/exports/{id}/download", "downloadExport", "Download a ready export (D-14)", "P", tag=T,
   params=[P_UUID], ok=ok(200, {"type": "string", "format": "binary"}, "ZIP archive, Content-Disposition attachment, no-store."),
   errors={403: ["REAUTH_REQUIRED"], 404: ["NOT_FOUND"], 409: ["OPERATION_PENDING", "EXPORT_TOO_LARGE"]}, csrf=False,
   content_type="application/zip", envelope=False)

# --- V1 core product and media
T = "Members"
op("get", "/api/users", "listMembers", "Search people or list suggestions", "M", tag=T,
   params=[{"name": "q", "in": "query", "schema": text(80)},
           {"name": "mode", "in": "query", "schema": {**enum("people", "suggested"), "default": "people"}}, P_CURSOR,
           {"name": "limit", "in": "query", "schema": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20},
            "description": "Suggestions default to 3 and cap at 10."}],
   ok=ok(200, items("MemberProfile")), errors={429: ["RATE_LIMITED"]}, rate="search.member", csrf=False)
op("get", "/api/users/{id}", "getMember", "Get a profile", "M", tag=T, params=[P_ID],
   ok=ok(200, {"oneOf": [ref("OwnProfile"), ref("MemberProfile")]}), errors={404: ["NOT_FOUND"]}, csrf=False)
op("put", "/api/users/{id}", "updateOwnProfile", "Update own profile", "M(owner)", tag=T, params=[P_ID],
   body=obj({"expectedUpdatedAt": INSTANT, "username": {"type": "string", "pattern": "^[a-z0-9_]{3,30}$"},
             "displayName": text(60, 1), "bio": text(200), "avatarAssetId": nullable(UUID)}, required=["expectedUpdatedAt"]),
   ok=ok(200, ref("OwnProfile")), errors={400: ["VALIDATION_ERROR"], 403: ["FORBIDDEN"], 404: ["NOT_FOUND"], 409: ["STALE_VERSION", "CONFLICT"]},
   idem="version", notes="At least one editable field. Journals PROFILE_CHANGED with field names only.")
for rel in ("followers", "following"):
    op("get", f"/api/users/{{id}}/{rel}", f"list{rel.capitalize()}", f"List a member's {rel}", "M", tag=T,
       params=[P_ID, P_CURSOR, P_LIMIT], ok=ok(200, items("MemberSummary")), errors={404: ["NOT_FOUND"]}, csrf=False)

T = "Posts"
op("get", "/api/posts", "listPosts", "List posts", "M", tag=T,
   params=[{"name": "scope", "in": "query", "required": True, "schema": enum("following", "profile", "latest"),
            "description": "latest is V2."},
           {"name": "authorId", "in": "query", "schema": ID, "description": "Required with scope=profile."},
           {"name": "media", "in": "query", "schema": enum("any", "only"), "description": "V2."}, P_CURSOR, P_LIMIT],
   ok=ok(200, items("PostDto")), errors={404: ["NOT_FOUND"]}, csrf=False)
op("post", "/api/posts", "createPost", "Create a post", "M", tag=T,
   body=obj({"content": text(280, 1), "imageAssetId": UUID, "imageAltText": text(300, 1)}, required=["content"]),
   ok=ok(201, ref("PostDto")), errors={400: ["VALIDATION_ERROR"], 409: ["IDEMPOTENCY_CONFLICT"], 429: ["RATE_LIMITED"]},
   idem="required", rate="post.create.member", notes="imageAssetId and imageAltText are given together or not at all.")
op("get", "/api/posts/{id}", "getPost", "Get a post", "M", tag=T, params=[P_ID], ok=ok(200, ref("PostDto")),
   errors={404: ["NOT_FOUND"]}, csrf=False)
op("delete", "/api/posts/{id}", "deletePost", "Delete own post", "M(owner)", tag=T, params=[P_ID],
   ok=ok(200, obj({"deleted": {"const": True}, "id": ID})), errors={403: ["FORBIDDEN"], 404: ["NOT_FOUND"]},
   idem="delete", notes="Journals CONTENT_STATE DELETED; the trigger releases the image (D-13).")
op("patch", "/api/posts/{id}", "editPost", "Edit own post", "M(owner)", release="V2", tag=T, params=[P_ID],
   body=obj({"expectedVersion": {"type": "integer", "minimum": 1}, "content": text(280, 1), "imageAssetId": nullable(UUID),
             "imageAltText": text(300, 1)}, required=["expectedVersion", "content"]),
   ok=ok(200, ref("PostDto")), errors={400: ["VALIDATION_ERROR"], 403: ["FORBIDDEN"], 404: ["NOT_FOUND"], 409: ["STALE_VERSION"]},
   idem="version", notes="Journals CONTENT_STATE EDITED with the new version.")
op("get", "/api/posts/{id}/comments", "listComments", "List a post's comments, oldest first", "M", tag=T,
   params=[P_ID, P_CURSOR, P_LIMIT], ok=ok(200, items("CommentDto")), errors={404: ["NOT_FOUND"]}, csrf=False)

T = "Comments"
op("post", "/api/comments", "createComment", "Reply to a post", "M", tag=T,
   body=obj({"postId": ID, "content": text(220, 1)}), ok=ok(201, ref("CommentDto")),
   errors={400: ["VALIDATION_ERROR"], 404: ["NOT_FOUND"], 409: ["IDEMPOTENCY_CONFLICT"], 429: ["RATE_LIMITED"]},
   idem="required", rate="comment.create.member")
op("delete", "/api/comments/{id}", "deleteComment", "Delete a comment (author or post owner)", "M", tag=T, params=[P_ID],
   ok=ok(200, obj({"deleted": {"const": True}, "id": ID})), errors={403: ["FORBIDDEN"], 404: ["NOT_FOUND"]},
   idem="delete", notes="Journals CONTENT_STATE DELETED.")

T = "Relationships"
for name, field, path in (("Like", "liked", "/api/likes"), ("Follow", "following", "/api/follows")):
    count_prop = {"likeCount": INT} if name == "Like" else {}
    key = "postId" if name == "Like" else "targetId"
    op("post", path, f"set{name}", f"{name} (desired state)", "M", tag=T,
       body=obj({key: ID}), ok=ok(200, obj({field: BOOL, **count_prop})),
       errors={404: ["NOT_FOUND"], 429: ["RATE_LIMITED"], 400: ["VALIDATION_ERROR"]}, rate="social.toggle.member")
    op("delete", path, f"clear{name}", f"Undo {name.lower()} (desired state)", "M", tag=T,
       params=[P_POST if name == "Like" else P_TARGET], ok=ok(200, obj({field: BOOL, **count_prop})),
       errors={404: ["NOT_FOUND"], 429: ["RATE_LIMITED"]}, rate="social.toggle.member")
for name, field, path in (("Block", "blocked", "/api/blocks"), ("Mute", "muted", "/api/mutes")):
    op("get", path, f"list{name}s", f"List own {name.lower()}s", "M", tag=T, params=[P_CURSOR, P_LIMIT],
       ok=ok(200, items("SafetyListItem")), errors={}, csrf=False)
    op("post", path, f"set{name}", f"{name} a member", "M", tag=T, body=obj({"targetId": ID}),
       ok=ok(200, obj({field: {"const": True}})), errors={400: ["VALIDATION_ERROR"], 404: ["NOT_FOUND"], 429: ["RATE_LIMITED"]},
       rate="social.toggle.member", notes="Blocks journal BLOCK_STATE and remove both follows." if name == "Block" else "Not journaled (D-11).")
    op("delete", path, f"clear{name}", f"Un{name.lower()} a member", "M", tag=T, params=[P_TARGET],
       ok=ok(200, obj({field: {"const": False}})), errors={404: ["NOT_FOUND"], 429: ["RATE_LIMITED"]},
       rate="social.toggle.member")

T = "Media"
op("post", "/api/uploads", "uploadImage", "Upload an image for staging", "M", tag=T,
   body={"type": "object", "properties": {"purpose": enum("AVATAR", "POST"), "file": {"type": "string", "format": "binary"}},
         "required": ["purpose", "file"], "additionalProperties": False},
   content_type="multipart/form-data",
   ok=ok(201, ref("StagedAssetDto")),
   errors={400: ["VALIDATION_ERROR"], 409: ["IDEMPOTENCY_CONFLICT"], 413: ["PAYLOAD_TOO_LARGE"], 415: ["UNSUPPORTED_MEDIA"],
           429: ["RATE_LIMITED", "QUOTA_EXCEEDED"], 503: ["FEATURE_PAUSED"]},
   idem="required", rate="upload.member", feature="UPLOADS", notes="Avatar 2 MiB, post image 5 MiB, 20 megapixels (MINGROVE 6.3).")
op("get", "/api/media/{id}", "getMedia", "Fetch an authorized image variant", "M(asset visibility)", tag=T,
   params=[P_UUID, {"name": "variant", "in": "query", "schema": {**enum("small", "large"), "default": "small"}},
           {"name": "If-None-Match", "in": "header", "schema": {"type": "string"}}],
   ok=ok(200, {"type": "string", "format": "binary"}, "image/webp; Cache-Control private, max-age=300, must-revalidate; strong ETag (D-16). 304 when unchanged."),
   errors={404: ["NOT_FOUND"]}, csrf=False, content_type="image/webp", envelope=False)

T = "Statistics"
op("get", "/api/stats", "getCommunityStats", "Community statistics (D-12)", "M", tag=T,
   ok=ok(200, ref("CommunityStatsDto")), errors={}, csrf=False)

# --- V1 safety and administration
T = "Reports"
op("post", "/api/reports", "createReport", "Report a member, post or comment", "M", tag=T,
   body=obj({"targetKind": enum("USER", "POST", "COMMENT"), "targetId": ID, "reason": REPORT_REASON,
             "explanation": text(500), "blockTarget": BOOL}, required=["targetKind", "targetId", "reason"]),
   ok=ok(201, ref("ReportReceipt"), "Report accepted.", repeat=(200, "A repeat while the report is open returns it.")),
   errors={400: ["VALIDATION_ERROR"], 404: ["NOT_FOUND"], 429: ["RATE_LIMITED"]}, rate="report.member",
   notes="blockTarget applies the block in the same transaction (journal BLOCK_STATE).")
T = "Administration"
op("get", "/api/admin/reports", "listReports", "Report queue", "S", tag=T,
   params=[{"name": "state", "in": "query", "schema": enum("PENDING", "IN_REVIEW", "RESOLVED", "DISMISSED")},
           {"name": "targetKind", "in": "query", "schema": enum("USER", "POST", "COMMENT"), "description": "V2 filter."},
           {"name": "reason", "in": "query", "schema": REPORT_REASON, "description": "V2 filter."}, P_CURSOR, P_LIMIT],
   ok=ok(200, items("ReportDto")), errors={403: ["FORBIDDEN"]}, csrf=False)
op("get", "/api/admin/reports/{id}", "getReport", "Report detail", "S", tag=T, params=[P_UUID],
   ok=ok(200, ref("ReportDto")), errors={403: ["FORBIDDEN"], 404: ["NOT_FOUND"]}, csrf=False)
op("patch", "/api/admin/reports/{id}", "reviewReport", "Resolve, dismiss or (V2) take a report", "S(fresh)", tag=T, params=[P_UUID],
   body={"type": "object", "additionalProperties": False, "required": ["state", "expectedUpdatedAt"],
         "properties": {"state": enum("IN_REVIEW", "RESOLVED", "DISMISSED"), "resolutionNote": text(300), "expectedUpdatedAt": INSTANT},
         "oneOf": [{"required": ["state"], "properties": {"state": {"const": "IN_REVIEW"}}},
                   {"required": ["state", "resolutionNote"], "properties": {"state": enum("RESOLVED", "DISMISSED"), "resolutionNote": text(300, 1)}}]},
   ok=ok(200, ref("ReportDto")), errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 404: ["NOT_FOUND"], 409: ["STALE_VERSION"]},
   idem="version", notes="IN_REVIEW (assign to self) is V2. Resolving or dismissing needs a resolutionNote that says why; it is kept with the report and in the audit log (D-37).")
op("get", "/api/admin/users", "searchAccounts", "Search accounts by handle or display name (D-15)", "S", tag=T,
   params=[{"name": "q", "in": "query", "required": True, "schema": text(80, 2)}, P_CURSOR, P_LIMIT],
   ok=ok(200, items("StaffAccountStatusDto")), errors={403: ["FORBIDDEN"], 429: ["RATE_LIMITED"]}, csrf=False,
   rate="admin.search.member", notes="Each call writes an ACCOUNT_LOOKUP audit row with the result count, not the query text.")
op("get", "/api/admin/users/{id}", "getAccountStatus", "Account status for staff", "S", tag=T, params=[P_ID],
   ok=ok(200, ref("StaffAccountStatusDto")), errors={403: ["FORBIDDEN"], 404: ["NOT_FOUND"]}, csrf=False)
op("patch", "/api/admin/users/{id}", "changeAccountStatus", "Suspend, unsuspend or change role", "S/D(fresh)", tag=T, params=[P_ID],
   body={"type": "object", "additionalProperties": False, "required": ["reason", "expectedUpdatedAt"],
         "properties": {"moderation": enum("CLEAR", "SUSPENDED"), "role": enum("MEMBER", "MODERATOR", "ADMIN"),
                        "reason": text(300, 1), "expectedUpdatedAt": INSTANT},
         "oneOf": [{"required": ["moderation"], "properties": {"role": False}}, {"required": ["role"], "properties": {"moderation": False}}]},
   ok=ok(200, ref("StaffAccountStatusDto")), errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 404: ["NOT_FOUND"], 409: ["STALE_VERSION", "CONFLICT"]},
   idem="version", notes="Role changes are administrator-only; the last active administrator cannot be removed. Journals ACCOUNT_STATE.")
op("post", "/api/admin/moderation/actions", "moderateContent", "Hide or restore a post or comment", "S(fresh)", tag=T,
   body=obj({"targetKind": enum("POST", "COMMENT"), "targetId": ID, "action": enum("HIDE", "RESTORE"), "reason": text(300, 1),
             "reportId": UUID}, required=["targetKind", "targetId", "action", "reason"]),
   ok=ok(200, obj({"actionId": UUID, "moderation": enum("VISIBLE", "HIDDEN")})),
   errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 404: ["NOT_FOUND"], 409: ["IDEMPOTENCY_CONFLICT"]}, idem="required",
   notes="Journals CONTENT_STATE with the audit action ID.")
op("get", "/api/admin/audit", "listAudit", "Audit log", "D", tag=T,
   params=[{"name": "action", "in": "query", "schema": text(60)}, {"name": "targetKind", "in": "query", "schema": text(40)},
           P_CURSOR, P_LIMIT], ok=ok(200, items("AuditDto")), errors={403: ["FORBIDDEN"]}, csrf=False)
op("get", "/api/admin/invites", "listInvites", "List invitations", "D", tag=T,
   params=[{"name": "state", "in": "query", "schema": enum("AVAILABLE", "USED", "EXPIRED", "REVOKED")}, P_CURSOR, P_LIMIT],
   ok=ok(200, items("InviteDto")), errors={403: ["FORBIDDEN"]}, csrf=False)
op("post", "/api/admin/invites", "issueInvite", "Issue an invitation", "D(fresh)", tag=T,
   body=obj({"intendedEmail": EMAIL}, required=[]), ok=ok(201, ref("InviteIssued")),
   errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 409: ["IDEMPOTENCY_CONFLICT"], 429: ["QUOTA_EXCEEDED"], 503: ["FEATURE_PAUSED"]},
   idem="required", feature="INVITES", rate="admin.invite.member")
op("delete", "/api/admin/invites/{id}", "revokeInvite", "Revoke an invitation", "D(fresh)", tag=T, params=[P_UUID],
   ok=ok(200, obj({"revoked": {"const": True}})), errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 404: ["NOT_FOUND"]})
op("get", "/api/admin/controls", "listFeatureControls", "Feature controls (D-22)", "D", tag=T,
   ok=ok(200, items("FeatureControlDto")), errors={403: ["FORBIDDEN"]}, csrf=False)
op("patch", "/api/admin/controls", "changeFeatureControl", "Enable or pause a feature", "D(fresh)", tag=T,
   body=obj({"key": ref("FeatureKey"), "enabled": BOOL, "expectedVersion": {"type": "integer", "minimum": 1}, "reason": text(300, 1)}),
   ok=ok(200, ref("FeatureControlDto")), errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 409: ["STALE_VERSION"]}, idem="version")
op("post", "/api/admin/sessions/revoke", "revokeSessionsAsAdmin", "Revoke one member's or all sessions", "D(fresh)", tag=T,
   body={"type": "object", "additionalProperties": False, "required": ["reason"],
         "properties": {"userId": ID, "all": {"const": True}, "reason": text(300, 1)},
         "oneOf": [{"required": ["userId"], "properties": {"all": False}}, {"required": ["all"], "properties": {"userId": False}}]},
   ok=ok(200, obj({"revokedCount": INT})), errors={403: ["FORBIDDEN", "REAUTH_REQUIRED"], 404: ["NOT_FOUND"]})

T = "Health"
op("get", "/api/health/live", "live", "Liveness", "Infrastructure", tag=T, ok=ok(200, obj({"status": {"const": "live"}})),
   errors={}, csrf=False, envelope=False)
op("get", "/api/health/ready", "ready", "Readiness", "Infrastructure", tag=T, ok=ok(200, obj({"status": {"const": "ready"}})),
   errors={503: ["SERVICE_UNAVAILABLE"]}, csrf=False, envelope=False)

# --- V2 advanced product
T = "V2"
op("get", "/api/search", "search", "Search people or posts", "M", release="V2", tag=T,
   params=[{"name": "q", "in": "query", "required": True, "schema": text(80, 1)},
           {"name": "type", "in": "query", "required": True, "schema": enum("people", "posts")}, P_CURSOR, P_LIMIT],
   ok=ok(200, {"anyOf": [items("MemberProfile"), items("PostDto")], "description": "MemberProfile items for type=people, PostDto items for type=posts (an empty page matches both)."}), errors={429: ["RATE_LIMITED"], 503: ["FEATURE_PAUSED"]},
   csrf=False, rate="search.member", feature="SEARCH")
op("get", "/api/bookmarks", "listBookmarks", "Saved posts", "M", release="V2", tag=T, params=[P_CURSOR, P_LIMIT],
   ok=ok(200, items("PostDto")), errors={}, csrf=False)
op("post", "/api/bookmarks", "saveBookmark", "Save a post", "M", release="V2", tag=T, body=obj({"postId": ID}),
   ok=ok(200, obj({"saved": {"const": True}})), errors={404: ["NOT_FOUND"], 429: ["RATE_LIMITED"]}, rate="social.toggle.member")
op("delete", "/api/bookmarks", "removeBookmark", "Remove a saved post", "M", release="V2", tag=T, params=[P_POST],
   ok=ok(200, obj({"saved": {"const": False}})), errors={404: ["NOT_FOUND"]}, rate="social.toggle.member")
op("get", "/api/notifications", "listNotifications", "Notification inbox", "M", release="V2", tag=T,
   params=[{"name": "filter", "in": "query", "schema": {**enum("all", "unread"), "default": "all"}}, P_CURSOR, P_LIMIT],
   ok=ok(200, obj({"items": array(ref("NotificationDto"), 50), "unreadCount": INT})), errors={}, csrf=False)
op("patch", "/api/notifications/{id}/read", "markNotificationRead", "Mark one notification read", "M", release="V2", tag=T,
   params=[P_UUID], body=obj({}), ok=ok(200, obj({"read": {"const": True}, "unreadCount": INT})), errors={404: ["NOT_FOUND"]})
op("post", "/api/notifications/read-all", "markAllNotificationsRead", "Mark all notifications read", "M", release="V2", tag=T,
   body=obj({}), ok=ok(200, obj({"read": {"const": True}, "unreadCount": INT})), errors={})
op("get", "/api/notifications/stream", "notificationStream", "Inbox change stream (SSE)", "M", release="V2", tag=T,
   ok=ok(200, {"type": "string"}, "text/event-stream; event inbox.changed with no member content; heartbeat every 15 s."),
   errors={429: ["RATE_LIMITED"], 503: ["FEATURE_PAUSED"]}, csrf=False, content_type="text/event-stream", envelope=False,
   feature="NOTIFICATIONS_STREAM", notes="At most 3 streams per member per container and 150 per container (D-23).")
op("get", "/api/account/notification-preferences", "getNotificationPreferences", "Notification preferences", "M", release="V2", tag=T,
   ok=ok(200, ref("NotificationPreferences")), errors={}, csrf=False)
op("patch", "/api/account/notification-preferences", "updateNotificationPreferences", "Change notification preferences", "M",
   release="V2", tag=T, body=obj({"likes": BOOL, "comments": BOOL, "follows": BOOL, "pauseAll": BOOL}, required=[]),
   ok=ok(200, ref("NotificationPreferences")), errors={400: ["VALIDATION_ERROR"]})
for path, op_id, access in (("/api/analytics/me", "getOwnAnalytics", "M"), ("/api/admin/analytics", "getOperationalAnalytics", "D")):
    op("get", path, op_id, "Activity trends", access, release="V2", tag=T,
       params=[{"name": "range", "in": "query", "required": True, "schema": enum("7", "30", "90")},
               {"name": "timezone", "in": "query", "schema": {"type": "string", "maxLength": 64, "default": "UTC"}}],
       ok=ok(200, ref("TrendDto")), errors={403: ["FORBIDDEN"], 503: ["FEATURE_PAUSED"]}, csrf=False, feature="ANALYTICS")

TAG_DESCRIPTIONS = {
    "Authentication": "Registration, sign-in, MFA, recovery and sessions (MINGROVE 4 and 6.1).",
    "Account": "Own lifecycle, deletion and exports (MINGROVE 6.6).",
    "Members": "Profiles, people search and relationship lists (MINGROVE 6.2).",
    "Posts": "Feed, posts and V2 editing (MINGROVE 6.2).",
    "Comments": "Replies (MINGROVE 6.2).",
    "Relationships": "Likes, follows, blocks and mutes (MINGROVE 6.2 and 6.4).",
    "Media": "Uploads and authorized image delivery (MINGROVE 6.3).",
    "Statistics": "The eight community metrics (MINGROVE 6.9).",
    "Reports": "Member reports (MINGROVE 6.4).",
    "Administration": "Staff and administrator operations (MINGROVE 4 and 6.4).",
    "Health": "Infrastructure probes without the response envelope.",
    "V2": "V2.0 search, bookmarks, notifications and analytics.",
}

# ---------------------------------------------------------------- assembly
COMMON_MEMBER_ERRORS = {401: ["AUTH_REQUIRED", "SESSION_EXPIRED"], 403: ["ACCOUNT_RESTRICTED"], 429: ["RATE_LIMITED"],
                        500: ["INTERNAL_ERROR"], 503: ["SERVICE_UNAVAILABLE"]}

def merged_errors(entry):
    errors = {}
    access = entry["access"]
    protected = access not in ("A", "Infrastructure", "A/C/M", "M/C/anonymous") and not access.startswith("A ")
    is_mutation = entry["method"] in ("post", "put", "patch", "delete")
    base = dict(COMMON_MEMBER_ERRORS) if protected else {500: ["INTERNAL_ERROR"], 503: ["SERVICE_UNAVAILABLE"]}
    for status, codes in base.items():
        errors.setdefault(status, []).extend(codes)
    if protected and is_mutation and entry["csrf"] is not False:
        errors.setdefault(403, []).append("CSRF_INVALID")
    # Any request can be malformed (query, path, headers or body), so every
    # application operation can answer VALIDATION_ERROR; a body can also be too
    # large or of the wrong type (implementation finding, design revision 3).
    if access != "Infrastructure":
        errors.setdefault(400, []).append("VALIDATION_ERROR")
    if entry["body"] is not None:
        errors.setdefault(413, []).append("PAYLOAD_TOO_LARGE")
        errors.setdefault(415, []).append("UNSUPPORTED_MEDIA")
    for status, codes in entry["errors"].items():
        errors.setdefault(status, []).extend(codes)
    return {status: sorted(set(codes)) for status, codes in sorted(errors.items())}

IDEM_TEXT = {
    "required": "Idempotency-Key header required; receipts kept 24 hours (D-20).",
    "natural": "Idempotent by state; no key (D-20).",
    "version": "Optimistic concurrency stamp; a replay after success returns STALE_VERSION and the client reloads (D-20).",
    "delete": "A repeated delete returns 404, which the client treats as done (D-20).",
}

paths = {}
for entry in OPS:
    operation = {"operationId": entry["id"], "summary": entry["summary"], "tags": [entry["tag"]],
                 "x-release": entry["release"], "x-access": entry["access"]}
    is_mutation = entry["method"] in ("post", "put", "patch", "delete")
    csrf = entry["csrf"] if entry["csrf"] is not None else is_mutation
    operation["x-csrf"] = bool(csrf) and entry["access"] not in ("A",) and not entry["access"].startswith("A ")
    if entry["access"] == "A" or entry["access"].startswith("A "):
        operation["x-preauth-origin-check"] = is_mutation
    operation["x-idempotency"] = IDEM_TEXT[entry["idem"]] if is_mutation else "Read only."
    if entry["rate"]:
        operation["x-rate-limit"] = entry["rate"]
    if entry["feature"]:
        operation["x-feature"] = entry["feature"]
    if entry["notes"]:
        operation["description"] = entry["notes"]
    params = list(entry["params"])
    if entry["idem"] == "required":
        params.append({"$ref": "#/components/parameters/IdempotencyKey"})
    if params:
        operation["parameters"] = params
    if entry["body"] is not None:
        operation["requestBody"] = {"required": True, "content": {
            (entry["content_type"] if entry["content_type"] == "multipart/form-data" else "application/json"): {"schema": entry["body"]}}}
    status, schema, desc, repeat = entry["ok"]
    if entry["envelope"]:
        content_type = "application/json"
        body_schema = {"type": "object", "additionalProperties": False, "required": ["data", "meta"],
                       "properties": {"data": schema, "meta": ref("Meta")}}
    else:
        content_type = entry["content_type"] if entry["content_type"] not in ("multipart/form-data",) else "application/json"
        body_schema = schema
    responses = {str(status): {"description": desc, "content": {content_type: {"schema": body_schema}}}}
    if repeat:
        responses[str(repeat[0])] = {"description": repeat[1], "content": {content_type: {"schema": body_schema}}}
    if entry["id"] == "getMedia":
        responses["304"] = {"description": "Not modified (ETag matched after authorization)."}
    for err_status, codes in merged_errors(entry).items():
        responses[str(err_status)] = {"description": ", ".join(codes),
                                      "content": {"application/json": {"schema": ref("ErrorEnvelope")}},
                                      "x-error-codes": codes}
    operation["responses"] = responses
    security = []
    access = entry["access"]
    if access in ("A", "Infrastructure") or access.startswith("A "):
        security = [{}]
    elif access.startswith("C"):
        security = [{"challengeCookie": [], "csrfHeader": []}] if operation["x-csrf"] else [{"challengeCookie": []}]
    elif "C(" in access:
        security = [{"challengeCookie": [], "csrfHeader": []}, {"memberSession": [], "csrfHeader": []}]
    elif access.startswith("A/C/M") or access.startswith("M/C"):
        security = [{}, {"challengeCookie": []}, {"memberSession": []}]
    else:
        security = [{"memberSession": [], "csrfHeader": []}] if operation["x-csrf"] else [{"memberSession": []}]
    if "or verified restricted owner" in access:
        security.append({"challengeCookie": []})
    if access.startswith("C(") and " or F" in access:
        security = [{"challengeCookie": [], "csrfHeader": []}, {"memberSession": [], "csrfHeader": []}]
    operation["security"] = security
    paths.setdefault(entry["path"], {})[entry["method"]] = operation

spec = {
    "openapi": "3.1.0",
    "info": {
        "title": "Mingrove API",
        "version": "1.0.0-design.5",
        "summary": "V1.0 and V2.0 HTTP contract for Mingrove.",
        "description": (
            "Generated by design/api/build_openapi.py from the contract in MINGROVE_DETAILED_DESIGN.md section 5 and the "
            "decisions in design/DECISIONS.md. Successful JSON responses use the envelope {data, meta}; errors use "
            "ErrorEnvelope. x-access uses the access codes of MINGROVE section 5 (A visitor, C restricted challenge, "
            "M member, F member authenticated within 5 minutes, P privacy context with password and second factor, "
            "S staff capability, D administrator). x-release marks V1 or V2 operations. Every mutation with x-csrf true "
            "needs the X-CSRF-Token header bound to the session or challenge; pre-authentication mutations "
            "(x-preauth-origin-check) need a trusted Origin and the X-Requested-With: mingrove header. Lists return at "
            "most `limit` items and meta.nextCursor; each page applies current visibility, so clients deduplicate by ID."
        ),
    },
    "servers": [{"url": "/", "description": "Same origin as the web application."}],
    "tags": [{"name": name, "description": TAG_DESCRIPTIONS[name]} for name in dict.fromkeys(entry["tag"] for entry in OPS)],
    "paths": paths,
    "components": {
        "schemas": S,
        "parameters": {
            "Cursor": {"name": "cursor", "in": "query", "schema": ref("Cursor")},
            "Limit": {"name": "limit", "in": "query", "schema": {"type": "integer", "minimum": 1, "maximum": 50, "default": 20}},
            "RouteId": {"name": "id", "in": "path", "required": True, "schema": ID},
            "RouteUuid": {"name": "id", "in": "path", "required": True, "schema": UUID},
            "IdempotencyKey": {"name": "Idempotency-Key", "in": "header", "required": True, "schema": UUID,
                               "description": "One UUID per logical submission; reused on retry (D-20)."},
        },
        "securitySchemes": {
            "memberSession": {"type": "apiKey", "in": "cookie", "name": "__Host-mg-session",
                              "description": "Opaque member session; HttpOnly, Secure, SameSite=Lax (D-05 lifetimes)."},
            "challengeCookie": {"type": "apiKey", "in": "cookie", "name": "__Host-mg-challenge",
                                "description": "Restricted pre-authentication or privacy challenge."},
            "csrfHeader": {"type": "apiKey", "in": "header", "name": "X-CSRF-Token",
                           "description": "HMAC-derived token returned by GET /api/auth/me."},
        },
    },
    "x-user-messages": {code: message for code, (_, message) in ERROR_CODES.items()},
    "x-error-status": {code: status for code, (status, _) in ERROR_CODES.items()},
}

class NoAliasDumper(yaml.SafeDumper):
    def ignore_aliases(self, data):
        return True

out = HERE / "openapi.yaml"
header = "# Generated by design/api/build_openapi.py. Do not edit by hand; change the script and regenerate.\n"
out.write_text(header + yaml.dump(spec, Dumper=NoAliasDumper, sort_keys=False, allow_unicode=True, width=120))
v1 = sum(1 for entry in OPS if entry["release"] == "V1")
print(f"wrote {out} with {len(OPS)} operations ({v1} V1, {len(OPS) - v1} V2) on {len(paths)} paths")

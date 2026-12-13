import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import {
  registerSchema,
  verifyCodeSchema,
  resendOtpSchema,
  loginSchema,
  totpVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from './modules/auth/auth.dto.js';
import { updateProfileSchema, deleteAccountSchema } from './modules/users/users.dto.js';
import {
  inviteGuardianSchema, respondInvitationSchema, activateMemorialSchema, cancelMemorialSchema,
  ownerIdParam as gOwnerIdParam, invitationIdParam,
} from './modules/guardians/guardians.dto.js';
import {
  initUploadSchema, finalizeUploadSchema, writtenMemorySchema, createFolderSchema, itemIdParam,
} from './modules/vault/vault.dto.js';
import { updateCapsuleSchema, capsuleIdParam } from './modules/capsules/capsules.dto.js';
import {
  updateCapsuleScheduleSchema, addCapsuleContactsSchema, setCapsuleGuardianSchema, capsuleContactParam,
} from './modules/capsules/capsules.dto.js';
import {
  createPageSchema, updatePageSchema, invitePageSchema, acceptPageInviteSchema,
  guestbookSchema, storySchema, timelineSchema, moderationDecisionSchema,
  initPhotoSchema, pageIdParam, entryParam, photoParam,
} from './modules/memorial/memorial.dto.js';
import { generateEulogySchema, reviseEulogySchema, eulogyIdParam } from './modules/eulogy/eulogy.dto.js';
import { askAiPromptSchema } from './modules/ai-prompt/ai-prompt.dto.js';
import { createImageAgingJobSchema, imageAgingJobIdParam } from './modules/image-aging/image-aging.dto.js';
import {
  deletePageSchema, suspendUserSchema, manualReleaseSchema, overrideActivationSchema,
  auditQuerySchema, userIdParam, pageIdParam as adminPageIdParam, capsuleIdParam as adminCapsuleIdParam, ownerIdParam as adminOwnerIdParam,
} from './modules/admin/admin.dto.js';
import {
  presignSchema, deleteFileSchema, signedUrlQuerySchema,
} from './modules/uploads/uploads.dto.js';
import {
  createMemorySchema, updateMemorySchema, listMemoriesQuerySchema, memoryIdParam,
} from './modules/memories/memories.dto.js';
import {
  createRecordingSchema, updateRecordingSchema, listRecordingsQuerySchema, recordingIdParam,
} from './modules/recordings/recordings.dto.js';
import {
  registerDeviceTokenSchema, removeDeviceTokenSchema,
  listNotificationsQuerySchema, patchNotificationSchema,
} from './modules/notifications/notifications.dto.js';
import {
  checkEmailSchema, createContactSchema, listContactsQuerySchema, contactIdParam,
} from './modules/contacts/contacts.dto.js';
import {
  createGroupSchema, updateGroupSchema,
  addParticipantsSchema, updateParticipantRoleSchema, transferOwnershipSchema,
  searchContactsForGroupSchema,
  listMyGroupsQuerySchema, listGroupMediaQuerySchema,
  groupIdParam, groupParticipantParam,
} from './modules/groups/groups.dto.js';
import {
  createGuardianSchema, guardianIdParam,
} from './modules/guardians/guardians.contact.dto.js';
import {
  createScheduledMessageSchema, updateScheduledMessageSchema,
  listScheduledMessagesQuerySchema, scheduledMessageIdParam,
} from './modules/scheduled-messages/scheduled-messages.dto.js';
import {
  shareContentSchema, listReceivedSharesQuerySchema, listContentSharesQuerySchema,
  memoryIdParam as shareMemoryIdParam, recordingIdParam as shareRecordingIdParam,
  shareIdParam,
} from './modules/shares/shares.dto.js';

extendZodWithOpenApi(z);

const registry = new OpenAPIRegistry();

const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description:
    'Access token from /auth/login or /auth/oauth/*. Each authenticated response returns a refreshed token in the x-refresh-token header; the session expires after 60 minutes of inactivity.',
});
const secured = [{ [bearerAuth.name]: [] as string[] }];

const ErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.any().optional(),
  }),
});

const J = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const errs = (...codes: number[]) =>
  Object.fromEntries(
    codes.map((c) => [
      String(c),
      {
        400: { description: 'Validation / bad request', ...J(ErrorSchema) },
        401: { description: 'Unauthorized — token missing, invalid, or session expired', ...J(ErrorSchema) },
        402: { description: 'Quota exceeded — storage or plan limit reached', ...J(ErrorSchema) },
        403: { description: 'Forbidden', ...J(ErrorSchema) },
        404: { description: 'Not found', ...J(ErrorSchema) },
        409: { description: 'Conflict', ...J(ErrorSchema) },
        413: { description: 'Payload too large', ...J(ErrorSchema) },
        429: { description: 'Too many requests — cooldown active', ...J(ErrorSchema) },
      }[c],
    ]),
  );

const Obj = z.object({}).openapi({ description: 'Resource object' });
const ObjList = z.array(z.object({})).openapi({ description: 'List of resource objects' });
const NoContent = { description: 'Success (no content)' };

// ── Auth ──────────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/auth/register', tags: ['Auth'], summary: 'Register with email + password',
  request: { body: J(registerSchema) },
  responses: { 201: { description: 'Account created; verification email sent', ...J(z.object({ userId: z.string(), message: z.string() })) }, ...errs(400, 409) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/verify-email', tags: ['Auth'], summary: 'Verify a 6-digit OTP (signup email or password reset)',
  description:
    'Shared verification step for both flows, selected via `purpose`: ' +
    '`VERIFY_EMAIL` marks the account\'s email verified; `PASSWORD_RESET` marks the reset ticket verified so /auth/reset-password can consume it within 15 minutes.' +
    '\n\n**Dev only:** the code `123456` is also accepted when `NODE_ENV !== "production"`.',
  request: { body: J(verifyCodeSchema) },
  responses: { 200: { description: 'OTP accepted', ...J(z.object({ message: z.string() })) }, ...errs(400) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/resend-otp', tags: ['Auth'], summary: 'Resend the signup verification OTP',
  description:
    'Re-issues a fresh 6-digit verification code to the given email and invalidates the previous one. Silently no-ops if the email is unknown or already verified, to avoid account enumeration. 60-second cooldown between requests.' +
    '\n\n**Dev only:** the code `123456` continues to be accepted at /auth/verify-email when `NODE_ENV !== "production"`.',
  request: { body: J(resendOtpSchema) },
  responses: { 200: { description: 'Generic acknowledgement', ...J(z.object({ message: z.string() })) }, ...errs(400, 429) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/forgot-password', tags: ['Auth'], summary: 'Request a password-reset OTP',
  description:
    'Sends a 6-digit reset code to the email if the account exists and has a password (OAuth-only accounts cannot reset). Always returns the same generic message to avoid account enumeration. Call again (after the 60s cooldown) to re-issue a fresh code. Follow with /auth/verify-email (purpose: PASSWORD_RESET), then /auth/reset-password.',
  request: { body: J(forgotPasswordSchema) },
  responses: { 200: { description: 'Generic acknowledgement', ...J(z.object({ message: z.string() })) }, ...errs(400, 429) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/reset-password', tags: ['Auth'], summary: 'Set a new password after a verified reset code',
  description:
    'Requires a ticket already verified via /auth/verify-email (purpose: PASSWORD_RESET) within the last 15 minutes. Updates the password and revokes every live session for the account as a defence-in-depth measure.',
  request: { body: J(resetPasswordSchema) },
  responses: { 200: { description: 'Password reset', ...J(z.object({ message: z.string() })) }, ...errs(400) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/login', tags: ['Auth'], summary: 'Login (password + optional TOTP)',
  description: 'Returns a JWT access token. If TOTP is enabled and no code is supplied, responds 401 with code TOTP_REQUIRED.',
  request: { body: J(loginSchema) },
  responses: { 200: { description: 'Authenticated', ...J(z.object({ accessToken: z.string(), expiresInMinutes: z.number(), user: Obj })) }, ...errs(401, 403) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/oauth/google', tags: ['Auth'], summary: 'Sign in with a Google ID token',
  request: { body: J(z.object({ idToken: z.string() })) },
  responses: { 200: { description: 'Authenticated', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/oauth/apple', tags: ['Auth'], summary: 'Sign in with an Apple ID token',
  description:
    'Verifies the identity token from ASAuthorizationAppleIDCredential. `fullName` and ' +
    '`authorizationCode` are optional and Apple-only: `fullName` is the display name Apple ' +
    'hands the client on the FIRST authorization only (there is no way to retrieve it later, ' +
    'so send it on that first call); `authorizationCode` is exchanged server-side for a ' +
    "refresh token so this sign-in can be revoked with Apple if the user later deletes their " +
    'account. Login succeeds with just `idToken` either way.',
  request: {
    body: J(
      z.object({
        idToken: z.string(),
        fullName: z.string().optional(),
        authorizationCode: z.string().optional(),
      }),
    ),
  },
  responses: { 200: { description: 'Authenticated', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/logout', tags: ['Auth'], summary: 'Revoke the current session', security: secured,
  responses: { 200: { description: 'Logged out', ...J(z.object({ message: z.string() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/totp/enroll', tags: ['Auth'], summary: 'Begin TOTP (Google Authenticator) enrollment', security: secured,
  responses: { 200: { description: 'otpauth URI + QR data URL', ...J(z.object({ otpauthUrl: z.string(), qrDataUrl: z.string() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/auth/totp/confirm', tags: ['Auth'], summary: 'Confirm and enable TOTP', security: secured,
  request: { body: J(totpVerifySchema) },
  responses: { 200: { description: 'TOTP enabled', ...J(z.object({ message: z.string() })) }, ...errs(400, 401) },
});

// ── Users ─────────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/users/me', tags: ['Users'], summary: 'Current user (plan, storage, ads flag)', security: secured,
  description: 'Includes `avatar` ({ fileKey, contentType, fileUrl }; `fileUrl` is a signed URL valid for 1 hour; `null` when the user has no profile photo) alongside the raw `avatarKey`. Also includes `daysSinceLastVoiceRecording`: whole calendar days (in the user\'s profile timezone) since their most recent non-deleted voice recording — 0 = today, 1 = yesterday, 2 = day before yesterday. `null` if they have never recorded one. Also includes `stats` for the home-screen Your Legacy cards: `memoriesStored` (non-deleted memories, same set as GET /memories), `messagesScheduled` (scheduled messages still PENDING delivery) and `guardianAssigned` (true when the user has at least one contact-based guardian or an accepted guardian invitation).',
  responses: { 200: { description: 'Current user', ...J(Obj) }, ...errs(401) },
});
registry.registerPath({
  method: 'patch', path: '/api/users/me', tags: ['Users'], summary: 'Update profile (name, timezone, photo)', security: secured,
  description: 'To change the profile photo: (1) POST /api/uploads/presign with category=profile, (2) upload the file to the returned S3 URL, (3) send the returned `key` here as `avatarKey`. The previous photo is deleted. Send `avatarKey: null` to remove the photo; omit it to leave the photo unchanged. The response includes `avatar` ({ fileKey, contentType, fileUrl }); GET /api/users/me returns the same `avatar` object.',
  request: { body: J(updateProfileSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/users/me/upgrade-to-legacy-owner', tags: ['Users'], summary: 'Self-upgrade to Legacy Owner', security: secured,
  responses: { 200: { description: 'Upgraded', ...J(z.object({ isLegacyOwner: z.boolean() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'delete', path: '/api/users/me', tags: ['Users'], summary: 'Soft-delete my account (permanent, no restore)', security: secured,
  description: 'Soft-deletes the account: sets deletedAt, revokes all sessions, and unlinks all OAuth accounts. The user row STAYS in the database so historical shares, memories, and letters remain visible to their recipients (shown as "deleted account" via contactUser.status=DELETED). The email is freed immediately — a different person can register the same email and receive a fresh row with a new UUID. There is no restore endpoint; if the user changes their mind, they must register a new account. Requires the typed double-confirmation: { confirm: true, confirmPhrase: "DELETE MY ACCOUNT" }.',
  request: { body: J(deleteAccountSchema) },
  responses: { 204: NoContent, ...errs(400, 401) },
});

// ── Guardians ───────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/guardians/invitations', tags: ['Guardians'], summary: 'Invite a guardian (30-day expiry, multiple allowed)', security: secured,
  request: { body: J(inviteGuardianSchema) },
  responses: { 201: { description: 'Invitation created', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/guardians/invitations/{invitationId}/respond', tags: ['Guardians'], summary: 'Accept or decline a guardian invitation', security: secured,
  request: { params: invitationIdParam, body: J(respondInvitationSchema) },
  responses: { 200: { description: 'Responded', ...J(Obj) }, ...errs(400, 401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/guardians/{ownerId}/guardians/{invitationId}', tags: ['Guardians'], summary: 'Revoke a guardian (blocked if it is the last one)', security: secured,
  request: { params: z.object({ ownerId: z.string().uuid(), invitationId: z.string().uuid() }) },
  responses: { 204: NoContent, ...errs(401, 403, 404, 409) },
});
registry.registerPath({
  method: 'get', path: '/api/guardians/mine', tags: ['Guardians'], summary: 'List guardians I have assigned', security: secured,
  responses: { 200: { description: 'My guardians', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/guardians/i-guard', tags: ['Guardians'], summary: 'List owners I am a guardian for', security: secured,
  responses: { 200: { description: 'Owners I guard', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/guardians/{ownerId}/activate', tags: ['Guardians'], summary: 'Activate memorial mode (death certificate required)', security: secured,
  request: { params: gOwnerIdParam, body: J(activateMemorialSchema) },
  responses: { 200: { description: 'Memorial mode active', ...J(Obj) }, ...errs(400, 401, 403) },
});
registry.registerPath({
  method: 'post', path: '/api/guardians/{ownerId}/cancel', tags: ['Guardians'], summary: 'Cancel memorial mode (reversible)', security: secured,
  request: { params: gOwnerIdParam, body: J(cancelMemorialSchema) },
  responses: { 200: { description: 'Memorial mode cancelled', ...J(Obj) }, ...errs(400, 401, 403, 409) },
});

// ── Vault ─────────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/vault/usage', tags: ['Vault'], summary: 'Storage usage + warning level (80/90/100%)', security: secured,
  responses: { 200: { description: 'Usage', ...J(z.object({ usedBytes: z.number(), limitBytes: z.number(), freeBytes: z.number(), usedFraction: z.number(), warningLevel: z.number().nullable() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/vault/uploads/init', tags: ['Vault'], summary: 'Begin a presigned upload (validates quota, format, photo cap)', security: secured,
  request: { body: J(initUploadSchema) },
  responses: { 201: { description: 'Presigned POST + pending item', ...J(z.object({ itemId: z.string(), upload: Obj })) }, ...errs(400, 401, 413) },
});
registry.registerPath({
  method: 'post', path: '/api/vault/uploads/finalize', tags: ['Vault'], summary: 'Finalize an upload (reconciles real size, commits quota)', security: secured,
  request: { body: J(finalizeUploadSchema) },
  responses: { 200: { description: 'Item ready', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/vault/written', tags: ['Vault'], summary: 'Create a written memory', security: secured,
  request: { body: J(writtenMemorySchema) },
  responses: { 201: { description: 'Created', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/vault/items', tags: ['Vault'], summary: 'List vault items', security: secured,
  request: { query: z.object({ limit: z.number().optional().default(20) }) },
  responses: { 200: { description: 'Items', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/vault/items/{itemId}/download', tags: ['Vault'], summary: 'Get a short-lived download URL', security: secured,
  request: { params: itemIdParam },
  responses: { 200: { description: 'Signed URL', ...J(z.object({ url: z.string(), mimeType: z.string().nullable() })) }, ...errs(400, 401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/vault/items/{itemId}', tags: ['Vault'], summary: 'Delete an item (frees storage immediately)', security: secured,
  request: { params: itemIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/vault/folders', tags: ['Vault'], summary: 'Create a folder', security: secured,
  request: { body: J(createFolderSchema) },
  responses: { 201: { description: 'Created', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/vault/folders', tags: ['Vault'], summary: 'List folders', security: secured,
  responses: { 200: { description: 'Folders', ...J(ObjList) }, ...errs(401) },
});

// ── Capsules ──────────────────────────────────────────────────────────────────
const createCapsuleBody = z.object({
  title: z.string(),
  message: z.string().optional(),
  vaultItemId: z.string().uuid().optional(),
  recipientUserId: z.string().uuid().optional(),
  recipientEmail: z.string().email().optional(),
  releaseType: z.enum(['SCHEDULED_DATE', 'RECURRING_ANNUAL', 'GUARDIAN_CONTROLLED']),
  releaseDate: z.string().datetime().optional().openapi({ description: 'Required for SCHEDULED_DATE / RECURRING_ANNUAL (owner timezone snapshotted at creation)' }),
}).openapi({ description: 'Conditional: releaseDate required unless GUARDIAN_CONTROLLED.' });

registry.registerPath({
  method: 'post', path: '/api/capsules', tags: ['Capsules'], summary: 'Create a time capsule', security: secured,
  request: { body: J(createCapsuleBody) },
  responses: { 201: { description: 'Created + scheduled', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/capsules', tags: ['Capsules'], summary: 'List my capsules', security: secured,
  responses: { 200: { description: 'Capsules', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'patch', path: '/api/capsules/{capsuleId}', tags: ['Capsules'], summary: 'Edit a capsule (owner, while alive only)', security: secured,
  request: { params: capsuleIdParam, body: J(updateCapsuleSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/capsules/{capsuleId}', tags: ['Capsules'], summary: 'Delete a capsule (owner, while alive only)', security: secured,
  request: { params: capsuleIdParam },
  responses: { 204: NoContent, ...errs(401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/capsules/{capsuleId}/guardian-release', tags: ['Capsules'],
  summary: 'Guardian-triggered release (cannot view, edit, or decline content)', security: secured,
  request: { params: capsuleIdParam, body: J(z.object({ ownerId: z.string().uuid() })) },
  responses: { 200: { description: 'Released', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});

// ── Memorial ────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/memorial/pages', tags: ['Memorial'], summary: 'Create a memorial page (dedup + per-plan quota)', security: secured,
  request: { body: J(createPageSchema) },
  responses: { 201: { description: 'Created', ...J(Obj) }, ...errs(400, 401, 409) },
});
registry.registerPath({
  method: 'get', path: '/api/memorial/pages', tags: ['Memorial'], summary: 'List memorial pages I can access', security: secured,
  responses: { 200: { description: 'Pages', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/memorial/pages/{pageId}', tags: ['Memorial'], summary: 'Get a memorial page (privacy enforced; public pages need no auth)',
  request: { params: pageIdParam },
  responses: { 200: { description: 'Page with approved guestbook, stories, timeline', ...J(Obj) }, ...errs(403, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/memorial/pages/{pageId}', tags: ['Memorial'], summary: 'Update a memorial page', security: secured,
  request: { params: pageIdParam, body: J(updatePageSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/invitations', tags: ['Memorial'], summary: 'Invite someone to a page (30-day token)', security: secured,
  request: { params: pageIdParam, body: J(invitePageSchema) },
  responses: { 201: { description: 'Invitation link', ...J(z.object({ link: z.string(), expiresAt: z.string() })) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/invitations/accept', tags: ['Memorial'], summary: 'Accept a page invitation', security: secured,
  request: { body: J(acceptPageInviteSchema) },
  responses: { 200: { description: 'Joined as collaborator', ...J(z.object({ pageId: z.string() })) }, ...errs(400, 401, 404, 409) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/guestbook', tags: ['Memorial'], summary: 'Sign the guestbook (auto-moderated; sign-in optional)',
  request: { params: pageIdParam, body: J(guestbookSchema) },
  responses: { 201: { description: 'Submitted (PENDING approval)', ...J(z.object({ id: z.string(), status: z.string() })) }, ...errs(400, 404) },
});
registry.registerPath({
  method: 'get', path: '/api/memorial/pages/{pageId}/guestbook/pending', tags: ['Memorial'], summary: 'List pending guestbook entries (manager)', security: secured,
  request: { params: pageIdParam },
  responses: { 200: { description: 'Pending entries', ...J(ObjList) }, ...errs(401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/guestbook/{entryId}/moderate', tags: ['Memorial'], summary: 'Approve/reject a guestbook entry (manager)', security: secured,
  request: { params: entryParam, body: J(moderationDecisionSchema) },
  responses: { 200: { description: 'Moderated', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/guestbook/{entryId}/report', tags: ['Memorial'], summary: 'Report/flag a guestbook entry (public)',
  request: { params: entryParam },
  responses: { 204: NoContent, ...errs(404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/stories', tags: ['Memorial'], summary: 'Submit a story (auto-moderated; requires approval)',
  request: { params: pageIdParam, body: J(storySchema) },
  responses: { 201: { description: 'Submitted (PENDING approval)', ...J(z.object({ id: z.string(), status: z.string() })) }, ...errs(400, 404) },
});
registry.registerPath({
  method: 'get', path: '/api/memorial/pages/{pageId}/stories/pending', tags: ['Memorial'], summary: 'List pending stories (manager)', security: secured,
  request: { params: pageIdParam },
  responses: { 200: { description: 'Pending stories', ...J(ObjList) }, ...errs(401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/stories/{entryId}/moderate', tags: ['Memorial'], summary: 'Approve/reject a story (manager)', security: secured,
  request: { params: entryParam, body: J(moderationDecisionSchema) },
  responses: { 200: { description: 'Moderated', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/timeline', tags: ['Memorial'], summary: 'Add a timeline event (manager)', security: secured,
  request: { params: pageIdParam, body: J(timelineSchema) },
  responses: { 201: { description: 'Created', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/photos/init', tags: ['Memorial'], summary: 'Begin a public photo upload (manager)', security: secured,
  request: { params: pageIdParam, body: J(initPhotoSchema) },
  responses: { 201: { description: 'Presigned POST + pending photo', ...J(z.object({ photoId: z.string(), upload: Obj })) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/memorial/pages/{pageId}/photos/{photoId}/finalize', tags: ['Memorial'],
  summary: 'Finalize + AWS Rekognition screen a public photo (manager)', security: secured,
  description: 'Runs AWS Rekognition; clean images become APPROVED (publicly visible), flagged images are deleted and blocked.',
  request: { params: photoParam },
  responses: { 200: { description: 'Approved', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'get', path: '/api/memorial/pages/{pageId}/photos', tags: ['Memorial'], summary: 'List approved photos (privacy enforced)',
  request: { params: pageIdParam },
  responses: { 200: { description: 'Approved photos with signed URLs', ...J(ObjList) }, ...errs(403, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/memorial/pages/{pageId}/photos/{photoId}', tags: ['Memorial'], summary: 'Delete a photo (manager)', security: secured,
  request: { params: photoParam },
  responses: { 204: NoContent, ...errs(401, 403, 404) },
});

// ── Eulogies ──────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/eulogies', tags: ['Eulogies'], summary: 'Generate an AI eulogy (stored, versioned)', security: secured,
  description: 'Optional attachments: `photos` (max 20) and `videos` (max 5), each `[{ fileKey, caption? }]`, plus a personal `message` (max 5000 chars, stored as written and NOT sent to the AI). Send photos, videos, both or neither. To attach a file: (1) POST /api/uploads/presign with category=eulogy, (2) upload to the returned S3 URL, (3) put the returned `key` here as `fileKey`. Files are checked (ownership, type, present in S3, storage quota) before the AI draft is generated, so a bad file never uses up an allowance. Every eulogy response includes `message`, `photos` and `videos` (each with a 15-minute signed `fileUrl`). Deleting a eulogy deletes its files and frees their storage.',
  request: { body: J(generateEulogySchema) },
  responses: { 201: { description: 'Generated draft', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/eulogies', tags: ['Eulogies'], summary: 'List my eulogies', security: secured,
  responses: { 200: { description: 'Eulogies', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/eulogies/{eulogyId}', tags: ['Eulogies'], summary: 'Get a eulogy', security: secured,
  request: { params: eulogyIdParam },
  responses: { 200: { description: 'Eulogy', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/eulogies/{eulogyId}', tags: ['Eulogies'], summary: 'Edit a eulogy: text, message, photos, videos', security: secured,
  description: 'No AI call and no allowance used. Every field is optional (send at least one). `draftText` change bumps `version`. `message`: new text, or null/"" to clear. `photos` / `videos` (`[{ fileKey, caption? }]`): when sent, the FULL new list for that kind — files already on the eulogy are kept (caption and order updated), new files (presign category=eulogy) are checked and charged to storage, files left out are deleted and their storage refunded; `[]` removes all. Omit a list to leave it unchanged.',
  request: { params: eulogyIdParam, body: J(reviseEulogySchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/eulogies/{eulogyId}/regenerate', tags: ['Eulogies'], summary: 'Regenerate from the original prompt (new version)', security: secured,
  request: { params: eulogyIdParam },
  responses: { 200: { description: 'Regenerated', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/eulogies/{eulogyId}', tags: ['Eulogies'], summary: 'Delete a eulogy', security: secured,
  request: { params: eulogyIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});
registry.registerPath({
  method: 'get', path: '/api/eulogies/{eulogyId}/pdf', tags: ['Eulogies'], summary: 'Download a eulogy draft as a formatted PDF', security: secured,
  request: { params: eulogyIdParam },
  responses: { 200: { description: 'PDF stream' }, ...errs(401, 404) },
});

// ── AI Age-Progression Images ──────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/image-aging/jobs', tags: ['Image Aging'], summary: 'Create an age-progression image job (Gemini 2.5 Flash Image, async)', security: secured,
  description: 'Source photo must already be uploaded via POST /api/uploads/presign (category: memory). Deduped by (owner, source photo, ageOffset) — an identical repeat returns the existing job instead of regenerating.',
  request: { body: J(createImageAgingJobSchema) },
  responses: { 201: { description: 'Job created or existing dedup match returned', ...J(Obj) }, ...errs(400, 401, 402, 404, 429) },
});
registry.registerPath({
  method: 'get', path: '/api/image-aging/jobs', tags: ['Image Aging'], summary: 'List my age-progression jobs', security: secured,
  responses: { 200: { description: 'Jobs', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/image-aging/jobs/{jobId}', tags: ['Image Aging'], summary: 'Poll an age-progression job (signed downloadUrl once READY)', security: secured,
  request: { params: imageAgingJobIdParam },
  responses: { 200: { description: 'Job status', ...J(Obj) }, ...errs(401, 404) },
});

// ── AI Prompts (one-shot Q&A, no conversation memory) ──────────────────────────
registry.registerPath({
  method: 'post', path: '/api/ai-prompts', tags: ['AI Prompts'], summary: 'Ask a one-shot AI question (no conversation memory)', security: secured,
  description: "Each question is answered independently — no prior-question context, no RAG over the user's own data. Claude (Anthropic) only.",
  request: { body: J(askAiPromptSchema) },
  responses: { 201: { description: 'Answer', ...J(Obj) }, ...errs(400, 401, 402, 429) },
});
registry.registerPath({
  method: 'get', path: '/api/ai-prompts', tags: ['AI Prompts'], summary: 'List my past AI questions & answers', security: secured,
  responses: { 200: { description: 'AI prompts', ...J(ObjList) }, ...errs(401) },
});

// ── Notifications ─────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/notifications', tags: ['Notifications'], summary: 'List notifications (filterable + paginated)', security: secured,
  description: 'With only `unreadOnly` set (or no filters), returns the legacy bare array for backwards compatibility. Any of `isRead` / `type` / `referenceType` / `referenceId` / `page` / `limit` switches to the new paginated envelope `{ items, pagination }`.',
  request: { query: listNotificationsQuerySchema },
  responses: { 200: { description: 'Notifications (array, or paginated envelope — see description)', ...J(z.union([ObjList, z.object({ items: ObjList, pagination: Obj })])) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/notifications/unread-count', tags: ['Notifications'], summary: 'Unread count', security: secured,
  responses: { 200: { description: 'Count', ...J(z.object({ count: z.number() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'patch', path: '/api/notifications/{id}', tags: ['Notifications'], summary: 'Set read/unread state', security: secured,
  request: { params: z.object({ id: z.string().uuid() }), body: J(patchNotificationSchema) },
  responses: { 204: NoContent, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/notifications/{id}/read', tags: ['Notifications'], summary: 'Mark one as read (legacy — prefer PATCH)', security: secured,
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: { 204: NoContent, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/notifications/read-all', tags: ['Notifications'], summary: 'Mark all as read', security: secured,
  responses: { 204: NoContent, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/notifications/device-tokens', tags: ['Notifications'], summary: 'Register a push device token', security: secured,
  description:
    'Registers (or re-homes) an FCM registration token for push delivery. Upserts by token, so re-registering on the same device after a different user logs in moves future push to that user. Optional `deviceId`/`appVersion` are stored for per-install tracking; a token previously marked dead is automatically re-activated.',
  request: { body: J(registerDeviceTokenSchema) },
  responses: { 204: NoContent, ...errs(400, 401) },
});
registry.registerPath({
  method: 'delete', path: '/api/notifications/device-tokens', tags: ['Notifications'], summary: 'Unregister a push device token', security: secured,
  description: 'Call on logout / app uninstall so push is no longer sent to this device.',
  request: { body: J(removeDeviceTokenSchema) },
  responses: { 204: NoContent, ...errs(400, 401) },
});

// ── Billing ───────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/billing/plans', tags: ['Billing'], summary: 'Plan catalog (names, monthly/yearly prices, storage, per-feature limits)',
  responses: { 200: { description: 'Plans', ...J(z.object({ trialDays: z.number(), plans: ObjList })) } },
});
registry.registerPath({
  method: 'get', path: '/api/billing/entitlements', tags: ['Billing'], summary: 'What my plan includes and how much is left (drive feature lock/unlock from this)', security: secured,
  description: 'One call for the logged-in user: current plan, subscription, storage, and every plan-gated feature with `included` (plan has it), `canUse` (included and not exhausted), `limit` (null = unlimited, 0 = not on plan), `used`, `remaining`, and for monthly features `resetsAt` (UTC). Informational only — the server still enforces every limit with 402 QUOTA_EXCEEDED on the create call. Never cached.',
  responses: { 200: { description: 'Entitlements', ...J(Obj) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/billing/checkout', tags: ['Billing'], summary: 'Create a Stripe Checkout session (includes a 7-day free trial)', security: secured,
  request: { body: J(z.object({ plan: z.enum(['MEMORY', 'FAMILY', 'LEGACY']), interval: z.enum(['MONTH', 'YEAR']).default('MONTH') })) },
  responses: { 200: { description: 'Checkout URL', ...J(z.object({ checkoutUrl: z.string().nullable(), trialDays: z.number() })) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'post', path: '/api/billing/portal', tags: ['Billing'], summary: 'Create a Stripe billing portal session (change plan, update card, cancel)', security: secured,
  responses: { 200: { description: 'Portal URL', ...J(z.object({ portalUrl: z.string() })) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/billing/return', tags: ['Billing'], summary: 'Post-checkout landing page Stripe redirects to (public, returns HTML)',
  description: 'Not called by the app directly — Stripe redirects the user here after checkout or the billing portal, since this is a mobile-only product with no web app to land on. Returns an HTML page, not JSON. Opens the mobile app via a fixed echoes:// link (iOS) or intent:// link (Android), chosen from the User-Agent; `status` is whitelisted to success | cancelled | portal and nothing else is ever put in the link.',
  responses: { 200: { description: 'HTML landing page' } },
});
registry.registerPath({
  method: 'post', path: '/api/billing/webhook', tags: ['Billing'], summary: 'Stripe webhook (raw body, signature-verified, no auth)',
  responses: { 200: { description: 'Received', ...J(z.object({ received: z.boolean() })) }, ...errs(400) },
});

// ── Admin (Phase 2) ─────────────────────────────────────────────────────────
registry.registerPath({
  method: 'delete', path: '/api/admin/pages/{pageId}', tags: ['Admin'], summary: 'Delete a memorial page (audited)', security: secured,
  request: { params: adminPageIdParam, body: J(deletePageSchema) },
  responses: { 200: { description: 'Deleted', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/admin/users/{userId}/suspension', tags: ['Admin'], summary: 'Suspend / reinstate a user (audited)', security: secured,
  request: { params: userIdParam, body: J(suspendUserSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/admin/capsules/{capsuleId}/manual-release', tags: ['Admin'], summary: 'Manually release a capsule (audited)', security: secured,
  request: { params: adminCapsuleIdParam, body: J(manualReleaseSchema) },
  responses: { 200: { description: 'Released', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/admin/owners/{ownerId}/override-activation', tags: ['Admin'], summary: 'Override memorial activation (audited)', security: secured,
  request: { params: adminOwnerIdParam, body: J(overrideActivationSchema) },
  responses: { 200: { description: 'Overridden', ...J(Obj) }, ...errs(400, 401, 403, 404) },
});
registry.registerPath({
  method: 'get', path: '/api/admin/audit', tags: ['Admin'], summary: 'Read the audit log', security: secured,
  request: { query: auditQuerySchema },
  responses: { 200: { description: 'Audit entries', ...J(ObjList) }, ...errs(401, 403) },
});

// ── Uploads (shared presigned-S3 service: profile / memory / voice) ──────────
registry.registerPath({
  method: 'post', path: '/api/uploads/presign', tags: ['Uploads'],
  summary: 'Request presigned S3 upload URL(s)',
  description:
    'Validates each file (MIME + extension + size) for the given category and returns a presigned POST per file. The client uploads bytes directly to S3 — the API never proxies file data. `category` is one of profile | memory | voice | eulogy and selects the allow-list + size caps (eulogy = photos and videos attached to a eulogy).',
  security: secured,
  request: { body: J(presignSchema) },
  responses: {
    200: {
      description: 'Presigned upload(s)',
      ...J(z.object({
        uploads: z.array(z.object({
          filename: z.string(),
          key: z.string(),
          upload: z.object({ url: z.string(), fields: z.record(z.string()), key: z.string() }),
        })),
      })),
    },
    ...errs(400, 401, 402, 413, 429),
  },
});
registry.registerPath({
  method: 'delete', path: '/api/uploads/file', tags: ['Uploads'],
  summary: 'Delete an orphaned uploaded object',
  description: 'Removes an object the caller uploaded but never finalized into a record. Ownership is enforced by the category prefix in the key.',
  security: secured,
  request: { body: J(deleteFileSchema) },
  responses: { 200: { description: 'Deleted', ...J(z.object({ deleted: z.boolean() })) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/uploads/signed-url', tags: ['Uploads'],
  summary: 'Get a short-lived signed GET URL for an owned object',
  security: secured,
  request: { query: signedUrlQuerySchema },
  responses: { 200: { description: 'Signed URL', ...J(z.object({ url: z.string(), expiresSec: z.number() })) }, ...errs(400, 401, 403) },
});

// ── Memories ─────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/memories', tags: ['Memories'],
  summary: 'List the caller’s memories (lightweight metadata, no file URLs)',
  security: secured,
  request: { query: listMemoriesQuerySchema },
  responses: { 200: { description: 'Cursor-paginated memory list', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/memories', tags: ['Memories'],
  summary: 'Create a memory from an uploaded file key (metadata only)',
  security: secured,
  request: { body: J(createMemorySchema) },
  responses: { 201: { description: 'Memory created', ...J(Obj) }, ...errs(400, 401, 402) },
});
registry.registerPath({
  method: 'get', path: '/api/memories/{id}', tags: ['Memories'],
  summary: 'Get a memory with a signed fileUrl',
  security: secured,
  request: { params: memoryIdParam },
  responses: { 200: { description: 'Memory detail', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/memories/{id}', tags: ['Memories'],
  summary: 'Update memory metadata',
  security: secured,
  request: { params: memoryIdParam, body: J(updateMemorySchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/memories/{id}', tags: ['Memories'],
  summary: 'Delete a memory (soft delete + S3 cleanup, returns storage)',
  security: secured,
  request: { params: memoryIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});

// ── Voice Recordings ─────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/voice-recordings', tags: ['Voice Recordings'],
  summary: 'List the caller’s voice recordings (lightweight metadata)',
  security: secured,
  request: { query: listRecordingsQuerySchema },
  responses: { 200: { description: 'Cursor-paginated recording list', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) }, ...errs(401) },
});
registry.registerPath({
  method: 'post', path: '/api/voice-recordings', tags: ['Voice Recordings'],
  summary: 'Create a voice recording from an uploaded file key (metadata only)',
  security: secured,
  request: { body: J(createRecordingSchema) },
  responses: { 201: { description: 'Recording created', ...J(Obj) }, ...errs(400, 401, 402) },
});
registry.registerPath({
  method: 'get', path: '/api/voice-recordings/{id}', tags: ['Voice Recordings'],
  summary: 'Get a recording with a signed fileUrl for playback',
  security: secured,
  request: { params: recordingIdParam },
  responses: { 200: { description: 'Recording detail', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/voice-recordings/{id}', tags: ['Voice Recordings'],
  summary: 'Update title and/or scheduledDate',
  description: 'Only `title` and `scheduledDate` may be updated. Setting scheduledDate to null clears the reminder; passing a datetime replaces it (and resets the notified-flag so the new date fires a fresh reminder).',
  security: secured,
  request: { params: recordingIdParam, body: J(updateRecordingSchema) },
  responses: { 200: { description: 'Updated recording', ...J(Obj) }, ...errs(400, 401, 404, 429) },
});
registry.registerPath({
  method: 'delete', path: '/api/voice-recordings/{id}', tags: ['Voice Recordings'],
  summary: 'Delete a recording (soft delete + S3 cleanup, returns storage)',
  security: secured,
  request: { params: recordingIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});

// ── My Memories (combined feed) ──────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/my-memories', tags: ['My Memories'],
  summary: 'Combined, time-sorted feed of memories + voice recordings',
  description: 'Lightweight list for the Vault → My Memories screen. Each item carries id, type (memory|voice), title, timezone, contentType, and createdAt. Cursor is the ISO timestamp of the last returned row.',
  security: secured,
  request: { query: z.object({ limit: z.coerce.number().int().min(1).max(50).optional(), cursor: z.string().datetime().optional() }) },
  responses: { 200: { description: 'Feed page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) }, ...errs(401) },
});

// ── Contacts ─────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/contacts/check-email', tags: ['Contacts'],
  summary: 'Check whether an email belongs to an Echoes user',
  description: 'Auth-gated existence check so it isn\'t a public enumeration endpoint. Returns { exists: boolean }.',
  security: secured,
  request: { body: J(checkEmailSchema) },
  responses: {
    200: { description: 'Lookup result', ...J(z.object({ exists: z.boolean() })) },
    ...errs(400, 401, 429),
  },
});
registry.registerPath({
  method: 'get', path: '/api/contacts', tags: ['Contacts'],
  summary: 'List my contacts (search by name/email, filter by status)',
  description: 'Each item includes a `contactUser` projection when the contact has been reconciled to a real Echoes user. `contactUser.status` is a derived enum: ACTIVE / DELETED / SUSPENDED / UNVERIFIED. Frontend should render DELETED contacts with a "deleted account" badge — their historical shares remain visible but they cannot receive new ones.',
  security: secured,
  request: { query: listContactsQuerySchema },
  responses: {
    200: { description: 'Contacts page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(400, 401),
  },
});
registry.registerPath({
  method: 'post', path: '/api/contacts', tags: ['Contacts'],
  summary: 'Add an email to my contacts',
  description: 'Creates a VERIFIED contact if the email belongs to an Echoes user; otherwise creates a PENDING_INVITATION contact and sends an invitation email. Re-adding the same email refreshes a pending row.',
  security: secured,
  request: { body: J(createContactSchema) },
  responses: {
    201: { description: 'Contact created or refreshed', ...J(Obj) },
    ...errs(400, 401, 409, 429),
  },
});
registry.registerPath({
  method: 'delete', path: '/api/contacts/{contactId}', tags: ['Contacts'],
  summary: 'Remove a contact from my address book',
  security: secured,
  request: { params: contactIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});

// ── Groups ───────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/groups', tags: ['Groups'],
  summary: 'List groups I belong to',
  description: 'Each item includes `participantCount` (active members) and `postCount` (memories and voice recordings shared into the group — the same items GET /api/groups/{groupId}/media returns).',
  security: secured,
  request: { query: listMyGroupsQuerySchema },
  responses: {
    200: { description: 'Groups page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(400, 401),
  },
});
registry.registerPath({
  method: 'post', path: '/api/groups', tags: ['Groups'],
  summary: 'Create a group (creator becomes OWNER; contacts become MEMBERs)',
  description: 'Selected contactIds must belong to the caller\'s VERIFIED contacts. The optional avatarKey must be an S3 key previously issued by /uploads/presign with category=profile.',
  security: secured,
  request: { body: J(createGroupSchema) },
  responses: { 201: { description: 'Group created', ...J(Obj) }, ...errs(400, 401, 429) },
});
registry.registerPath({
  method: 'get', path: '/api/groups/search-contacts', tags: ['Groups'],
  summary: 'Search my verified contacts (for the group participant picker)',
  description: 'Returns only VERIFIED contacts; if excludeGroupId is set, contacts already in that group are hidden.',
  security: secured,
  request: { query: searchContactsForGroupSchema },
  responses: { 200: { description: 'Contact candidates', ...J(ObjList) }, ...errs(400, 401, 403) },
});
registry.registerPath({
  method: 'get', path: '/api/groups/{groupId}', tags: ['Groups'],
  summary: 'Get a group (with participants + signed avatar URL)',
  security: secured,
  request: { params: groupIdParam },
  responses: { 200: { description: 'Group details', ...J(Obj) }, ...errs(401, 403, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/groups/{groupId}', tags: ['Groups'],
  summary: 'Update a group (name / description / avatar)',
  description: 'Manager-only (OWNER or ADMIN).',
  security: secured,
  request: { params: groupIdParam, body: J(updateGroupSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 403, 404, 429) },
});
registry.registerPath({
  method: 'delete', path: '/api/groups/{groupId}', tags: ['Groups'],
  summary: 'Delete a group (owner-only, soft delete)',
  security: secured,
  request: { params: groupIdParam },
  responses: { 204: NoContent, ...errs(401, 403, 404) },
});

registry.registerPath({
  method: 'post', path: '/api/groups/{groupId}/participants', tags: ['Groups'],
  summary: 'Add verified contacts as group members',
  description: 'Manager-only. Contacts must be VERIFIED and in the caller\'s address book. Re-adding a previously-left participant reactivates their row.',
  security: secured,
  request: { params: groupIdParam, body: J(addParticipantsSchema) },
  responses: { 201: { description: 'Added', ...J(z.object({ added: z.number() })) }, ...errs(400, 401, 403, 404, 429) },
});
registry.registerPath({
  method: 'delete', path: '/api/groups/{groupId}/participants/{userId}', tags: ['Groups'],
  summary: 'Remove a participant',
  description: 'Manager-only. Owner cannot be removed (transfer ownership first). Admins can only be removed by the OWNER.',
  security: secured,
  request: { params: groupParticipantParam },
  responses: { 200: { description: 'Removed', ...J(Obj) }, ...errs(400, 401, 403, 404, 409) },
});
registry.registerPath({
  method: 'patch', path: '/api/groups/{groupId}/participants/{userId}/role', tags: ['Groups'],
  summary: 'Promote / demote a participant (OWNER-only, ADMIN <-> MEMBER)',
  security: secured,
  request: { params: groupParticipantParam, body: J(updateParticipantRoleSchema) },
  responses: { 200: { description: 'Role updated', ...J(Obj) }, ...errs(400, 401, 403, 404, 429) },
});
registry.registerPath({
  method: 'post', path: '/api/groups/{groupId}/leave', tags: ['Groups'],
  summary: 'Leave the group (owner must transfer ownership first)',
  security: secured,
  request: { params: groupIdParam },
  responses: { 200: { description: 'Left', ...J(Obj) }, ...errs(401, 403, 404, 409) },
});
registry.registerPath({
  method: 'post', path: '/api/groups/{groupId}/transfer-ownership', tags: ['Groups'],
  summary: 'Hand OWNER role to another active participant',
  description: 'Owner-only. Old owner is demoted to ADMIN.',
  security: secured,
  request: { params: groupIdParam, body: J(transferOwnershipSchema) },
  responses: { 200: { description: 'Ownership transferred', ...J(Obj) }, ...errs(400, 401, 403, 404, 429) },
});

registry.registerPath({
  method: 'get', path: '/api/groups/{groupId}/media', tags: ['Groups'],
  summary: 'List memories shared to this group (newest first, with signed URLs)',
  description: 'Returns MemoryShare rows joined with the underlying Memory. MEDIA memories include a fresh 1-hour signed download URL; NOTE memories include the note body. Members-only.',
  security: secured,
  request: { params: groupIdParam, query: listGroupMediaQuerySchema },
  responses: {
    200: { description: 'Shared-memory page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(401, 403, 404),
  },
});

// ── Content Sharing (Memory + VoiceRecording) ───────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/shares', tags: ['Shares'],
  summary: 'Share a memory OR a voice recording to any mix of groups and contacts',
  description: 'Provide EXACTLY ONE of `memoryId` or `voiceRecordingId`. One transactional batch creates N group shares + M contact shares. Idempotent: re-sharing to the same recipient returns the existing row (or reactivates a soft-deleted one). Only the content owner can share.',
  security: secured,
  request: { body: J(shareContentSchema) },
  responses: {
    201: { description: 'Shares created', ...J(Obj) },
    ...errs(400, 401, 403, 404, 429),
  },
});
registry.registerPath({
  method: 'get', path: '/api/memories/{memoryId}/shares', tags: ['Shares'],
  summary: 'List who this memory has been shared with (owner view)',
  security: secured,
  request: { params: shareMemoryIdParam, query: listContentSharesQuerySchema },
  responses: {
    200: { description: 'Shares page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(401, 404),
  },
});
registry.registerPath({
  method: 'get', path: '/api/voice-recordings/{recordingId}/shares', tags: ['Shares'],
  summary: 'List who this voice recording has been shared with (owner view)',
  security: secured,
  request: { params: shareRecordingIdParam, query: listContentSharesQuerySchema },
  responses: {
    200: { description: 'Shares page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(401, 404),
  },
});
registry.registerPath({
  method: 'get', path: '/api/shares/received', tags: ['Shares'],
  summary: 'Direct-share inbox: memories + voice recordings shared with me',
  description: 'Only surfaces CONTACT-to-CONTACT shares. Group shares appear in each group\'s /media feed. Filter by contentType (MEMORY / VOICE_RECORDING) to narrow.',
  security: secured,
  request: { query: listReceivedSharesQuerySchema },
  responses: {
    200: { description: 'Inbox page', ...J(z.object({ items: ObjList, nextCursor: z.string().nullable() })) },
    ...errs(401),
  },
});
registry.registerPath({
  method: 'delete', path: '/api/shares/{shareId}', tags: ['Shares'],
  summary: 'Unshare (revoke access for a specific recipient)',
  description: 'Sender can always delete their own share. Group OWNER/ADMIN can additionally delete shares targeting their group (moderation). Direct recipients cannot delete — that\'s a future block/hide feature.',
  security: secured,
  request: { params: shareIdParam },
  responses: { 204: NoContent, ...errs(401, 403, 404) },
});



// ── Scheduled Messages ───────────────────────────────────────────────────────
registry.registerPath({
  method: 'post', path: '/api/scheduled-messages', tags: ['Scheduled Messages'],
  summary: 'Schedule a timezone-aware occasion message to one or more contacts', security: secured,
  description: 'Delivers by email always, plus in-app + push if the recipient has an Echoes account. Fires at the exact scheduled instant via a delayed job (not a daily sweep).',
  request: { body: J(createScheduledMessageSchema) },
  responses: { 201: { description: 'Created + scheduled', ...J(Obj) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/scheduled-messages', tags: ['Scheduled Messages'],
  summary: 'List scheduled messages (mine, or ones addressed to me)', security: secured,
  request: { query: listScheduledMessagesQuerySchema },
  responses: { 200: { description: 'Page', ...J(z.object({ items: ObjList, pagination: Obj })) }, ...errs(400, 401) },
});
registry.registerPath({
  method: 'get', path: '/api/scheduled-messages/{id}', tags: ['Scheduled Messages'],
  summary: 'Get a scheduled message', security: secured,
  request: { params: scheduledMessageIdParam },
  responses: { 200: { description: 'Message', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'patch', path: '/api/scheduled-messages/{id}', tags: ['Scheduled Messages'],
  summary: 'Edit a scheduled message (owner-only, while PENDING)', security: secured,
  request: { params: scheduledMessageIdParam, body: J(updateScheduledMessageSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 404, 409) },
});
registry.registerPath({
  method: 'delete', path: '/api/scheduled-messages/{id}', tags: ['Scheduled Messages'],
  summary: 'Cancel/delete a scheduled message (owner-only)', security: secured,
  request: { params: scheduledMessageIdParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});

// ── Guardians (contact-based, instant assignment — separate from the email-invite flow above) ──
registry.registerPath({
  method: 'post', path: '/api/guardians', tags: ['Guardians'],
  summary: 'Assign a VERIFIED contact as a guardian (instant, no invitation)', security: secured,
  request: { body: J(createGuardianSchema) },
  responses: { 201: { description: 'Guardian assigned', ...J(Obj) }, ...errs(400, 401, 404, 409) },
});
registry.registerPath({
  method: 'get', path: '/api/guardians', tags: ['Guardians'],
  summary: 'List guardians I have assigned (contact-based)', security: secured,
  responses: { 200: { description: 'Guardians', ...J(ObjList) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/guardians/dashboard', tags: ['Guardians'],
  summary: 'Everything I currently guard (time capsules assigned to me as guardian)', security: secured,
  responses: { 200: { description: 'Guardianships', ...J(z.object({ items: ObjList, counts: Obj })) }, ...errs(401) },
});
registry.registerPath({
  method: 'get', path: '/api/guardians/{guardianId}', tags: ['Guardians'],
  summary: 'Get a contact-based guardian assignment', security: secured,
  request: { params: guardianIdParam },
  responses: { 200: { description: 'Guardian', ...J(Obj) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/guardians/{guardianId}', tags: ['Guardians'],
  summary: 'Remove a contact-based guardian (blocked while linked to an active capsule)', security: secured,
  request: { params: guardianIdParam },
  responses: { 204: NoContent, ...errs(401, 404, 409) },
});

// ── Capsules (multi-recipient + guardian sub-resources) ─────────────────────
registry.registerPath({
  method: 'patch', path: '/api/capsules/{capsuleId}/schedule', tags: ['Capsules'],
  summary: 'Guardian-only: move a capsule\'s schedule (schedule fields ONLY — no content access)', security: secured,
  request: { params: capsuleIdParam, body: J(updateCapsuleScheduleSchema) },
  responses: { 200: { description: 'Schedule updated', ...J(Obj) }, ...errs(400, 401, 403, 404, 409) },
});
registry.registerPath({
  method: 'get', path: '/api/capsules/{capsuleId}/contacts', tags: ['Capsules'],
  summary: 'List a capsule\'s contact-based recipients', security: secured,
  request: { params: capsuleIdParam },
  responses: { 200: { description: 'Recipients', ...J(ObjList) }, ...errs(401, 404) },
});
registry.registerPath({
  method: 'post', path: '/api/capsules/{capsuleId}/contacts', tags: ['Capsules'],
  summary: 'Add contact-based recipients to a capsule', security: secured,
  request: { params: capsuleIdParam, body: J(addCapsuleContactsSchema) },
  responses: { 201: { description: 'Recipients added', ...J(ObjList) }, ...errs(400, 401, 404) },
});
registry.registerPath({
  method: 'delete', path: '/api/capsules/{capsuleId}/contacts/{contactId}', tags: ['Capsules'],
  summary: 'Remove a contact-based recipient from a capsule', security: secured,
  request: { params: capsuleContactParam },
  responses: { 204: NoContent, ...errs(401, 404) },
});
registry.registerPath({
  method: 'put', path: '/api/capsules/{capsuleId}/guardian', tags: ['Capsules'],
  summary: 'Set or clear a capsule\'s contact-based guardian', security: secured,
  request: { params: capsuleIdParam, body: J(setCapsuleGuardianSchema) },
  responses: { 200: { description: 'Updated', ...J(Obj) }, ...errs(400, 401, 404) },
});

// ── Contacts + Groups (combined picker endpoint) ─────────────────────────────
registry.registerPath({
  method: 'get', path: '/api/contacts-groups', tags: ['Contacts'],
  summary: 'Fetch my contacts and groups in a single call (for picker UIs)', security: secured,
  request: {
    query: z.object({
      search: z.string().optional(),
      status: z.enum(['VERIFIED', 'PENDING_INVITATION', 'BLOCKED']).optional(),
      page: z.number().optional().default(1),
      limit: z.number().optional().default(20),
      groupLimit: z.number().optional().default(50),
    }),
  },
  responses: { 200: { description: 'Contacts + groups', ...J(z.object({ contacts: ObjList, groups: ObjList, pagination: Obj })) }, ...errs(400, 401) },
});

// ── Health ────────────────────────────────────────────────────────────────────
registry.registerPath({
  method: 'get', path: '/health', tags: ['System'], summary: 'Health check',
  responses: { 200: { description: 'OK', ...J(z.object({ status: z.string(), service: z.string() })) } },
});

export function buildOpenApiDocument() {
  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Echoes Remembered API',
      version: '0.1.0',
      description:
        'Backend API for Echoes Remembered — a digital legacy platform (Memory Vault, Legacy Guardians, Time Capsules, Memorial Pages, AI eulogies). All authenticated routes use a Bearer JWT; sessions expire after 60 minutes of inactivity and return a refreshed token via the x-refresh-token header.',
    },
    servers: [{ url: '/', description: 'Current host' }],
    tags: [
      { name: 'Auth' }, { name: 'Users' }, { name: 'Guardians' }, { name: 'Vault' },
      { name: 'Capsules' }, { name: 'Memorial' }, { name: 'Eulogies' }, { name: 'AI Prompts' },
      { name: 'Notifications' }, { name: 'Billing' }, { name: 'Admin' },
      { name: 'Uploads' }, { name: 'Memories' }, { name: 'Voice Recordings' }, { name: 'My Memories' },
      { name: 'Contacts' }, { name: 'Groups' }, { name: 'Shares' },
      { name: 'Scheduled Messages' },
      { name: 'System' },
    ],
  });
}
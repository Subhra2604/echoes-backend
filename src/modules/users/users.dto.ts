import { z } from 'zod';
import { isValidTimezone } from '../../lib/timezone.js';

export const updateProfileSchema = z.object({
  fullName: z.string().min(1).max(200).optional(),
  // IANA tz; used for capsule/scheduled-message scheduling fallback.
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine(isValidTimezone, {
      message: 'Unknown timezone — expected an IANA zone like "Asia/Kolkata"',
    })
    .optional(),
  // Profile photo. The S3 key returned by POST /api/uploads/presign
  // (category=profile) after the file has been uploaded. Omit = unchanged,
  // null = remove the photo.
  avatarKey: z.string().min(1).max(500).nullable().optional(),
});

// [GAP §1] account deletion is PERMANENT and cascades; the client asked for an
// "are you sure" confirmation twice. The backend enforces an explicit typed
// confirmation in addition to whatever the UI prompts.
export const deleteAccountSchema = z.object({
  confirm: z.literal(true),
  confirmPhrase: z.literal('DELETE MY ACCOUNT'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

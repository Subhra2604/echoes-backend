import { z } from 'zod';

// A file already uploaded via POST /api/uploads/presign (category=eulogy).
const eulogyMediaItem = z.object({
  fileKey: z.string().min(1).max(500),
  caption: z.string().trim().max(500).optional(),
});

export const generateEulogySchema = z.object({
  deceasedName: z.string().min(1).max(200),
  relationship: z.string().max(100).optional(),
  promptAnswers: z.record(z.string(), z.unknown()).default({}),
  tone: z.enum(['warm', 'formal', 'celebratory', 'reflective']).optional(),
  pageId: z.string().uuid().optional(), // optionally attach to a memorial page
  // [ER-004] All optional and independent: photos, videos, both, or neither.
  photos: z.array(eulogyMediaItem).max(20).default([]),
  videos: z.array(eulogyMediaItem).max(5).default([]),
  message: z.string().trim().max(5000).optional(), // personal message; not sent to the AI
});

// PATCH: every field optional. `photos` / `videos`, when sent, are the FULL new
// list for that kind (files already on the eulogy are kept; files left out are
// deleted; [] removes all). Omit a list to leave it unchanged. `message: null`
// (or "") clears the message.
export const reviseEulogySchema = z
  .object({
    draftText: z.string().min(1).max(20_000).optional(),
    message: z.string().trim().max(5000).nullable().optional(),
    photos: z.array(eulogyMediaItem).max(20).optional(),
    videos: z.array(eulogyMediaItem).max(5).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Send at least one of draftText, message, photos or videos',
  });

export const eulogyIdParam = z.object({ eulogyId: z.string().uuid() });

export type GenerateEulogyInput = z.infer<typeof generateEulogySchema>;
export type ReviseEulogyInput = z.infer<typeof reviseEulogySchema>;

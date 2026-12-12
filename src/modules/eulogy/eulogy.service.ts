import { prisma } from '../../lib/prisma.js';
import { Errors } from '../../lib/errors.js';
import { generateEulogy } from './eulogy.providers.js';
import { renderEulogyPdf } from './eulogy.pdf.js';
import type { GenerateEulogyInput, ReviseEulogyInput } from './eulogy.dto.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PLAN_EULOGY_GENERATION_LIMIT, PLAN_STORAGE_BYTES } from '../../config/plans.js';
import type { SubscriptionPlan, EulogyMediaKind } from '../../generated/prisma/enums.js';
import {
  assertKeyOwnedBy,
  confirmUploaded,
  contentTypeFromKey,
  deleteFile,
  generateSignedDownloadUrl,
} from '../../lib/upload-module.js';

/**
 * Eulogy service. [GAP §5] "stored vs fresh" was not decided by the client — we
 * STORE each generated draft (the schema is versioned), which lets users edit,
 * revisit, and regenerate without paying for inference every view. Switching to
 * fresh-on-demand later only means skipping the persisted read.
 */

// [Plan gating] Each call to generateEulogy() is a real, metered Anthropic API
// call — gate BOTH createEulogy and regenerateEulogy before spending it.
// Counted via the append-only EulogyGeneration log, not Eulogy rows, because
// regenerateEulogy updates its Eulogy row in place (version bump) rather than
// creating a new one — counting Eulogy.createdAt would silently miss every
// regeneration, exactly the call this quota most needs to control.
async function assertEulogyQuota(ownerId: string): Promise<void> {
  const owner = await prisma.user.findUniqueOrThrow({
    where: { id: ownerId },
    select: { plan: true },
  });
  const limit = PLAN_EULOGY_GENERATION_LIMIT[owner.plan as SubscriptionPlan];
  if (limit === null) return;

  const startOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const count = await prisma.eulogyGeneration.count({
    where: { ownerId, createdAt: { gte: startOfMonth } },
  });
  if (count >= limit) {
    throw Errors.quota(
      limit === 0
        ? 'Your plan does not include AI eulogy generation. Upgrade to use it.'
        : `Your plan allows up to ${limit} AI eulogy generation${limit === 1 ? '' : 's'} per month. Upgrade for more, or try again next month.`,
    );
  }
}

async function recordEulogyGeneration(ownerId: string): Promise<void> {
  await prisma.eulogyGeneration.create({ data: { ownerId } });
}

// ── Photos & videos [ER-004] ─────────────────────────────────────────────────

type MediaInput = { fileKey: string; caption?: string };
type MediaItem = MediaInput & { kind: EulogyMediaKind; sortOrder: number };
type VerifiedMedia = MediaItem & { contentType: string; sizeBytes: bigint };

const toItems = (kind: EulogyMediaKind, list: MediaInput[]): MediaItem[] =>
  list.map((m, i) => ({ ...m, kind, sortOrder: i }));

const KIND_ERROR: Record<EulogyMediaKind, string> = {
  PHOTO: 'Photos must be JPG, PNG, WEBP, HEIC or HEIF images',
  VIDEO: 'Videos must be MP4, MOV or WEBM files',
};

/**
 * Check every attached file BEFORE spending an AI generation: it must be the
 * caller's own eulogy upload, the right kind (photos = images, videos =
 * videos), actually present in S3, and fit in the remaining storage quota.
 * Same presign -> S3 -> register flow as memories and voice recordings.
 * `freedBytes` = storage released by files being removed in the same edit.
 */
async function verifyMedia(ownerId: string, items: MediaItem[], freedBytes = 0n): Promise<VerifiedMedia[]> {
  if (items.length === 0) return [];
  if (new Set(items.map((m) => m.fileKey)).size !== items.length) {
    throw Errors.badRequest('The same file was attached more than once');
  }
  // fileKey is unique; catch reuse here so the insert can't fail after the AI call.
  const inUse = await prisma.eulogyMedia.count({ where: { fileKey: { in: items.map((m) => m.fileKey) } } });
  if (inUse) throw Errors.badRequest('A file is already attached to another eulogy — upload it again');

  const verified = await Promise.all(
    items.map(async (m) => {
      assertKeyOwnedBy('eulogy', ownerId, m.fileKey);
      const contentType = contentTypeFromKey('eulogy', m.fileKey);
      const expected = m.kind === 'PHOTO' ? 'image/' : 'video/';
      if (!contentType?.startsWith(expected)) throw Errors.badRequest(KIND_ERROR[m.kind]);
      const head = await confirmUploaded(m.fileKey);
      if (!head) throw Errors.badRequest('Uploaded file not found in storage — upload may not have completed');
      return { ...m, contentType, sizeBytes: BigInt(head.sizeBytes) };
    }),
  );

  const owner = await prisma.user.findUniqueOrThrow({
    where: { id: ownerId },
    select: { plan: true, storageUsedBytes: true },
  });
  const total = verified.reduce((sum, m) => sum + m.sizeBytes, 0n);
  if (Number(owner.storageUsedBytes - freedBytes + total) > PLAN_STORAGE_BYTES[owner.plan as SubscriptionPlan]) {
    throw Errors.quota('Not enough storage. Upgrade your plan or free up space.');
  }
  return verified;
}

const withMedia = { media: { orderBy: [{ kind: 'asc' as const }, { sortOrder: 'asc' as const }] } };
type EulogyWithMedia = Prisma.EulogyGetPayload<{ include: typeof withMedia }>;

/** API shape: the row plus `photos` / `videos`, each with a 15-min signed URL. */
async function shapeEulogy(e: EulogyWithMedia) {
  const { media, ...rest } = e;
  const items = await Promise.all(
    media.map(async (m) => ({
      id: m.id,
      kind: m.kind,
      fileKey: m.fileKey,
      contentType: m.contentType,
      sizeBytes: Number(m.sizeBytes),
      caption: m.caption,
      fileUrl: await generateSignedDownloadUrl(m.fileKey, 900).catch(() => null),
    })),
  );
  return {
    ...rest,
    photos: items.filter((m) => m.kind === 'PHOTO'),
    videos: items.filter((m) => m.kind === 'VIDEO'),
  };
}

async function findOwned(ownerId: string, eulogyId: string) {
  const e = await prisma.eulogy.findFirst({ where: { id: eulogyId, ownerId }, include: withMedia });
  if (!e) throw Errors.notFound('Eulogy not found');
  return e;
}

export async function createEulogy(ownerId: string, input: GenerateEulogyInput) {
  await assertEulogyQuota(ownerId);
  const media = await verifyMedia(ownerId, [...toItems('PHOTO', input.photos), ...toItems('VIDEO', input.videos)]);

  const result = await generateEulogy({
    deceasedName: input.deceasedName,
    relationship: input.relationship,
    promptAnswers: input.promptAnswers,
    tone: input.tone,
  });
  await recordEulogyGeneration(ownerId);

  const mediaBytes = media.reduce((sum, m) => sum + m.sizeBytes, 0n);
  const created = await prisma.$transaction(async (tx) => {
    const e = await tx.eulogy.create({
      data: {
        ownerId,
        pageId: input.pageId,
        deceasedName: input.deceasedName,
        promptAnswers: input.promptAnswers as Prisma.InputJsonValue,
        draftText: result.text,
        provider: result.provider,
        model: result.model,
        language: 'en',
        version: 1,
        message: input.message || null,
        media: {
          create: media.map((m) => ({
            kind: m.kind,
            fileKey: m.fileKey,
            contentType: m.contentType,
            sizeBytes: m.sizeBytes,
            caption: m.caption || null,
            sortOrder: m.sortOrder,
          })),
        },
      },
      include: withMedia,
    });
    if (mediaBytes > 0n) {
      await tx.user.update({ where: { id: ownerId }, data: { storageUsedBytes: { increment: mediaBytes } } });
    }
    return e;
  });
  return shapeEulogy(created);
}

export async function listEulogies(ownerId: string) {
  const rows = await prisma.eulogy.findMany({ where: { ownerId }, orderBy: { createdAt: 'desc' }, include: withMedia });
  return Promise.all(rows.map(shapeEulogy));
}

export async function getEulogy(ownerId: string, eulogyId: string) {
  return shapeEulogy(await findOwned(ownerId, eulogyId));
}

/**
 * Manual edit by the user — no AI call, no allowance used. A draftText change
 * bumps the version so prior drafts are traceable. `photos` / `videos`, when
 * sent, replace that list: files already attached are kept (caption/order
 * updated), new files are verified and charged, files left out are deleted
 * from S3 and their storage refunded.
 */
export async function reviseEulogy(ownerId: string, eulogyId: string, input: ReviseEulogyInput) {
  const existing = await findOwned(ownerId, eulogyId);

  const touched = new Set<EulogyMediaKind>([
    ...(input.photos !== undefined ? (['PHOTO'] as const) : []),
    ...(input.videos !== undefined ? (['VIDEO'] as const) : []),
  ]);
  const wanted = [...toItems('PHOTO', input.photos ?? []), ...toItems('VIDEO', input.videos ?? [])];
  if (new Set(wanted.map((m) => m.fileKey)).size !== wanted.length) {
    throw Errors.badRequest('The same file was attached more than once');
  }

  const current = new Map(existing.media.map((m) => [m.fileKey, m]));
  const kept: Array<{ id: string; caption: string | null; sortOrder: number }> = [];
  const added: MediaItem[] = [];
  for (const m of wanted) {
    const old = current.get(m.fileKey);
    if (!old) added.push(m);
    else if (old.kind !== m.kind) throw Errors.badRequest(KIND_ERROR[m.kind]);
    else kept.push({ id: old.id, caption: m.caption || null, sortOrder: m.sortOrder });
  }
  const wantedKeys = new Set(wanted.map((m) => m.fileKey));
  const removed = existing.media.filter((m) => touched.has(m.kind) && !wantedKeys.has(m.fileKey));
  const freedBytes = removed.reduce((sum, m) => sum + m.sizeBytes, 0n);

  const fresh = await verifyMedia(ownerId, added, freedBytes);
  const netBytes = fresh.reduce((sum, m) => sum + m.sizeBytes, 0n) - freedBytes;

  const updated = await prisma.$transaction(async (tx) => {
    if (removed.length) await tx.eulogyMedia.deleteMany({ where: { id: { in: removed.map((m) => m.id) } } });
    for (const k of kept) {
      await tx.eulogyMedia.update({ where: { id: k.id }, data: { caption: k.caption, sortOrder: k.sortOrder } });
    }
    if (fresh.length) {
      await tx.eulogyMedia.createMany({
        data: fresh.map((m) => ({
          eulogyId: existing.id,
          kind: m.kind,
          fileKey: m.fileKey,
          contentType: m.contentType,
          sizeBytes: m.sizeBytes,
          caption: m.caption || null,
          sortOrder: m.sortOrder,
        })),
      });
    }
    if (netBytes !== 0n) {
      await tx.user.update({ where: { id: ownerId }, data: { storageUsedBytes: { increment: netBytes } } });
    }
    return tx.eulogy.update({
      where: { id: existing.id },
      data: {
        ...(input.draftText !== undefined ? { draftText: input.draftText, version: { increment: 1 } } : {}),
        ...(input.message !== undefined ? { message: input.message || null } : {}),
      },
      include: withMedia,
    });
  });

  // Files are only removed from S3 after the DB change has committed.
  await Promise.all(removed.map((m) => deleteFile(m.fileKey)));
  return shapeEulogy(updated);
}

/** Regenerate from the original prompt answers, producing a new version. */
export async function regenerateEulogy(ownerId: string, eulogyId: string) {
  const existing = await findOwned(ownerId, eulogyId);
  await assertEulogyQuota(ownerId);
  const result = await generateEulogy({
    deceasedName: existing.deceasedName ?? 'the deceased', // older rows predate this column
    promptAnswers: existing.promptAnswers as Record<string, unknown>,
  });
  await recordEulogyGeneration(ownerId);
  const updated = await prisma.eulogy.update({
    where: { id: existing.id },
    data: { draftText: result.text, provider: result.provider, model: result.model, version: { increment: 1 } },
    include: withMedia,
  });
  return shapeEulogy(updated);
}

/** Deletes the eulogy, its photos/videos in S3 (best-effort), and refunds their storage. */
export async function deleteEulogy(ownerId: string, eulogyId: string) {
  const existing = await findOwned(ownerId, eulogyId);
  const mediaBytes = existing.media.reduce((sum, m) => sum + m.sizeBytes, 0n);
  await prisma.$transaction([
    prisma.eulogy.delete({ where: { id: existing.id } }), // cascades EulogyMedia rows
    ...(mediaBytes > 0n
      ? [prisma.user.update({ where: { id: ownerId }, data: { storageUsedBytes: { decrement: mediaBytes } } })]
      : []),
  ]);
  await Promise.all(existing.media.map((m) => deleteFile(m.fileKey)));
}

/**
 * GET /:eulogyId/pdf — stream a formatted PDF of the draft. Owner-only,
 * fully synchronous (pdfkit rendering is fast and in-process, no queue).
 * Mirrors vault.service.ts#downloadWrittenPdf's shape.
 */
export async function downloadEulogyPdf(ownerId: string, eulogyId: string) {
  const eulogy = await findOwned(ownerId, eulogyId);
  const owner = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { fullName: true },
  });

  const pdf = renderEulogyPdf({
    title: eulogy.deceasedName ?? 'Eulogy',
    bodyText: eulogy.draftText,
    createdAt: eulogy.createdAt,
    author: owner?.fullName ?? null,
  });

  const slug = (eulogy.deceasedName ?? 'eulogy')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'eulogy';

  return { filename: `${slug}.pdf`, pdf };
}

-- [ER-004] Eulogy photos, videos and personal message.
-- Purely additive: a nullable column on "Eulogy" and a new "EulogyMedia" table.
-- Existing eulogies are untouched (message NULL, no media).
--
-- Hand-trimmed: `prisma migrate dev` also proposed dropping/re-adding unrelated
-- foreign keys and the hand-written CapsuleDelivery unique index (schema drift
-- from raw-SQL migrations). Those statements were removed on purpose.

DO $$ BEGIN
  CREATE TYPE "EulogyMediaKind" AS ENUM ('PHOTO', 'VIDEO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Eulogy" ADD COLUMN IF NOT EXISTS "message" TEXT;

CREATE TABLE IF NOT EXISTS "EulogyMedia" (
    "id" UUID NOT NULL,
    "eulogyId" UUID NOT NULL,
    "kind" "EulogyMediaKind" NOT NULL,
    "fileKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL DEFAULT 0,
    "caption" VARCHAR(500),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EulogyMedia_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EulogyMedia_eulogyId_fkey" FOREIGN KEY ("eulogyId")
      REFERENCES "Eulogy"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "EulogyMedia_fileKey_key" ON "EulogyMedia"("fileKey");
CREATE INDEX IF NOT EXISTS "EulogyMedia_eulogyId_kind_sortOrder_idx" ON "EulogyMedia"("eulogyId", "kind", "sortOrder");

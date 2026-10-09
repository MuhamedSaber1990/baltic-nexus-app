ALTER TABLE "DuplicateCandidate" ADD COLUMN     "aiAt" TIMESTAMP(3),
ADD COLUMN     "aiConfidence" DOUBLE PRECISION,
ADD COLUMN     "aiModel" TEXT,
ADD COLUMN     "aiReason" TEXT,
ADD COLUMN     "aiVerdict" TEXT;

CREATE TABLE "AiOpinion" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "output" JSONB NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiOpinion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiOpinion_createdAt_idx" ON "AiOpinion"("createdAt");

CREATE UNIQUE INDEX "AiOpinion_kind_inputHash_key" ON "AiOpinion"("kind", "inputHash");


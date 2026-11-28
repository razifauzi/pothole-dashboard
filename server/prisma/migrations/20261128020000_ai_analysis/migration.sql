-- CreateEnum
CREATE TYPE "AiStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "DamageType" AS ENUM ('POTHOLE', 'CRACK', 'DEPRESSION', 'PATCH_FAILURE', 'SPEED_BUMP', 'MANHOLE', 'OTHER', 'NONE');

-- CreateEnum
CREATE TYPE "PhotoQuality" AS ENUM ('GOOD', 'POOR', 'UNUSABLE');

-- CreateTable
CREATE TABLE "AiAnalysis" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AiStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isPothole" BOOLEAN,
    "confidence" DOUBLE PRECISION,
    "damageType" "DamageType",
    "visualSeverity" "SeverityLevel",
    "photoQuality" "PhotoQuality",
    "description" TEXT,
    "rawResponse" JSONB,
    "lastError" TEXT,
    "analyzedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiAnalysis_reportId_key" ON "AiAnalysis"("reportId");

-- CreateIndex
CREATE INDEX "AiAnalysis_status_nextAttemptAt_idx" ON "AiAnalysis"("status", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE CASCADE ON UPDATE CASCADE;


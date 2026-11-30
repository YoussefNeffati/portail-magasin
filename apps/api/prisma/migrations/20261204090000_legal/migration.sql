-- CreateEnum
CREATE TYPE "LegalKind" AS ENUM ('HYGIENE', 'TIAC', 'CLAIM');

-- CreateEnum
CREATE TYPE "LegalStatus" AS ENUM ('DECLARED', 'FILE_OPENED', 'FORMAL_NOTICE', 'FOLLOW_UP_VISIT', 'ANALYSIS', 'COLLECTING_DOCUMENTS', 'BAILIFF_REPORT', 'SENT_TO_INSURER', 'COMPENSATED', 'DEDUCTIBLE_NO_ACTION', 'CLOSED');

-- CreateEnum
CREATE TYPE "SafetyActionStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'DONE');

-- CreateTable
CREATE TABLE "LegalCase" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "LegalKind" NOT NULL,
    "storeId" UUID NOT NULL,
    "status" "LegalStatus" NOT NULL DEFAULT 'DECLARED',
    "eventDate" DATE NOT NULL,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "insurerReference" TEXT,
    "compensationCents" INTEGER,
    "deductibleCents" INTEGER,
    "bailiffReport" BOOLEAN NOT NULL DEFAULT false,
    "closureReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HygieneInspection" (
    "caseId" UUID NOT NULL,
    "authority" TEXT NOT NULL,
    "authorityOther" TEXT,
    "inspectorName" TEXT NOT NULL,
    "controlTypes" TEXT[],
    "productsWithdrawn" TEXT,
    "documentsReceived" TEXT[],
    "announcedLevel" TEXT NOT NULL,
    "comment" TEXT,

    CONSTRAINT "HygieneInspection_pkey" PRIMARY KEY ("caseId")
);

-- CreateTable
CREATE TABLE "FoodPoisoningReport" (
    "caseId" UUID NOT NULL,
    "affectedCount" INTEGER NOT NULL,
    "suspectedProducts" TEXT NOT NULL,
    "productsSetAside" BOOLEAN NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "FoodPoisoningReport_pkey" PRIMARY KEY ("caseId")
);

-- CreateTable
CREATE TABLE "InsuranceClaim" (
    "caseId" UUID NOT NULL,
    "claimType" TEXT NOT NULL,
    "circumstances" TEXT NOT NULL,
    "estimatedAmountCents" INTEGER,
    "policeReportFiled" BOOLEAN NOT NULL DEFAULT false,
    "victimCategory" TEXT,
    "injuryNature" TEXT,
    "emergencyServicesCalled" BOOLEAN,
    "witnessesPresent" BOOLEAN,

    CONSTRAINT "InsuranceClaim_pkey" PRIMARY KEY ("caseId")
);

-- CreateTable
CREATE TABLE "LegalEvent" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" "LegalStatus",
    "authorId" UUID,
    "authorLabel" TEXT NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "text" TEXT,
    "visibleToStore" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalAttachment" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyCommissionAction" (
    "id" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "commissionDate" DATE NOT NULL,
    "action" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "SafetyActionStatus" NOT NULL DEFAULT 'TODO',
    "lastComment" TEXT,
    "updatedBy" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyCommissionAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LegalCase_number_key" ON "LegalCase"("number");

-- CreateIndex
CREATE INDEX "LegalCase_storeId_kind_status_createdAt_idx" ON "LegalCase"("storeId", "kind", "status", "createdAt");

-- CreateIndex
CREATE INDEX "LegalCase_kind_createdAt_idx" ON "LegalCase"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "LegalEvent_caseId_visibleToStore_createdAt_idx" ON "LegalEvent"("caseId", "visibleToStore", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LegalAttachment_storageKey_key" ON "LegalAttachment"("storageKey");

-- CreateIndex
CREATE INDEX "LegalAttachment_caseId_idx" ON "LegalAttachment"("caseId");

-- CreateIndex
CREATE INDEX "SafetyCommissionAction_storeId_status_dueDate_idx" ON "SafetyCommissionAction"("storeId", "status", "dueDate");

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HygieneInspection" ADD CONSTRAINT "HygieneInspection_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FoodPoisoningReport" ADD CONSTRAINT "FoodPoisoningReport_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalEvent" ADD CONSTRAINT "LegalEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalAttachment" ADD CONSTRAINT "LegalAttachment_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCommissionAction" ADD CONSTRAINT "SafetyCommissionAction_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Contrôles ──────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_amounts" CHECK (
  ("compensationCents" IS NULL OR "compensationCents" >= 0) AND ("deductibleCents" IS NULL OR "deductibleCents" >= 0)
);
ALTER TABLE "FoodPoisoningReport" ADD CONSTRAINT "FoodPoisoningReport_count" CHECK ("affectedCount" > 0);

-- ─── Droits par défaut (docs/04 « Droits », prompt 06) ──────────────────────────────────────────
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('STORE', 'legal.declare', CURRENT_TIMESTAMP),
  ('MRDR', 'legal.declare', CURRENT_TIMESTAMP),
  ('MRDR', 'legal.view', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'legal.view', CURRENT_TIMESTAMP),
  ('DIRECTION', 'legal.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'legal.view', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'legal.edit', CURRENT_TIMESTAMP),
  ('DIRECTION', 'legal.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'legal.edit', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'legal.analytics', CURRENT_TIMESTAMP),
  ('DIRECTION', 'legal.analytics', CURRENT_TIMESTAMP),
  ('ADMIN', 'legal.analytics', CURRENT_TIMESTAMP);

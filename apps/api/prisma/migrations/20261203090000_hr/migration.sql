-- CreateEnum
CREATE TYPE "SanctionStatus" AS ENUM ('NEW', 'HR_ANALYSIS', 'INFO_REQUESTED', 'CONVOCATION_SENT', 'INTERVIEW_DONE', 'SANCTION_NOTIFIED', 'CLOSED_NO_ACTION');

-- CreateEnum
CREATE TYPE "SanctionDecision" AS ENUM ('REMINDER', 'WARNING', 'SUSPENSION', 'OTHER');

-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('DECLARED', 'IN_FOLLOW_UP', 'CLOSED');

-- CreateTable
CREATE TABLE "DisciplinaryRequest" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "employeeFirstName" TEXT NOT NULL,
    "employeeLastName" TEXT NOT NULL,
    "employeeJobTitle" TEXT NOT NULL,
    "employeeNumber" TEXT,
    "misconductCodes" TEXT[],
    "factsDate" DATE NOT NULL,
    "findingDate" DATE NOT NULL,
    "amountCents" INTEGER,
    "description" TEXT,
    "seriousMisconduct" BOOLEAN NOT NULL DEFAULT false,
    "status" "SanctionStatus" NOT NULL DEFAULT 'NEW',
    "decision" "SanctionDecision",
    "decisionDetail" TEXT,
    "convocationDate" DATE,
    "interviewDate" DATE,
    "interviewCompanion" TEXT,
    "interviewSummary" TEXT,
    "proposedSanction" TEXT,
    "notifiedAt" DATE,
    "closureReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "sourceDiscrepancyId" UUID,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisciplinaryRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisciplinaryEvent" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "status" "SanctionStatus",
    "authorId" UUID,
    "authorLabel" TEXT NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT,
    "visibleToStore" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisciplinaryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisciplinaryAttachment" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisciplinaryAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisciplinaryAlert" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "ruleId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisciplinaryAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaborInspectionVisit" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "visitDate" DATE NOT NULL,
    "visitTime" TEXT NOT NULL,
    "inspectorName" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "status" "InspectionStatus" NOT NULL DEFAULT 'DECLARED',
    "closedAt" TIMESTAMP(3),
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LaborInspectionVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionFollowUp" (
    "id" UUID NOT NULL,
    "visitId" UUID NOT NULL,
    "status" "InspectionStatus" NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" UUID NOT NULL,
    "author" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InspectionFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DisciplinaryRequest_number_key" ON "DisciplinaryRequest"("number");

-- CreateIndex
CREATE INDEX "DisciplinaryRequest_storeId_status_createdAt_idx" ON "DisciplinaryRequest"("storeId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DisciplinaryRequest_status_closedAt_idx" ON "DisciplinaryRequest"("status", "closedAt");

-- CreateIndex
CREATE INDEX "DisciplinaryEvent_requestId_visibleToStore_createdAt_idx" ON "DisciplinaryEvent"("requestId", "visibleToStore", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DisciplinaryAttachment_storageKey_key" ON "DisciplinaryAttachment"("storageKey");

-- CreateIndex
CREATE INDEX "DisciplinaryAttachment_requestId_idx" ON "DisciplinaryAttachment"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "DisciplinaryAlert_requestId_ruleId_key" ON "DisciplinaryAlert"("requestId", "ruleId");

-- CreateIndex
CREATE UNIQUE INDEX "LaborInspectionVisit_number_key" ON "LaborInspectionVisit"("number");

-- CreateIndex
CREATE INDEX "LaborInspectionVisit_storeId_visitDate_idx" ON "LaborInspectionVisit"("storeId", "visitDate");

-- CreateIndex
CREATE INDEX "InspectionFollowUp_visitId_idx" ON "InspectionFollowUp"("visitId");

-- AddForeignKey
ALTER TABLE "DisciplinaryRequest" ADD CONSTRAINT "DisciplinaryRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplinaryEvent" ADD CONSTRAINT "DisciplinaryEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DisciplinaryRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplinaryAttachment" ADD CONSTRAINT "DisciplinaryAttachment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DisciplinaryRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisciplinaryAlert" ADD CONSTRAINT "DisciplinaryAlert_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DisciplinaryRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaborInspectionVisit" ADD CONSTRAINT "LaborInspectionVisit_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionFollowUp" ADD CONSTRAINT "InspectionFollowUp_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "LaborInspectionVisit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Contrôles ──────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "DisciplinaryRequest" ADD CONSTRAINT "DisciplinaryRequest_dates" CHECK ("findingDate" >= "factsDate");
ALTER TABLE "DisciplinaryRequest" ADD CONSTRAINT "DisciplinaryRequest_amount" CHECK ("amountCents" IS NULL OR "amountCents" >= 0);

-- ─── Droits par défaut (prompt 05, tâche 7 ; docs/06 A8) ────────────────────────────────────────
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('STORE', 'hr.sanction.create', CURRENT_TIMESTAMP),
  ('MRDR', 'hr.sanction.create', CURRENT_TIMESTAMP),
  ('MRDR', 'hr.sanction.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.sanction.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.sanction.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.sanction.process', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.sanction.process', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.sanction.stats', CURRENT_TIMESTAMP),
  ('DIRECTION', 'hr.sanction.stats', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.sanction.stats', CURRENT_TIMESTAMP),
  ('STORE', 'hr.inspection.declare', CURRENT_TIMESTAMP),
  ('MRDR', 'hr.inspection.declare', CURRENT_TIMESTAMP),
  ('MRDR', 'hr.inspection.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.inspection.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.inspection.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.inspection.process', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.inspection.process', CURRENT_TIMESTAMP);

-- ─── Paramètres (questions E1, E2) ──────────────────────────────────────────────────────────────
-- Manquements de docs/04 ; les pièces demandées par manquement sont à saisir par la RH.
-- Aucune règle d'alerte ni durée de conservation : à fixer une fois validées (E1, E2).
INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES
  ('hr.misconducts', '[{"code": "THEFT", "label": "Vol", "documents": [], "withAmount": true, "isActive": true}, {"code": "ABSENCE", "label": "Absence", "documents": [], "withAmount": false, "isActive": true}, {"code": "SHELF", "label": "Rayon (tenue, mise en rayon)", "documents": [], "withAmount": false, "isActive": true}, {"code": "HYGIENE", "label": "Hygiène", "documents": [], "withAmount": false, "isActive": true}, {"code": "INSUBORDINATION", "label": "Insubordination", "documents": [], "withAmount": false, "isActive": true}, {"code": "BEHAVIOUR", "label": "Comportement", "documents": [], "withAmount": false, "isActive": true}, {"code": "CASH_DISCREPANCY", "label": "Écart de caisse", "documents": [], "withAmount": true, "isActive": true}, {"code": "DISCOUNT", "label": "Remise", "documents": [], "withAmount": true, "isActive": true}, {"code": "HR_MANAGEMENT", "label": "Gestion RH", "documents": [], "withAmount": false, "isActive": true}]', CURRENT_TIMESTAMP),
  ('hr.alertRules', '[]', CURRENT_TIMESTAMP),
  ('hr.alertHour', '8', CURRENT_TIMESTAMP),
  ('hr.sanctionRetentionMonths', 'null', CURRENT_TIMESTAMP),
  ('hr.inspectionRetentionMonths', 'null', CURRENT_TIMESTAMP),
  ('hr.notify', '{"hrService": true, "hrOfficer": true, "store": true, "regionalManager": true, "regionalDirector": true}', CURRENT_TIMESTAMP);

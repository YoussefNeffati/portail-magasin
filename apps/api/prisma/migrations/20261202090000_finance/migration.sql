-- CreateEnum
CREATE TYPE "DiscrepancyReason" AS ENUM ('CASH_JUSTIFIED', 'CASH_TO_JUSTIFY', 'SMART_SAFE_JUSTIFIED');

-- CreateEnum
CREATE TYPE "SafeFundMovementType" AS ENUM ('CHANGE_ORDER', 'SCO_EMPTYING', 'FDC_EMPTYING', 'DISCREPANCY', 'THEFT');

-- CreateEnum
CREATE TYPE "FinanceAuditStatus" AS ENUM ('DRAFT', 'VALIDATED');

-- CreateEnum
CREATE TYPE "AuditLevel" AS ENUM ('SATISFACTORY', 'TO_IMPROVE', 'UNSATISFACTORY');

-- CreateEnum
CREATE TYPE "ActionPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "ActionStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'DONE', 'ABANDONED');

-- CreateTable
CREATE TABLE "CashDiscrepancy" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" "DiscrepancyReason" NOT NULL,
    "comment" TEXT,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "recipients" TEXT[],
    "copies" TEXT[],
    "summaryKey" TEXT NOT NULL,
    "outboxId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashDiscrepancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashDiscrepancyAttachment" (
    "id" UUID NOT NULL,
    "discrepancyId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashDiscrepancyAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafeFundReference" (
    "id" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "referenceCents" INTEGER NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafeFundReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafeFundMovement" (
    "id" UUID NOT NULL,
    "referenceId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "type" "SafeFundMovementType" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "comment" TEXT,
    "createdById" UUID NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafeFundMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceAuditModel" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "createdById" UUID,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceAuditModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceAudit" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "modelId" UUID NOT NULL,
    "modelSnapshot" JSONB NOT NULL,
    "auditDate" DATE NOT NULL,
    "auditorId" UUID NOT NULL,
    "auditorName" TEXT NOT NULL,
    "status" "FinanceAuditStatus" NOT NULL DEFAULT 'DRAFT',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "generalComment" TEXT,
    "thresholds" JSONB,
    "scoreBp" INTEGER,
    "level" "AuditLevel",
    "compliantCount" INTEGER NOT NULL DEFAULT 0,
    "nonCompliantCount" INTEGER NOT NULL DEFAULT 0,
    "criticalItems" TEXT[],
    "validatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditActionPlan" (
    "id" UUID NOT NULL,
    "auditId" UUID NOT NULL,
    "itemKey" TEXT,
    "action" TEXT NOT NULL,
    "priority" "ActionPriority" NOT NULL,
    "dueDate" DATE NOT NULL,
    "owner" TEXT NOT NULL,
    "status" "ActionStatus" NOT NULL DEFAULT 'TODO',
    "createdById" UUID NOT NULL,
    "dueNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditActionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberCounter" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "NumberCounter_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "CashDiscrepancy_number_key" ON "CashDiscrepancy"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CashDiscrepancy_outboxId_key" ON "CashDiscrepancy"("outboxId");

-- CreateIndex
CREATE INDEX "CashDiscrepancy_storeId_date_idx" ON "CashDiscrepancy"("storeId", "date");

-- CreateIndex
CREATE INDEX "CashDiscrepancy_date_idx" ON "CashDiscrepancy"("date");

-- CreateIndex
CREATE UNIQUE INDEX "CashDiscrepancyAttachment_storageKey_key" ON "CashDiscrepancyAttachment"("storageKey");

-- CreateIndex
CREATE INDEX "CashDiscrepancyAttachment_discrepancyId_idx" ON "CashDiscrepancyAttachment"("discrepancyId");

-- CreateIndex
CREATE INDEX "SafeFundReference_year_idx" ON "SafeFundReference"("year");

-- CreateIndex
CREATE UNIQUE INDEX "SafeFundReference_storeId_year_key" ON "SafeFundReference"("storeId", "year");

-- CreateIndex
CREATE INDEX "SafeFundMovement_referenceId_date_idx" ON "SafeFundMovement"("referenceId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAuditModel_version_key" ON "FinanceAuditModel"("version");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAudit_number_key" ON "FinanceAudit"("number");

-- CreateIndex
CREATE INDEX "FinanceAudit_storeId_auditDate_idx" ON "FinanceAudit"("storeId", "auditDate");

-- CreateIndex
CREATE INDEX "FinanceAudit_status_auditDate_idx" ON "FinanceAudit"("status", "auditDate");

-- CreateIndex
CREATE INDEX "AuditActionPlan_auditId_idx" ON "AuditActionPlan"("auditId");

-- CreateIndex
CREATE INDEX "AuditActionPlan_status_dueDate_idx" ON "AuditActionPlan"("status", "dueDate");

-- AddForeignKey
ALTER TABLE "CashDiscrepancy" ADD CONSTRAINT "CashDiscrepancy_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashDiscrepancyAttachment" ADD CONSTRAINT "CashDiscrepancyAttachment_discrepancyId_fkey" FOREIGN KEY ("discrepancyId") REFERENCES "CashDiscrepancy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafeFundReference" ADD CONSTRAINT "SafeFundReference_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafeFundMovement" ADD CONSTRAINT "SafeFundMovement_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "SafeFundReference"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceAudit" ADD CONSTRAINT "FinanceAudit_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceAudit" ADD CONSTRAINT "FinanceAudit_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "FinanceAuditModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditActionPlan" ADD CONSTRAINT "AuditActionPlan_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "FinanceAudit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Contrôles ──────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "CashDiscrepancy" ADD CONSTRAINT "CashDiscrepancy_amount_not_zero" CHECK ("amountCents" <> 0);
ALTER TABLE "CashDiscrepancyAttachment" ADD CONSTRAINT "CashDiscrepancyAttachment_size" CHECK ("size" > 0 AND "size" <= 3145728);
ALTER TABLE "SafeFundReference" ADD CONSTRAINT "SafeFundReference_amount_positive" CHECK ("referenceCents" >= 0);
ALTER TABLE "SafeFundMovement" ADD CONSTRAINT "SafeFundMovement_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "FinanceAudit" ADD CONSTRAINT "FinanceAudit_score_range" CHECK ("scoreBp" IS NULL OR "scoreBp" BETWEEN 0 AND 10000);

-- Un modèle d'audit publié n'est jamais modifié : toute évolution crée une nouvelle version.
CREATE FUNCTION finance_audit_model_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Une version du modèle d''audit n''est pas modifiable (opération % refusée).', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finance_audit_model_no_update_delete
  BEFORE UPDATE OR DELETE ON "FinanceAuditModel"
  FOR EACH ROW EXECUTE FUNCTION finance_audit_model_immutable();

-- ─── Droits par défaut (docs/03, docs/04 « Qui peut quoi ») ─────────────────────────────────────
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('STORE', 'finance.discrepancy.create', CURRENT_TIMESTAMP),
  ('MRDR', 'finance.discrepancy.create', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.discrepancy.create', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.discrepancy.create', CURRENT_TIMESTAMP),
  ('MRDR', 'finance.discrepancy.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.discrepancy.view', CURRENT_TIMESTAMP),
  ('DIRECTION', 'finance.discrepancy.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.discrepancy.view', CURRENT_TIMESTAMP),
  ('STORE', 'finance.safefund.view', CURRENT_TIMESTAMP),
  ('MRDR', 'finance.safefund.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.safefund.view', CURRENT_TIMESTAMP),
  ('DIRECTION', 'finance.safefund.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.safefund.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.safefund.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.safefund.edit', CURRENT_TIMESTAMP),
  ('STORE', 'finance.audit.view', CURRENT_TIMESTAMP),
  ('MRDR', 'finance.audit.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.audit.view', CURRENT_TIMESTAMP),
  ('DIRECTION', 'finance.audit.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.audit.view', CURRENT_TIMESTAMP),
  ('MRDR', 'finance.audit.create', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.audit.create', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.audit.create', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'finance.audit.model.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'finance.audit.model.edit', CURRENT_TIMESTAMP);

-- ─── Paramètres par défaut (questions D1, D2, F2 : à faire valider) ─────────────────────────────
INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES
  ('finance.discrepancy.copyRegionalManagers', 'true', CURRENT_TIMESTAMP),
  ('finance.audit.thresholds', '{"satisfactoryMinBp": 9000, "toImproveMinBp": 7000}', CURRENT_TIMESTAMP),
  ('finance.audit.storeSeesActionPlans', 'false', CURRENT_TIMESTAMP);

-- Modèle d'audit initial, générique et fictif, à remplacer par la grille validée par la finance (D2).
INSERT INTO "FinanceAuditModel" ("id", "version", "name", "sections", "createdBy", "createdAt") VALUES
  (gen_random_uuid(), 1, 'Grille d''audit financier (initiale, à valider)', '[{"key": "caisse", "title": "Caisse et encaissement", "items": [{"key": "caisse-fond-compte", "label": "Le fond de caisse est compté et conforme à l’ouverture", "type": "COMPLIANCE", "critical": true, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}, {"key": "caisse-ecarts-declares", "label": "Les écarts de caisse du mois sont déclarés dans le portail", "type": "COMPLIANCE", "critical": false, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}, {"key": "caisse-annulations", "label": "Les annulations de ticket sont signées par un responsable", "type": "YES_NO", "critical": false, "options": [], "expected": "YES", "expectedCents": null, "toleranceCents": 0, "help": null}]}, {"key": "coffre", "title": "Coffre et fonds de coffre", "items": [{"key": "coffre-ferme", "label": "Le coffre est fermé et la combinaison réservée aux personnes habilitées", "type": "COMPLIANCE", "critical": true, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}, {"key": "coffre-ecart", "label": "Écart constaté sur le fonds de coffre (en euros)", "type": "AMOUNT", "critical": false, "options": [], "expected": null, "expectedCents": 0, "toleranceCents": 0, "help": "0 si le fonds compté correspond au fonds attendu."}, {"key": "coffre-registre", "label": "Le registre des mouvements est tenu à jour", "type": "COMPLIANCE", "critical": false, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}]}, {"key": "procedures", "title": "Procédures", "items": [{"key": "procedures-remise", "label": "Fréquence des remises en banque", "type": "CHOICE", "critical": false, "options": ["Quotidienne", "Deux fois par semaine", "Hebdomadaire"], "expected": "Quotidienne", "expectedCents": null, "toleranceCents": 0, "help": null}, {"key": "procedures-affichage", "label": "Les procédures de caisse sont affichées", "type": "COMPLIANCE", "critical": false, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}, {"key": "procedures-observations", "label": "Observations générales", "type": "TEXT", "critical": false, "options": [], "expected": null, "expectedCents": null, "toleranceCents": 0, "help": null}]}]', 'Migration', CURRENT_TIMESTAMP);

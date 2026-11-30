-- CreateEnum
CREATE TYPE "InterventionService" AS ENUM ('TECHNICAL', 'IT', 'LEGAL_COOWNERSHIP');

-- CreateEnum
CREATE TYPE "Urgency" AS ENUM ('BLOCKING', 'VERY_URGENT', 'URGENT', 'STANDARD', 'EQUIPMENT_ORDER');

-- CreateEnum
CREATE TYPE "InterventionStatus" AS ENUM ('NEW', 'ACCEPTED', 'TO_CLARIFY', 'REFUSED', 'INTERVENTION_REQUESTED', 'AWAITING_QUOTE', 'QUOTE_APPROVED_INTERVENTION', 'DONE_AWAITING_INVOICE', 'DONE_UNDER_CONTRACT', 'DONE_INVOICED', 'CANCELLED', 'STANDBY');

-- CreateEnum
CREATE TYPE "AttachmentKind" AS ENUM ('PHOTO', 'QUOTE', 'INVOICE', 'WORK_ORDER', 'OTHER');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "InterventionRequest" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "service" "InterventionService" NOT NULL,
    "breakdownType" TEXT NOT NULL,
    "urgency" "Urgency" NOT NULL,
    "description" TEXT NOT NULL,
    "comment" TEXT,
    "status" "InterventionStatus" NOT NULL DEFAULT 'NEW',
    "statusReason" TEXT,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "providerId" UUID,
    "deadline" DATE,
    "activity" TEXT,
    "amountExcludingTaxCents" INTEGER,
    "startDate" DATE,
    "endDate" DATE,
    "arrivalAt" TIMESTAMP(3),
    "departureAt" TIMESTAMP(3),
    "qualityRating" INTEGER,
    "hqComment" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "InterventionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterventionEvent" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "authorId" UUID,
    "authorLabel" TEXT NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT,
    "data" JSONB,
    "visibleToStore" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterventionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterventionAttachment" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "kind" "AttachmentKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "scanStatus" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "visibleToStore" BOOLEAN NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterventionAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "receivedAt" DATE NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'PENDING',
    "attachmentId" UUID,
    "createdById" UUID NOT NULL,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "attachmentId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentValidation" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "validatedById" UUID NOT NULL,
    "validatedBy" TEXT NOT NULL,
    "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentValidation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkOrder" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "recipients" TEXT[],
    "fromAddress" TEXT,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "attachmentId" UUID NOT NULL,
    "outboxId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reminder" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "doneAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailOutbox" (
    "id" UUID NOT NULL,
    "sender" TEXT NOT NULL,
    "fromAddress" TEXT,
    "to" TEXT[],
    "cc" TEXT[],
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "attachments" JSONB,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 6,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InterventionRequest_number_key" ON "InterventionRequest"("number");

-- CreateIndex
CREATE INDEX "InterventionRequest_storeId_status_createdAt_idx" ON "InterventionRequest"("storeId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "InterventionRequest_status_createdAt_idx" ON "InterventionRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "InterventionRequest_providerId_idx" ON "InterventionRequest"("providerId");

-- CreateIndex
CREATE INDEX "InterventionEvent_requestId_createdAt_idx" ON "InterventionEvent"("requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InterventionAttachment_storageKey_key" ON "InterventionAttachment"("storageKey");

-- CreateIndex
CREATE INDEX "InterventionAttachment_requestId_idx" ON "InterventionAttachment"("requestId");

-- CreateIndex
CREATE INDEX "Quote_requestId_idx" ON "Quote"("requestId");

-- CreateIndex
CREATE INDEX "Invoice_requestId_idx" ON "Invoice"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentValidation_invoiceId_step_key" ON "PaymentValidation"("invoiceId", "step");

-- CreateIndex
CREATE UNIQUE INDEX "WorkOrder_outboxId_key" ON "WorkOrder"("outboxId");

-- CreateIndex
CREATE INDEX "WorkOrder_requestId_idx" ON "WorkOrder"("requestId");

-- CreateIndex
CREATE INDEX "Reminder_dueAt_doneAt_idx" ON "Reminder"("dueAt", "doneAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "MailOutbox_status_nextAttemptAt_idx" ON "MailOutbox"("status", "nextAttemptAt");

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionEvent" ADD CONSTRAINT "InterventionEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterventionAttachment" ADD CONSTRAINT "InterventionAttachment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentValidation" ADD CONSTRAINT "PaymentValidation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "InterventionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Séquence globale des numéros de DI (docs/04) ───────────────────────────────────────────────
-- nextval() est atomique : deux créations simultanées n'obtiennent jamais la même valeur.
-- Point de départ ajustable à la bascule (ALTER SEQUENCE … RESTART WITH …), question C4.
CREATE SEQUENCE intervention_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

-- ─── Chronologie des dossiers non modifiable ────────────────────────────────────────────────────
CREATE FUNCTION intervention_event_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La chronologie d''un dossier n''est pas modifiable (opération % refusée).', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER intervention_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "InterventionEvent"
  FOR EACH ROW EXECUTE FUNCTION intervention_event_immutable();

-- Montants positifs, note de 1 à 5.
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_amount_positive"
  CHECK ("amountExcludingTaxCents" IS NULL OR "amountExcludingTaxCents" >= 0);
ALTER TABLE "InterventionRequest" ADD CONSTRAINT "InterventionRequest_quality_range"
  CHECK ("qualityRating" IS NULL OR "qualityRating" BETWEEN 1 AND 5);
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_amount_positive" CHECK ("amountCents" >= 0);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_amount_positive" CHECK ("amountCents" >= 0);
ALTER TABLE "PaymentValidation" ADD CONSTRAINT "PaymentValidation_step_range" CHECK ("step" IN (1, 2));

-- ─── Paramètres par défaut (docs/04, questions C1, C2, F4) ──────────────────────────────────────
INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES
  ('interventions.blockThreshold', '5', CURRENT_TIMESTAMP),
  ('interventions.paymentStep2ThresholdCents', 'null', CURRENT_TIMESTAMP),
  ('interventions.photoMaxBytes', '2000000', CURRENT_TIMESTAMP),
  ('interventions.breakdownTypes', '{
    "TECHNICAL": ["Électricité", "Porte automatique / rideau", "Froid (meuble, chambre froide)", "Plomberie / fuite", "Serrurerie", "Vidéosurveillance / alarme", "Informatique / caisse", "Éclairage", "Climatisation / chauffage", "Bâtiment (sol, plafond, vitrage)", "Copropriété / bailleur", "Autre"],
    "IT": ["Caisse / encaissement", "Imprimante / étiqueteuse", "Réseau / Wi-Fi", "Poste / PC", "Téléphonie", "Accès / mot de passe", "Logiciel", "Autre"],
    "LEGAL_COOWNERSHIP": ["Copropriété / bailleur", "Autre"]
  }', CURRENT_TIMESTAMP),
  ('mail.noReply', 'null', CURRENT_TIMESTAMP);

-- CreateEnum
CREATE TYPE "PersonRole" AS ENUM ('REGIONAL_MANAGER', 'REGIONAL_DIRECTOR', 'HR_OFFICER', 'HEADQUARTERS');

-- CreateEnum
CREATE TYPE "ProviderService" AS ENUM ('TECHNICAL', 'IT');

-- CreateEnum
CREATE TYPE "EquipmentCondition" AS ENUM ('IN_SERVICE', 'FAULTY', 'OUT_OF_SERVICE', 'REMOVED');

-- CreateEnum
CREATE TYPE "ImportKind" AS ENUM ('STORES', 'PEOPLE', 'PROVIDERS', 'EQUIPMENT');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEWED', 'APPLIED');

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "collectiveAgreement" TEXT,
ADD COLUMN     "deactivatedAt" TIMESTAMP(3),
ADD COLUMN     "deactivationReason" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "hrOfficerId" UUID,
ADD COLUMN     "mutualInsuranceScheme" TEXT,
ADD COLUMN     "openingHours" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "regionalManagerId" UUID,
ADD COLUMN     "tradeName" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "personId" UUID;

-- CreateTable
CREATE TABLE "Person" (
    "id" UUID NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "PersonRole" NOT NULL,
    "jobTitle" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "banner" "Banner",
    "legalEntityId" UUID,
    "managerId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Provider" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "service" "ProviderService" NOT NULL,
    "specialties" TEXT[],
    "phone" TEXT,
    "notes" TEXT,
    "legalEntityId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderContact" (
    "id" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "legalEntityId" UUID,

    CONSTRAINT "ProviderContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderDispatchEmail" (
    "id" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "legalEntityId" UUID,

    CONSTRAINT "ProviderDispatchEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "condition" "EquipmentCondition" NOT NULL DEFAULT 'IN_SERVICE',
    "location" TEXT,
    "installedAt" DATE,
    "warrantyEndsAt" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" UUID NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PREVIEWED',
    "fileName" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "rows" JSONB NOT NULL,
    "errorCount" INTEGER NOT NULL,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Person_email_key" ON "Person"("email");

-- CreateIndex
CREATE INDEX "Person_role_idx" ON "Person"("role");

-- CreateIndex
CREATE INDEX "Person_managerId_idx" ON "Person"("managerId");

-- CreateIndex
CREATE INDEX "Person_legalEntityId_idx" ON "Person"("legalEntityId");

-- CreateIndex
CREATE INDEX "Provider_service_idx" ON "Provider"("service");

-- CreateIndex
CREATE INDEX "Provider_legalEntityId_idx" ON "Provider"("legalEntityId");

-- CreateIndex
CREATE INDEX "ProviderContact_providerId_idx" ON "ProviderContact"("providerId");

-- CreateIndex
CREATE INDEX "ProviderDispatchEmail_providerId_idx" ON "ProviderDispatchEmail"("providerId");

-- CreateIndex
CREATE INDEX "Equipment_storeId_idx" ON "Equipment"("storeId");

-- CreateIndex
CREATE INDEX "ImportBatch_createdById_idx" ON "ImportBatch"("createdById");

-- CreateIndex
CREATE INDEX "Store_regionalManagerId_idx" ON "Store"("regionalManagerId");

-- CreateIndex
CREATE INDEX "Store_isActive_idx" ON "Store"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "User_personId_key" ON "User"("personId");

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_regionalManagerId_fkey" FOREIGN KEY ("regionalManagerId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_hrOfficerId_fkey" FOREIGN KEY ("hrOfficerId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Provider" ADD CONSTRAINT "Provider_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderContact" ADD CONSTRAINT "ProviderContact_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderContact" ADD CONSTRAINT "ProviderContact_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderDispatchEmail" ADD CONSTRAINT "ProviderDispatchEmail_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderDispatchEmail" ADD CONSTRAINT "ProviderDispatchEmail_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─── Contraintes de cohérence vérifiées par la base elle-même ───────────────────────────────────
-- E-mails normalisés en minuscules (l'unicité est donc insensible à la casse).
ALTER TABLE "Person" ADD CONSTRAINT "Person_email_lowercase" CHECK ("email" IS NULL OR "email" = lower("email"));
ALTER TABLE "Store" ADD CONSTRAINT "Store_email_lowercase" CHECK ("email" IS NULL OR "email" = lower("email"));
ALTER TABLE "ProviderDispatchEmail" ADD CONSTRAINT "ProviderDispatchEmail_email_lowercase" CHECK ("email" = lower("email"));
-- Un MR ou un DR appartient à une entité (docs/03, règle 11).
ALTER TABLE "Person" ADD CONSTRAINT "Person_manager_entity_required"
  CHECK ("role" NOT IN ('REGIONAL_MANAGER', 'REGIONAL_DIRECTOR') OR "legalEntityId" IS NOT NULL);

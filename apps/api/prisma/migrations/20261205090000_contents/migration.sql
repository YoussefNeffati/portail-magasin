-- CreateTable
CREATE TABLE "ContentPage" (
    "id" UUID NOT NULL,
    "space" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "banner" "Banner",
    "order" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentVersion" (
    "id" UUID NOT NULL,
    "pageId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "banner" "Banner",
    "storeId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "documentDate" DATE NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Training" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "audience" TEXT NOT NULL DEFAULT '',
    "durationHours" INTEGER,
    "reference" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Training_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffRequest" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "trainingId" UUID,
    "jobTitle" TEXT,
    "headcount" INTEGER,
    "desiredDate" DATE,
    "details" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "response" TEXT,
    "createdById" UUID NOT NULL,
    "declarantName" TEXT,
    "declarantRole" TEXT,
    "viaSharedAccount" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "banner" "Banner",
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecentItem" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecentItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPreference" (
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("userId","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContentPage_space_slug_key" ON "ContentPage"("space", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "ContentVersion_pageId_version_key" ON "ContentVersion"("pageId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Document_storageKey_key" ON "Document"("storageKey");

-- CreateIndex
CREATE INDEX "Document_type_storeId_createdAt_idx" ON "Document"("type", "storeId", "createdAt");

-- CreateIndex
CREATE INDEX "StaffRequest_storeId_status_createdAt_idx" ON "StaffRequest"("storeId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "RecentItem_userId_viewedAt_idx" ON "RecentItem"("userId", "viewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecentItem_userId_type_resourceId_key" ON "RecentItem"("userId", "type", "resourceId");

-- AddForeignKey
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "ContentPage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRequest" ADD CONSTRAINT "StaffRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffRequest" ADD CONSTRAINT "StaffRequest_trainingId_fkey" FOREIGN KEY ("trainingId") REFERENCES "Training"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Une version de contenu n'est jamais modifiée : le retour arrière crée une nouvelle version.
CREATE FUNCTION content_version_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Une version de contenu n''est pas modifiable (opération % refusée).', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER content_version_no_update_delete
  BEFORE UPDATE OR DELETE ON "ContentVersion"
  FOR EACH ROW EXECUTE FUNCTION content_version_immutable();

-- ─── Droits par défaut (docs/03 « content.edit », prompt 07) ────────────────────────────────────
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('HQ_HR', 'content.edit', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'content.edit', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'content.edit', CURRENT_TIMESTAMP),
  ('HQ_IT', 'content.edit', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'content.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'content.edit', CURRENT_TIMESTAMP),
  ('STORE', 'hr.requests.create', CURRENT_TIMESTAMP),
  ('MRDR', 'hr.requests.create', CURRENT_TIMESTAMP),
  ('HQ_HR', 'hr.requests.process', CURRENT_TIMESTAMP),
  ('ADMIN', 'hr.requests.process', CURRENT_TIMESTAMP);

-- ─── Catalogue des formations (intitulés de docs/04 ; publics, durées et références à compléter)
INSERT INTO "Training" ("id", "title", "category", "updatedAt") VALUES
  (gen_random_uuid(), 'Hygiène (HACCP)', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Sécurité à l’embauche', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Incendie', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Transpalette', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Gestes et postures', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Sauveteur secouriste du travail (SST)', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Vente d’alcool', 'MANDATORY', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Management', 'DEVELOPMENT', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Recrutement', 'DEVELOPMENT', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Tutorat', 'DEVELOPMENT', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Accueil client', 'DEVELOPMENT', CURRENT_TIMESTAMP);

-- ─── Préférences de notification par défaut (par profil, modifiables par l'administrateur) ─────
INSERT INTO "Setting" ("key", "value", "updatedAt") VALUES
  ('notifications.defaults', '{"mail": true, "digest": false}', CURRENT_TIMESTAMP);

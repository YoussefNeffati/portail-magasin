-- CreateEnum
CREATE TYPE "Banner" AS ENUM ('FRANPRIX', 'MONOP');

-- CreateEnum
CREATE TYPE "UserKind" AS ENUM ('PERSON', 'STORE_ACCOUNT');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STORE', 'HQ_HR', 'HQ_LEGAL', 'HQ_TECH', 'HQ_IT', 'HQ_FINANCE', 'HQ_CONSULT', 'MRDR', 'DIRECTION', 'ADMIN');

-- CreateEnum
CREATE TYPE "Space" AS ENUM ('HR', 'LEGAL', 'TECHNICAL', 'IT', 'FINANCE');

-- CreateEnum
CREATE TYPE "SessionStage" AS ENUM ('MFA_REQUIRED', 'MFA_ENROLLMENT_REQUIRED', 'ACTIVE');

-- CreateEnum
CREATE TYPE "AuthTokenPurpose" AS ENUM ('ACTIVATION', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILURE');

-- CreateTable
CREATE TABLE "LegalEntity" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Store" (
    "id" UUID NOT NULL,
    "gescode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "banner" "Banner" NOT NULL,
    "legalEntityId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "kind" "UserKind" NOT NULL,
    "login" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "passwordHash" TEXT,
    "passwordChangedAt" TIMESTAMP(3),
    "secretRotatedAt" TIMESTAMP(3),
    "mfaSecretEnc" TEXT,
    "mfaPendingSecretEnc" TEXT,
    "mfaEnabledAt" TIMESTAMP(3),
    "mfaLastStep" BIGINT,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "failureAlertSentAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "deactivatedAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "stage" "SessionStage" NOT NULL,
    "csrfToken" TEXT NOT NULL,
    "idleTimeoutMinutes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthToken" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfaBackupCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaBackupCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserStoreAccess" (
    "userId" UUID NOT NULL,
    "storeId" UUID NOT NULL,

    CONSTRAINT "UserStoreAccess_pkey" PRIMARY KEY ("userId","storeId")
);

-- CreateTable
CREATE TABLE "UserEntityAccess" (
    "userId" UUID NOT NULL,
    "legalEntityId" UUID NOT NULL,

    CONSTRAINT "UserEntityAccess_pkey" PRIMARY KEY ("userId","legalEntityId")
);

-- CreateTable
CREATE TABLE "UserSpaceAccess" (
    "userId" UUID NOT NULL,
    "space" "Space" NOT NULL,

    CONSTRAINT "UserSpaceAccess_pkey" PRIMARY KEY ("userId","space")
);

-- CreateTable
CREATE TABLE "PermissionGrant" (
    "role" "Role" NOT NULL,
    "permission" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermissionGrant_pkey" PRIMARY KEY ("role","permission")
);

-- CreateTable
CREATE TABLE "UserPermissionGrant" (
    "userId" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPermissionGrant_pkey" PRIMARY KEY ("userId","permission")
);

-- CreateTable
CREATE TABLE "LoginThrottle" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastFailureAt" TIMESTAMP(3),
    "blockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" UUID,
    "actorLabel" TEXT,
    "action" TEXT NOT NULL,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "outcome" "AuditOutcome" NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "correlationId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "metadata" JSONB,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LegalEntity_code_key" ON "LegalEntity"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Store_gescode_key" ON "Store"("gescode");

-- CreateIndex
CREATE INDEX "Store_legalEntityId_idx" ON "Store"("legalEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "User_login_key" ON "User"("login");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AuthToken_tokenHash_key" ON "AuthToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AuthToken_userId_purpose_idx" ON "AuthToken"("userId", "purpose");

-- CreateIndex
CREATE INDEX "MfaBackupCode_userId_idx" ON "MfaBackupCode"("userId");

-- CreateIndex
CREATE INDEX "UserStoreAccess_storeId_idx" ON "UserStoreAccess"("storeId");

-- CreateIndex
CREATE INDEX "AuditLog_occurredAt_idx" ON "AuditLog"("occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorUserId_occurredAt_idx" ON "AuditLog"("actorUserId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_occurredAt_idx" ON "AuditLog"("action", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_resourceType_resourceId_idx" ON "AuditLog"("resourceType", "resourceId");

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MfaBackupCode" ADD CONSTRAINT "MfaBackupCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStoreAccess" ADD CONSTRAINT "UserStoreAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStoreAccess" ADD CONSTRAINT "UserStoreAccess_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserEntityAccess" ADD CONSTRAINT "UserEntityAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserEntityAccess" ADD CONSTRAINT "UserEntityAccess_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSpaceAccess" ADD CONSTRAINT "UserSpaceAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserPermissionGrant" ADD CONSTRAINT "UserPermissionGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Journal d'audit non modifiable ─────────────────────────────────────────────────────────────
-- Toute modification ou suppression d'une ligne est refusée par la base elle-même, quel que soit
-- le chemin (API, script, console). Une future purge réglementaire passera par une migration dédiée.
CREATE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Le journal d''audit n''est pas modifiable (opération % refusée).', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();

-- ─── Données : droits par défaut des profils (docs/03) ──────────────────────────────────────────
-- Générées depuis apps/api/src/policy/defaults.ts ; un test vérifie la correspondance.
INSERT INTO "PermissionGrant" ("role", "permission", "updatedAt") VALUES
  ('STORE', 'di.create', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.create', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.create', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.create', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.create', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.create', CURRENT_TIMESTAMP),
  ('MRDR', 'di.create', CURRENT_TIMESTAMP),
  ('DIRECTION', 'di.create', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.create', CURRENT_TIMESTAMP),
  ('STORE', 'di.own', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_CONSULT', 'di.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.qualify', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.qualify', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.qualify', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.qualify', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.qualify', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.qualify', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.edit', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.edit', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.edit', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.edit', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.edit', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.reassign', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.reassign', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.reassign', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.reassign', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.reassign', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.reassign', CURRENT_TIMESTAMP),
  ('HQ_HR', 'pay.1', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'pay.1', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'pay.1', CURRENT_TIMESTAMP),
  ('HQ_IT', 'pay.1', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'pay.1', CURRENT_TIMESTAMP),
  ('ADMIN', 'pay.1', CURRENT_TIMESTAMP),
  ('ADMIN', 'pay.2', CURRENT_TIMESTAMP),
  ('MRDR', 'track', CURRENT_TIMESTAMP),
  ('DIRECTION', 'track', CURRENT_TIMESTAMP),
  ('HQ_HR', 'track', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'track', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'track', CURRENT_TIMESTAMP),
  ('HQ_IT', 'track', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'track', CURRENT_TIMESTAMP),
  ('HQ_CONSULT', 'track', CURRENT_TIMESTAMP),
  ('ADMIN', 'track', CURRENT_TIMESTAMP),
  ('STORE', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_HR', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_IT', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'di.comment', CURRENT_TIMESTAMP),
  ('MRDR', 'di.comment', CURRENT_TIMESTAMP),
  ('DIRECTION', 'di.comment', CURRENT_TIMESTAMP),
  ('ADMIN', 'di.comment', CURRENT_TIMESTAMP),
  ('HQ_HR', 'stats', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'stats', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'stats', CURRENT_TIMESTAMP),
  ('HQ_IT', 'stats', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'stats', CURRENT_TIMESTAMP),
  ('HQ_CONSULT', 'stats', CURRENT_TIMESTAMP),
  ('MRDR', 'stats', CURRENT_TIMESTAMP),
  ('DIRECTION', 'stats', CURRENT_TIMESTAMP),
  ('ADMIN', 'stats', CURRENT_TIMESTAMP),
  ('HQ_HR', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_IT', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_CONSULT', 'inv.view', CURRENT_TIMESTAMP),
  ('MRDR', 'inv.view', CURRENT_TIMESTAMP),
  ('DIRECTION', 'inv.view', CURRENT_TIMESTAMP),
  ('ADMIN', 'inv.view', CURRENT_TIMESTAMP),
  ('HQ_HR', 'inv.edit', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'inv.edit', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'inv.edit', CURRENT_TIMESTAMP),
  ('HQ_IT', 'inv.edit', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'inv.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'inv.edit', CURRENT_TIMESTAMP),
  ('HQ_HR', 'presta.edit', CURRENT_TIMESTAMP),
  ('HQ_LEGAL', 'presta.edit', CURRENT_TIMESTAMP),
  ('HQ_TECH', 'presta.edit', CURRENT_TIMESTAMP),
  ('HQ_IT', 'presta.edit', CURRENT_TIMESTAMP),
  ('HQ_FINANCE', 'presta.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'presta.edit', CURRENT_TIMESTAMP),
  ('DIRECTION', 'org.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'org.edit', CURRENT_TIMESTAMP),
  ('ADMIN', 'admin', CURRENT_TIMESTAMP),
  ('ADMIN', 'users.manage', CURRENT_TIMESTAMP);

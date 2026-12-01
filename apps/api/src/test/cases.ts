import { randomInt, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';

/** Modèle d'audit fictif (version unique) pour les dossiers de test. */
export function createAuditModel(prisma: PrismaClient) {
  return prisma.financeAuditModel.create({
    data: {
      version: randomInt(1_000, 1_000_000),
      name: 'Modèle fictif',
      sections: [],
      createdBy: 'Test',
    },
  });
}

/** Un dossier de chaque module, dans le magasin donné. */
export async function seedCases(
  prisma: PrismaClient,
  store: { id: string },
  userId: string,
  modelId: string,
) {
  const suffix = String(randomInt(100_000, 999_999));
  const day = new Date('2026-11-20T00:00:00Z');
  await prisma.interventionRequest.create({
    data: {
      number: `DS-26-T${suffix}`,
      storeId: store.id,
      service: 'TECHNICAL',
      breakdownType: 'Éclairage',
      urgency: 'STANDARD',
      description: 'Panne fictive',
      createdById: userId,
    },
  });
  await prisma.cashDiscrepancy.create({
    data: {
      number: `EC-26-T${suffix}`,
      storeId: store.id,
      date: day,
      amountCents: -1500,
      reason: 'CASH_TO_JUSTIFY',
      createdById: userId,
      summaryKey: `test/${suffix}.pdf`,
      outboxId: randomUUID(),
    },
  });
  const audit = await prisma.financeAudit.create({
    data: {
      number: `AUD-26-T${suffix}`,
      storeId: store.id,
      modelId,
      modelSnapshot: { name: 'Modèle fictif', version: 1, sections: [] },
      auditDate: day,
      auditorId: userId,
      auditorName: 'Auditeur fictif',
      status: 'VALIDATED',
      scoreBp: 9000,
      validatedAt: day,
    },
  });
  await prisma.auditActionPlan.create({
    data: {
      auditId: audit.id,
      action: 'Action fictive',
      priority: 'HIGH',
      dueDate: new Date('2026-12-10T00:00:00Z'),
      owner: 'Responsable fictif',
      createdById: userId,
    },
  });
  await prisma.disciplinaryRequest.create({
    data: {
      number: `DS-26-R${suffix}`,
      storeId: store.id,
      createdById: userId,
      employeeFirstName: 'Salarié',
      employeeLastName: 'Fictif',
      employeeJobTitle: 'Employé',
      factsDate: day,
      findingDate: day,
      status: 'CONVOCATION_SENT',
      convocationDate: new Date('2026-12-08T00:00:00Z'),
    },
  });
  await prisma.legalCase.create({
    data: {
      number: `SIN-26-T${suffix}`,
      kind: 'CLAIM',
      storeId: store.id,
      eventDate: day,
      createdById: userId,
    },
  });
}

/** Ressources d'un magasin, par type de route de la matrice d'autorisation. */
export interface StoreResources {
  store: string;
  equipment: string;
  intervention: string;
  attachment: string;
  discrepancy: string;
  safeFund: string;
  audit: string;
  sanction: string;
  inspection: string;
  legal: string;
  safetyAction: string;
  document: string;
  staffRequest: string;
  /** Textes qui ne doivent jamais apparaître hors périmètre (numéros, Gescode). */
  markers: string[];
}

/** Un exemplaire de chaque ressource rattachée à un magasin (données fictives). */
export async function seedStoreResources(
  prisma: PrismaClient,
  store: { id: string; gescode: string },
  userId: string,
  modelId: string,
): Promise<StoreResources> {
  await seedCases(prisma, store, userId, modelId);
  const where = { storeId: store.id };
  const suffix = String(randomInt(100_000, 999_999));
  const intervention = await prisma.interventionRequest.findFirstOrThrow({ where });
  const discrepancy = await prisma.cashDiscrepancy.findFirstOrThrow({ where });
  const audit = await prisma.financeAudit.findFirstOrThrow({ where });
  const sanction = await prisma.disciplinaryRequest.findFirstOrThrow({ where });
  const legal = await prisma.legalCase.findFirstOrThrow({ where });
  const equipment = await prisma.equipment.create({ data: { storeId: store.id, type: 'Caisse' } });
  const attachment = await prisma.interventionAttachment.create({
    data: {
      requestId: intervention.id,
      kind: 'PHOTO',
      storageKey: `test/${randomUUID()}`,
      fileName: 'photo.jpg',
      contentType: 'image/jpeg',
      size: 10,
      sha256: '0'.repeat(64),
      visibleToStore: true,
      uploadedById: userId,
    },
  });
  const safeFund = await prisma.safeFundReference.create({
    data: { storeId: store.id, year: 2026, referenceCents: 100_000 },
  });
  const inspection = await prisma.laborInspectionVisit.create({
    data: {
      number: `INSP-26-T${suffix}`,
      storeId: store.id,
      visitDate: new Date('2026-11-20T00:00:00Z'),
      visitTime: '10:00',
      inspectorName: 'Inspecteur fictif',
      comment: 'Visite fictive',
      createdById: userId,
    },
  });
  const safetyAction = await prisma.safetyCommissionAction.create({
    data: {
      storeId: store.id,
      commissionDate: new Date('2026-11-01T00:00:00Z'),
      action: `Action fictive ${suffix}`,
      dueDate: new Date('2026-12-15T00:00:00Z'),
      createdById: userId,
    },
  });
  const document = await prisma.document.create({
    data: {
      type: 'DUERP',
      title: `DUERP fictif ${suffix}`,
      storeId: store.id,
      documentDate: new Date('2026-01-15T00:00:00Z'),
      storageKey: `test/${randomUUID()}`,
      fileName: 'duerp.pdf',
      contentType: 'application/pdf',
      size: 10,
      sha256: '0'.repeat(64),
      uploadedById: userId,
    },
  });
  const staffRequest = await prisma.staffRequest.create({
    data: {
      kind: 'RECRUITMENT',
      storeId: store.id,
      jobTitle: 'Employé',
      details: `Demande fictive ${suffix}`,
      createdById: userId,
    },
  });
  return {
    store: store.id,
    equipment: equipment.id,
    intervention: intervention.id,
    attachment: attachment.id,
    discrepancy: discrepancy.id,
    safeFund: safeFund.id,
    audit: audit.id,
    sanction: sanction.id,
    inspection: inspection.id,
    legal: legal.id,
    safetyAction: safetyAction.id,
    document: document.id,
    staffRequest: staffRequest.id,
    markers: [
      store.gescode,
      intervention.number,
      discrepancy.number,
      audit.number,
      sanction.number,
      legal.number,
      inspection.number,
      `Action fictive ${suffix}`,
      `DUERP fictif ${suffix}`,
      `Demande fictive ${suffix}`,
    ],
  };
}

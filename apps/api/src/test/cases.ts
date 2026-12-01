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

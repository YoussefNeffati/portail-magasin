import {
  BANNER_LABELS,
  equipmentListQuerySchema,
  EQUIPMENT_CONDITION_LABELS,
  personListQuerySchema,
  PERSON_ROLE_LABELS,
  providerListQuerySchema,
  PROVIDER_SERVICE_LABELS,
  storeListQuerySchema,
  XLSX_CONTENT_TYPE,
} from '@portail/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { EquipmentService } from './equipment.js';
import { buildWorkbook, type SheetColumn } from './excel.js';
import {
  equipmentImportSpec,
  peopleImportSpec,
  providerImportSpec,
  storeImportSpec,
} from './import-specs.js';
import { PersonService } from './people.js';
import { ProviderService } from './providers.js';
import { StoreService } from './stores.js';

const yesNo = (value: boolean) => (value ? 'oui' : 'non');
const fullName = (person: { firstName: string; lastName: string } | null) =>
  person ? `${person.firstName} ${person.lastName}` : '';

/** Colonnes d'import réutilisées à l'identique : un export se réimporte (colonnes en plus ignorées). */
function columnsOf(spec: { columns: readonly SheetColumn[] }, extra: SheetColumn[]): SheetColumn[] {
  return [
    ...spec.columns.map(({ header, width }) => ({ header, ...(width ? { width } : {}) })),
    ...extra,
  ];
}

/**
 * Exports Excel mis en forme. Chaque export applique le même périmètre que l'écran (docs/05) et
 * est tracé dans le journal d'audit.
 */
export const exportRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const stores = new StoreService(services);
  const people = new PersonService(services);
  const providers = new ProviderService(services);
  const equipment = new EquipmentService(services);

  const send = async (
    request: FastifyRequest,
    reply: FastifyReply,
    principal: Principal,
    name: string,
    file: Buffer,
    rows: number,
  ) => {
    await services.audit.record({
      action: 'export',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: name,
      metadata: { rows, query: request.query },
      request,
    });
    const date = new Date().toISOString().slice(0, 10);
    return reply
      .header('content-type', XLSX_CONTENT_TYPE)
      .header('content-disposition', `attachment; filename="${name}-${date}.xlsx"`)
      .header('cache-control', 'no-store')
      .send(file);
  };

  app.get(
    '/exports/stores.xlsx',
    { config: { access: { authenticated: true } }, schema: { querystring: storeListQuerySchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const [items, entities] = await Promise.all([
        stores.list(principal, request.query),
        services.prisma.legalEntity.findMany({ select: { id: true, code: true } }),
      ]);
      const code = new Map(entities.map((entity) => [entity.id, entity.code]));
      const people = await services.prisma.person.findMany({
        where: {
          id: {
            in: items
              .flatMap((store) => [store.regionalManager?.id, store.hrOfficer?.id])
              .filter((id): id is string => !!id),
          },
        },
        select: { id: true, email: true },
      });
      const email = new Map(people.map((person) => [person.id, person.email ?? '']));
      const file = await buildWorkbook(
        'Magasins',
        columnsOf(storeImportSpec, [
          { header: 'DR', width: 22 },
          { header: 'Actif', width: 8 },
        ]),
        items.map((store) => [
          store.gescode,
          store.name,
          store.tradeName,
          BANNER_LABELS[store.banner],
          code.get(store.legalEntityId) ?? '',
          store.addressLine,
          store.postalCode,
          store.city,
          store.phone,
          store.email,
          store.openingHours,
          store.regionalManager ? (email.get(store.regionalManager.id) ?? '') : '',
          store.hrOfficer ? (email.get(store.hrOfficer.id) ?? '') : '',
          store.mutualInsuranceScheme,
          store.collectiveAgreement,
          fullName(store.regionalDirector),
          yesNo(store.isActive),
        ]),
      );
      return send(request, reply, principal, 'magasins', file, items.length);
    },
  );

  app.get(
    '/exports/people.xlsx',
    { config: { access: { authenticated: true } }, schema: { querystring: personListQuerySchema } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const [items, entities] = await Promise.all([
        people.list(principal, request.query),
        services.prisma.legalEntity.findMany({ select: { id: true, code: true } }),
      ]);
      const code = new Map(entities.map((entity) => [entity.id, entity.code]));
      const emailById = new Map(items.map((person) => [person.id, person.email ?? '']));
      const file = await buildWorkbook(
        'Organigramme',
        columnsOf(peopleImportSpec, [{ header: 'Actif', width: 8 }]),
        items.map((person) => [
          person.firstName,
          person.lastName,
          PERSON_ROLE_LABELS[person.role],
          person.jobTitle,
          person.email,
          person.phone,
          person.banner ? BANNER_LABELS[person.banner] : '',
          person.legalEntityId ? (code.get(person.legalEntityId) ?? '') : '',
          person.manager ? (emailById.get(person.manager.id) ?? fullName(person.manager)) : '',
          yesNo(person.isActive),
        ]),
      );
      return send(request, reply, principal, 'organigramme', file, items.length);
    },
  );

  app.get(
    '/exports/providers.xlsx',
    {
      config: { access: { permission: ['presta.edit', 'di.view'] } },
      schema: { querystring: providerListQuerySchema },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const [items, entities] = await Promise.all([
        providers.list(principal, request.query),
        services.prisma.legalEntity.findMany({ select: { id: true, code: true } }),
      ]);
      const code = new Map(entities.map((entity) => [entity.id, entity.code]));
      const file = await buildWorkbook(
        'Prestataires',
        columnsOf(providerImportSpec, [{ header: 'Actif', width: 8 }]),
        items.map((provider) => {
          const contact = provider.contacts[0];
          return [
            provider.name,
            PROVIDER_SERVICE_LABELS[provider.service],
            provider.specialties.join('; '),
            provider.phone,
            provider.legalEntityId ? (code.get(provider.legalEntityId) ?? '') : '',
            provider.dispatchEmails.map((item) => item.email).join('; '),
            contact?.name ?? '',
            contact?.email ?? '',
            contact?.phone ?? '',
            provider.notes,
            yesNo(provider.isActive),
          ];
        }),
      );
      return send(request, reply, principal, 'prestataires', file, items.length);
    },
  );

  app.get(
    '/exports/equipment.xlsx',
    {
      config: { access: { permission: 'inv.view' } },
      schema: { querystring: equipmentListQuerySchema },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const items = await equipment.list(principal, request.query);
      const french = (value: string | null) => (value ? value.split('-').reverse().join('/') : '');
      const file = await buildWorkbook(
        'Inventaire',
        columnsOf(equipmentImportSpec, [{ header: 'Magasin', width: 24 }]),
        items.map((item) => [
          item.storeGescode,
          item.type,
          item.brand,
          item.model,
          item.serialNumber,
          EQUIPMENT_CONDITION_LABELS[item.condition],
          item.location,
          french(item.installedAt),
          french(item.warrantyEndsAt),
          item.notes,
          item.storeName,
        ]),
      );
      return send(request, reply, principal, 'inventaire', file, items.length);
    },
  );

  done();
};

import {
  providerInputSchema,
  providerListQuerySchema,
  providerSchema,
  type ProviderDto,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import { sharedOrEntityScope } from '../policy/scopes.js';
import type { AppServices } from '../services.js';
import { LIST_CAP } from '../security/limits.js';

/** Visibilité (hypothèse B6) : élément partagé (sans entité) ou de l'une des entités de l'utilisateur. */
const visibleEntity = sharedOrEntityScope;

function includeFor(principal: Principal) {
  return {
    contacts: { where: visibleEntity(principal), orderBy: { name: 'asc' as const } },
    dispatchEmails: { where: visibleEntity(principal), orderBy: { email: 'asc' as const } },
  } satisfies Prisma.ProviderInclude;
}

type ProviderWithLinks = Prisma.ProviderGetPayload<{ include: ReturnType<typeof includeFor> }>;

export function toProviderDto(provider: ProviderWithLinks): ProviderDto {
  return {
    id: provider.id,
    name: provider.name,
    service: provider.service,
    specialties: provider.specialties,
    phone: provider.phone,
    notes: provider.notes,
    legalEntityId: provider.legalEntityId,
    isActive: provider.isActive,
    contacts: provider.contacts.map(({ id, name, role, email, phone, legalEntityId }) => ({
      id,
      name,
      role,
      email,
      phone,
      legalEntityId,
    })),
    dispatchEmails: provider.dispatchEmails.map(({ id, email, legalEntityId }) => ({
      id,
      email,
      legalEntityId,
    })),
  };
}

type ProviderInput = z.output<typeof providerInputSchema>;

export class ProviderService {
  constructor(private readonly services: AppServices) {}

  async list(principal: Principal, query: z.output<typeof providerListQuerySchema>) {
    const providers = await this.services.prisma.provider.findMany({
      take: LIST_CAP,
      where: {
        AND: [
          visibleEntity(principal),
          query.status === 'all' ? {} : { isActive: query.status === 'active' },
          query.service ? { service: query.service } : {},
          query.q
            ? {
                OR: [
                  { name: { contains: query.q, mode: 'insensitive' } },
                  { specialties: { has: query.q } },
                ],
              }
            : {},
        ],
      },
      include: includeFor(principal),
    });
    const key = (provider: ProviderWithLinks): string => {
      switch (query.sort) {
        case 'service':
          return provider.service;
        case 'specialties':
          return provider.specialties.join(', ').toLowerCase();
        case 'status':
          return provider.isActive ? '0' : '1';
        default:
          return provider.name.toLowerCase();
      }
    };
    const direction = query.order === 'asc' ? 1 : -1;
    return providers
      .sort(
        (a, b) =>
          key(a).localeCompare(key(b), 'fr') * direction || a.name.localeCompare(b.name, 'fr'),
      )
      .map(toProviderDto);
  }

  async get(principal: Principal, id: string): Promise<ProviderWithLinks> {
    const provider = await this.services.prisma.provider.findFirst({
      where: { AND: [{ id }, visibleEntity(principal)] },
      include: includeFor(principal),
    });
    if (!provider) throw new AppError('NOT_FOUND', 'Prestataire introuvable.');
    return provider;
  }

  /**
   * Entités cohérentes : le prestataire est de l'une des entités de l'acteur, ou partagé (il faut
   * alors avoir accès à toutes les entités) ; un contact ou une adresse d'envoi est partagé ou de
   * l'entité du prestataire, et toujours dans le périmètre de l'acteur.
   */
  private async assertEntities(principal: Principal, input: ProviderInput): Promise<void> {
    const providerEntity = input.legalEntityId ?? null;
    if (providerEntity === null) {
      const total = await this.services.prisma.legalEntity.count();
      if (principal.legalEntityIds.length < total) {
        throw new AppError(
          'FORBIDDEN',
          'Un prestataire partagé demande un accès à toutes les entités.',
          [{ path: 'legalEntityId', message: 'Choisissez votre entité.' }],
        );
      }
    } else if (!principal.legalEntityIds.includes(providerEntity)) {
      throw new AppError(
        'FORBIDDEN',
        'Vous ne pouvez pas gérer un prestataire hors de vos entités.',
      );
    }
    const children = [
      ...input.contacts.map((contact, index) => ({
        path: `contacts.${String(index)}.legalEntityId`,
        entity: contact.legalEntityId ?? null,
      })),
      ...input.dispatchEmails.map((item, index) => ({
        path: `dispatchEmails.${String(index)}.legalEntityId`,
        entity: item.legalEntityId ?? null,
      })),
    ];
    const issues = children.filter(
      ({ entity }) =>
        entity !== null &&
        (!principal.legalEntityIds.includes(entity) ||
          (providerEntity !== null && entity !== providerEntity)),
    );
    if (issues.length > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Un contact ou une adresse d’envoi est partagé ou de l’entité du prestataire.',
        issues.map(({ path }) => ({ path, message: 'Entité invalide.' })),
      );
    }
  }

  /**
   * Un prestataire partagé sert toutes les entités : seul un utilisateur qui y a accès le modifie
   * (sinon un siège limité à une entité pourrait le retirer à l'autre).
   */
  private async assertMayManageShared(
    principal: Principal,
    legalEntityId: string | null,
  ): Promise<void> {
    if (legalEntityId !== null) return;
    const total = await this.services.prisma.legalEntity.count();
    if (principal.legalEntityIds.length < total) {
      throw new AppError(
        'FORBIDDEN',
        'Un prestataire partagé se gère avec un accès à toutes les entités.',
      );
    }
  }

  private childrenData(input: ProviderInput) {
    return {
      contacts: {
        create: input.contacts.map((contact) => ({
          name: contact.name,
          role: contact.role ?? null,
          email: contact.email ?? null,
          phone: contact.phone ?? null,
          legalEntityId: contact.legalEntityId ?? null,
        })),
      },
      dispatchEmails: {
        create: input.dispatchEmails.map((item) => ({
          email: item.email,
          legalEntityId: item.legalEntityId ?? null,
        })),
      },
    };
  }

  async create(principal: Principal, input: ProviderInput, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    await this.assertEntities(principal, input);
    return prisma.$transaction(async (tx) => {
      const provider = await tx.provider.create({
        data: {
          name: input.name,
          service: input.service,
          specialties: [...new Set(input.specialties)],
          phone: input.phone ?? null,
          notes: input.notes ?? null,
          legalEntityId: input.legalEntityId ?? null,
          ...this.childrenData(input),
        },
        include: includeFor(principal),
      });
      await audit.record(
        {
          action: 'provider.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'provider',
          resourceId: provider.id,
          after: toProviderDto(provider),
          request,
        },
        tx,
      );
      return toProviderDto(provider);
    });
  }

  /**
   * Remplace la fiche. Les contacts et adresses d'une autre entité, invisibles pour l'acteur, sont
   * conservés tels quels.
   */
  async update(principal: Principal, id: string, input: ProviderInput, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    await this.assertMayManageShared(principal, existing.legalEntityId);
    await this.assertEntities(principal, input);
    return prisma.$transaction(async (tx) => {
      await tx.providerContact.deleteMany({
        where: { AND: [{ providerId: id }, visibleEntity(principal)] },
      });
      await tx.providerDispatchEmail.deleteMany({
        where: { AND: [{ providerId: id }, visibleEntity(principal)] },
      });
      const provider = await tx.provider.update({
        where: { id },
        data: {
          name: input.name,
          service: input.service,
          specialties: [...new Set(input.specialties)],
          phone: input.phone ?? null,
          notes: input.notes ?? null,
          legalEntityId: input.legalEntityId ?? null,
          ...this.childrenData(input),
        },
        include: includeFor(principal),
      });
      await audit.record(
        {
          action: 'provider.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'provider',
          resourceId: id,
          before: toProviderDto(existing),
          after: toProviderDto(provider),
          request,
        },
        tx,
      );
      return toProviderDto(provider);
    });
  }

  async setActive(principal: Principal, id: string, active: boolean, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    await this.assertMayManageShared(principal, existing.legalEntityId);
    const provider = await prisma.provider.update({
      where: { id },
      data: { isActive: active },
      include: includeFor(principal),
    });
    await audit.record({
      action: active ? 'provider.reactivate' : 'provider.deactivate',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'provider',
      resourceId: id,
      before: { isActive: existing.isActive },
      after: { isActive: active },
      request,
    });
    return toProviderDto(provider);
  }
}

const idParams = z.object({ id: z.uuid() });
const READ = ['presta.edit', 'di.view'] as const;

/** Prestataires : lecture par le siège et l'administration (presta.edit ou di.view), gestion presta.edit. */
export const providerRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const providers = new ProviderService(services);

  app.get(
    '/providers',
    {
      config: { access: { permission: READ } },
      schema: {
        querystring: providerListQuerySchema,
        response: { 200: z.object({ items: z.array(providerSchema) }) },
      },
    },
    async (request) => ({ items: await providers.list(requirePrincipal(request), request.query) }),
  );

  app.get(
    '/providers/:id',
    {
      config: { access: { permission: READ } },
      schema: { params: idParams, response: { 200: providerSchema } },
    },
    async (request) =>
      toProviderDto(await providers.get(requirePrincipal(request), request.params.id)),
  );

  app.post(
    '/providers',
    {
      config: { access: { permission: 'presta.edit' } },
      schema: { body: providerInputSchema, response: { 201: providerSchema } },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await providers.create(requirePrincipal(request), request.body, request)),
  );

  app.put(
    '/providers/:id',
    {
      config: { access: { permission: 'presta.edit' } },
      schema: { params: idParams, body: providerInputSchema, response: { 200: providerSchema } },
    },
    async (request) =>
      providers.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.post(
    '/providers/:id/deactivate',
    {
      config: { access: { permission: 'presta.edit' } },
      schema: { params: idParams, response: { 200: providerSchema } },
    },
    async (request) =>
      providers.setActive(requirePrincipal(request), request.params.id, false, request),
  );

  app.post(
    '/providers/:id/reactivate',
    {
      config: { access: { permission: 'presta.edit' } },
      schema: { params: idParams, response: { 200: providerSchema } },
    },
    async (request) =>
      providers.setActive(requirePrincipal(request), request.params.id, true, request),
  );

  done();
};

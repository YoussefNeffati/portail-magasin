import {
  managedStoresSchema,
  personInputSchema,
  personListQuerySchema,
  personSchema,
  personUpdateSchema,
  type PersonDto,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { can, storeScope, type Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import { personScope } from '../policy/scopes.js';
import type { AppServices } from '../services.js';
import { assertPersonLinks, crossEntityMessage } from './coherence.js';
import { defined } from './defined.js';
import { LIST_CAP } from '../security/limits.js';

export const PERSON_INCLUDE = {
  manager: { select: { id: true, firstName: true, lastName: true } },
  managedStores: { select: { id: true } },
  reports: { select: { id: true } },
  user: { select: { id: true } },
} as const;

type PersonWithLinks = Prisma.PersonGetPayload<{ include: typeof PERSON_INCLUDE }>;

export function toPersonDto(person: PersonWithLinks): PersonDto {
  return {
    id: person.id,
    firstName: person.firstName,
    lastName: person.lastName,
    role: person.role,
    jobTitle: person.jobTitle,
    email: person.email,
    phone: person.phone,
    banner: person.banner,
    legalEntityId: person.legalEntityId,
    manager: person.manager,
    isActive: person.isActive,
    storeIds: person.managedStores.map((store) => store.id),
    reportIds: person.reports.map((report) => report.id),
    hasAccount: person.user !== null,
  };
}

/** Organigramme : personnes par rôle, rattachements MR → DR et magasin → MR (org.edit). */
export class PersonService {
  constructor(private readonly services: AppServices) {}

  async list(principal: Principal, query: z.output<typeof personListQuerySchema>) {
    const scope = await personScope(this.services.prisma, principal);
    const people = await this.services.prisma.person.findMany({
      take: LIST_CAP,
      where: {
        AND: [
          scope,
          query.status === 'all' ? {} : { isActive: query.status === 'active' },
          query.role ? { role: query.role } : {},
          query.q
            ? {
                OR: [
                  { firstName: { contains: query.q, mode: 'insensitive' } },
                  { lastName: { contains: query.q, mode: 'insensitive' } },
                  { email: { contains: query.q, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      include: PERSON_INCLUDE,
      orderBy: [{ role: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }],
    });
    return people.map(toPersonDto);
  }

  async get(principal: Principal, id: string): Promise<PersonWithLinks> {
    const scope = await personScope(this.services.prisma, principal);
    const person = await this.services.prisma.person.findFirst({
      where: { AND: [{ id }, scope] },
      include: PERSON_INCLUDE,
    });
    if (!person) throw new AppError('NOT_FOUND', 'Personne introuvable.');
    return person;
  }

  /** Une fiche sans entité (siège commun) ne se crée qu'avec un accès à toutes les entités. */
  private async assertEntity(principal: Principal, legalEntityId: string | null): Promise<void> {
    if (legalEntityId) {
      if (!can(principal, 'org.edit', { legalEntityId })) {
        throw new AppError('FORBIDDEN', 'Vous ne pouvez pas gérer une fiche hors de vos entités.');
      }
      return;
    }
    const total = await this.services.prisma.legalEntity.count();
    if (principal.legalEntityIds.length < total) {
      throw new AppError(
        'FORBIDDEN',
        'Une fiche commune à toutes les entités demande un accès à toutes les entités.',
      );
    }
  }

  private async assertEmailFree(
    email: string | null | undefined,
    exceptId?: string,
  ): Promise<void> {
    if (!email) return;
    const other = await this.services.prisma.person.findUnique({
      where: { email },
      select: { id: true },
    });
    if (other && other.id !== exceptId) {
      throw new AppError('CONFLICT', 'Une fiche existe déjà avec cette adresse.', [
        { path: 'email', message: 'Adresse déjà utilisée.' },
      ]);
    }
  }

  async create(
    principal: Principal,
    input: z.output<typeof personInputSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const legalEntityId = input.legalEntityId ?? null;
    await this.assertEntity(principal, legalEntityId);
    await this.assertEmailFree(input.email);
    await assertPersonLinks(prisma, {
      role: input.role,
      legalEntityId,
      managerId: input.managerId ?? null,
    });
    return prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          ...defined(input),
          firstName: input.firstName,
          lastName: input.lastName,
          role: input.role,
          legalEntityId,
        },
        include: PERSON_INCLUDE,
      });
      await audit.record(
        {
          action: 'person.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'person',
          resourceId: person.id,
          after: toPersonDto(person),
          request,
        },
        tx,
      );
      return toPersonDto(person);
    });
  }

  async update(
    principal: Principal,
    id: string,
    input: z.output<typeof personUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    await this.assertEntity(principal, existing.legalEntityId);
    const legalEntityId =
      input.legalEntityId !== undefined ? input.legalEntityId : existing.legalEntityId;
    await this.assertEntity(principal, legalEntityId);
    await this.assertEmailFree(input.email, id);
    const role = input.role ?? existing.role;
    await assertPersonLinks(prisma, {
      id,
      role,
      legalEntityId,
      managerId: input.managerId !== undefined ? input.managerId : existing.managerId,
    });
    if (existing.user && (role !== existing.role || legalEntityId !== existing.legalEntityId)) {
      throw new AppError(
        'CONFLICT',
        'Cette fiche est reliée à un compte : modifiez d’abord le compte.',
      );
    }
    const data = defined(input);
    return prisma.$transaction(async (tx) => {
      const person = await tx.person.update({ where: { id }, data, include: PERSON_INCLUDE });
      await audit.record(
        {
          action: 'person.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'person',
          resourceId: id,
          before: toPersonDto(existing),
          after: toPersonDto(person),
          request,
        },
        tx,
      );
      return toPersonDto(person);
    });
  }

  /**
   * Retrait de l'organigramme : la fiche est désactivée, jamais supprimée (historique). Un MR ou un
   * DR inactif ne donne plus accès à aucun magasin (policy/context.ts).
   */
  async setActive(principal: Principal, id: string, active: boolean, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    await this.assertEntity(principal, existing.legalEntityId);
    const person = await prisma.person.update({
      where: { id },
      data: { isActive: active },
      include: PERSON_INCLUDE,
    });
    await audit.record({
      action: active ? 'person.reactivate' : 'person.deactivate',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'person',
      resourceId: id,
      before: { isActive: existing.isActive },
      after: { isActive: active },
      request,
    });
    return toPersonDto(person);
  }

  /**
   * Magasins suivis par un MR : remplace la liste. Tous les magasins sont dans son entité (docs/03
   * règle 11) et dans le périmètre de l'acteur ; un magasin retiré n'a plus de MR.
   */
  async setManagedStores(
    principal: Principal,
    id: string,
    storeIds: readonly string[],
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const person = await this.get(principal, id);
    await this.assertEntity(principal, person.legalEntityId);
    if (person.role !== 'REGIONAL_MANAGER' || !person.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Seul un MR actif suit des magasins.');
    }
    const stores = await prisma.store.findMany({
      where: { AND: [{ id: { in: [...storeIds] } }, storeScope(principal)] },
      select: { id: true, gescode: true, legalEntityId: true },
    });
    if (stores.length !== new Set(storeIds).size)
      throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    const foreign = stores.filter((store) => store.legalEntityId !== person.legalEntityId);
    if (foreign.length > 0) {
      const message = crossEntityMessage(`${person.firstName} ${person.lastName}`);
      throw new AppError(
        'VALIDATION_ERROR',
        message,
        foreign.map((store) => ({ path: 'storeIds', message: `${store.gescode} : ${message}` })),
      );
    }
    const before = person.managedStores.map((store) => store.id);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.store.updateMany({
        where: { regionalManagerId: id, id: { notIn: [...storeIds] } },
        data: { regionalManagerId: null },
      });
      await tx.store.updateMany({
        where: { id: { in: [...storeIds] } },
        data: { regionalManagerId: id },
      });
      const result = await tx.person.findUniqueOrThrow({ where: { id }, include: PERSON_INCLUDE });
      await audit.record(
        {
          action: 'person.stores',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'person',
          resourceId: id,
          before: { storeIds: before },
          after: { storeIds: [...storeIds] },
          request,
        },
        tx,
      );
      return result;
    });
    return toPersonDto(updated);
  }
}

const idParams = z.object({ id: z.uuid() });

export const personRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const people = new PersonService(services);

  app.get(
    '/people',
    {
      config: { access: { authenticated: true } },
      schema: {
        querystring: personListQuerySchema,
        response: { 200: z.object({ items: z.array(personSchema) }) },
      },
    },
    async (request) => ({ items: await people.list(requirePrincipal(request), request.query) }),
  );

  app.get(
    '/people/:id',
    {
      config: { access: { authenticated: true } },
      schema: { params: idParams, response: { 200: personSchema } },
    },
    async (request) => toPersonDto(await people.get(requirePrincipal(request), request.params.id)),
  );

  app.post(
    '/people',
    {
      config: { access: { permission: 'org.edit' } },
      schema: { body: personInputSchema, response: { 201: personSchema } },
    },
    async (request, reply) =>
      reply.status(201).send(await people.create(requirePrincipal(request), request.body, request)),
  );

  app.patch(
    '/people/:id',
    {
      config: { access: { permission: 'org.edit' } },
      schema: { params: idParams, body: personUpdateSchema, response: { 200: personSchema } },
    },
    async (request) =>
      people.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.put(
    '/people/:id/stores',
    {
      config: { access: { permission: 'org.edit' } },
      schema: { params: idParams, body: managedStoresSchema, response: { 200: personSchema } },
    },
    async (request) =>
      people.setManagedStores(
        requirePrincipal(request),
        request.params.id,
        request.body.storeIds,
        request,
      ),
  );

  app.post(
    '/people/:id/deactivate',
    {
      config: { access: { permission: 'org.edit' } },
      schema: { params: idParams, response: { 200: personSchema } },
    },
    async (request) =>
      people.setActive(requirePrincipal(request), request.params.id, false, request),
  );

  app.post(
    '/people/:id/reactivate',
    {
      config: { access: { permission: 'org.edit' } },
      schema: { params: idParams, response: { 200: personSchema } },
    },
    async (request) =>
      people.setActive(requirePrincipal(request), request.params.id, true, request),
  );

  done();
};

import type { contentInputSchema } from '@portail/shared';
import {
  type ContentDetail,
  type ContentSpace,
  type ContentSummary,
  type contentKindSchema,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AppError } from '../errors.js';
import type { Banner, Prisma } from '../generated/prisma/client.js';
import { canEditContent, readableContentFilter } from '../policy/contents.js';
import { storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { LIST_CAP } from '../security/limits.js';

type ContentRow = Prisma.ContentPageGetPayload<object>;

/** Enseignes visibles : un compte magasin (ou un MR) ne voit que les contenus de ses enseignes. */
export async function visibleBanners(
  services: AppServices,
  principal: Principal,
): Promise<Banner[] | null> {
  if (principal.storeIds === 'ALL') return null;
  const stores = await services.prisma.store.findMany({
    where: storeScope(principal),
    select: { banner: true },
    distinct: ['banner'],
  });
  return stores.map((store) => store.banner);
}

export function bannerFilter(banners: Banner[] | null) {
  return banners ? { OR: [{ banner: null }, { banner: { in: banners } }] } : {};
}

export async function authorName(services: AppServices, principal: Principal): Promise<string> {
  const person = await services.prisma.user.findUniqueOrThrow({
    where: { id: principal.userId },
    select: { firstName: true, lastName: true },
  });
  return [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
}

/**
 * Contenus éditoriaux (prompt 07, tâches 1-2) : Markdown versionné, statut « validé » ou « en
 * attente de validation », historique et retour arrière (qui crée une nouvelle version). Le
 * rendu assaini est fait à l'affichage ; le serveur ne produit jamais de HTML à partir du texte.
 */
export class ContentService {
  constructor(private readonly services: AppServices) {}

  private toSummary(row: ContentRow): ContentSummary {
    return {
      id: row.id,
      space: row.space as ContentSpace,
      slug: row.slug,
      title: row.title,
      kind: row.kind as z.infer<typeof contentKindSchema>,
      banner: row.banner,
      order: row.order,
      status: row.status as ContentSummary['status'],
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }

  async list(
    principal: Principal,
    filters: { space?: ContentSpace | undefined; kind?: string | undefined },
  ) {
    const banners = await visibleBanners(this.services, principal);
    const rows = await this.services.prisma.contentPage.findMany({
      where: {
        AND: [bannerFilter(banners), readableContentFilter(principal)],
        ...(filters.space ? { space: filters.space } : {}),
        ...(filters.kind ? { kind: filters.kind } : {}),
      },
      orderBy: [{ space: 'asc' }, { order: 'asc' }, { title: 'asc' }],
      take: LIST_CAP,
    });
    return { items: rows.map((row) => this.toSummary(row)) };
  }

  async get(principal: Principal, space: ContentSpace, slug: string): Promise<ContentDetail> {
    const banners = await visibleBanners(this.services, principal);
    const row = await this.services.prisma.contentPage.findFirst({
      where: { space, slug, AND: [bannerFilter(banners), readableContentFilter(principal)] },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Contenu introuvable.');
    return { ...this.toSummary(row), body: row.body, canEdit: canEditContent(principal, space) };
  }

  /** Crée ou modifie un contenu : chaque enregistrement ajoute une version. */
  async save(
    principal: Principal,
    input: z.output<typeof contentInputSchema>,
    request: FastifyRequest,
  ) {
    if (!canEditContent(principal, input.space)) throw new AppError('FORBIDDEN');
    const { prisma, audit } = this.services;
    const author = await authorName(this.services, principal);
    const row = await prisma.$transaction(async (tx) => {
      const existing = await tx.contentPage.findUnique({
        where: { space_slug: { space: input.space, slug: input.slug } },
      });
      const version = (existing?.version ?? 0) + 1;
      const data = {
        title: input.title,
        kind: input.kind,
        banner: input.banner,
        order: input.order,
        status: input.status,
        body: input.body,
        version,
        updatedBy: author,
      };
      const page = existing
        ? await tx.contentPage.update({ where: { id: existing.id }, data })
        : await tx.contentPage.create({ data: { ...data, space: input.space, slug: input.slug } });
      await tx.contentVersion.create({
        data: {
          pageId: page.id,
          version,
          title: input.title,
          status: input.status,
          body: input.body,
          note: input.note ?? null,
          createdBy: author,
        },
      });
      await audit.record(
        {
          action: existing ? 'content.update' : 'content.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'content',
          resourceId: page.id,
          after: { space: input.space, slug: input.slug, version, status: input.status },
          request,
        },
        tx,
      );
      return page;
    });
    return { ...this.toSummary(row), body: row.body, canEdit: true };
  }

  async versions(principal: Principal, space: ContentSpace, slug: string) {
    if (!canEditContent(principal, space)) throw new AppError('FORBIDDEN');
    const page = await this.services.prisma.contentPage.findUnique({
      where: { space_slug: { space, slug } },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    if (!page) throw new AppError('NOT_FOUND', 'Contenu introuvable.');
    return {
      items: page.versions.map((version) => ({
        version: version.version,
        title: version.title,
        status: version.status as ContentSummary['status'],
        note: version.note,
        createdBy: version.createdBy,
        createdAt: version.createdAt.toISOString(),
      })),
    };
  }

  async versionBody(principal: Principal, space: ContentSpace, slug: string, version: number) {
    if (!canEditContent(principal, space)) throw new AppError('FORBIDDEN');
    const row = await this.services.prisma.contentVersion.findFirst({
      where: { version, page: { space, slug } },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Version introuvable.');
    return { version: row.version, title: row.title, body: row.body };
  }

  /** Retour arrière : la version choisie redevient la version courante (nouvelle version). */
  async restore(
    principal: Principal,
    space: ContentSpace,
    slug: string,
    version: number,
    request: FastifyRequest,
  ) {
    if (!canEditContent(principal, space)) throw new AppError('FORBIDDEN');
    const page = await this.services.prisma.contentPage.findUnique({
      where: { space_slug: { space, slug } },
      include: { versions: { where: { version } } },
    });
    const old = page?.versions[0];
    if (!page || !old) throw new AppError('NOT_FOUND', 'Version introuvable.');
    return this.save(
      principal,
      {
        space,
        slug,
        title: old.title,
        kind: page.kind as ContentSummary['kind'],
        banner: page.banner,
        order: page.order,
        status: old.status as ContentSummary['status'],
        body: old.body,
        note: `Retour à la version ${String(version)}`,
      },
      request,
    );
  }
}

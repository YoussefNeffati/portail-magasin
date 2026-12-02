import type { ContentKind, ContentSpace } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import { can, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { authorName } from './contents.js';

export interface StructureEntry {
  space: ContentSpace;
  slug: string;
  title: string;
  kind: ContentKind;
  order: number;
}

/**
 * Arborescence des contenus reprise du prototype (version 6) : uniquement les titres des
 * rubriques, jamais leurs textes. Chaque service rédige ensuite ses pages (hypothèse E4) ;
 * une page sans texte n'est montrée qu'aux personnes qui peuvent l'éditer.
 */
export const CONTENT_STRUCTURE: readonly StructureEntry[] = [
  // RH : process RH
  { space: 'HR', slug: 'embauche', title: 'Embauche', kind: 'PROCEDURE', order: 10 },
  { space: 'HR', slug: 'disciplinaire', title: 'Disciplinaire', kind: 'PROCEDURE', order: 20 },
  {
    space: 'HR',
    slug: 'planning-et-horaires',
    title: 'Planning et horaires',
    kind: 'PROCEDURE',
    order: 30,
  },
  { space: 'HR', slug: 'paie', title: 'Paie', kind: 'PROCEDURE', order: 40 },
  { space: 'HR', slug: 'visite-medicale', title: 'Visite médicale', kind: 'PROCEDURE', order: 50 },
  {
    space: 'HR',
    slug: 'accident-du-travail',
    title: 'Accident du travail et de trajet',
    kind: 'PROCEDURE',
    order: 60,
  },
  {
    space: 'HR',
    slug: 'entretiens',
    title: 'Entretien professionnel et entretien annuel',
    kind: 'PROCEDURE',
    order: 70,
  },
  {
    space: 'HR',
    slug: 'documents-et-liens-rh',
    title: 'Documents et liens RH',
    kind: 'PAGE',
    order: 80,
  },
  // RH : développement des Hommes
  { space: 'HR', slug: 'formation', title: 'Formation', kind: 'PROCEDURE', order: 110 },
  { space: 'HR', slug: 'recrutement', title: 'Recrutement', kind: 'PROCEDURE', order: 120 },
  {
    space: 'HR',
    slug: 'charte-des-apprentis',
    title: 'Charte des apprentis',
    kind: 'SHEET',
    order: 130,
  },
  {
    space: 'HR',
    slug: 'charte-des-stagiaires',
    title: 'Charte des stagiaires',
    kind: 'SHEET',
    order: 140,
  },
  // Juridique
  {
    space: 'LEGAL',
    slug: 'controles-hygiene-ddpp',
    title: 'Contrôles d’hygiène et DDPP',
    kind: 'PROCEDURE',
    order: 10,
  },
  {
    space: 'LEGAL',
    slug: 'commission-de-securite',
    title: 'Commission de sécurité',
    kind: 'PROCEDURE',
    order: 20,
  },
  {
    space: 'LEGAL',
    slug: 'sinistres-et-assurance',
    title: 'Sinistres et assurance',
    kind: 'PROCEDURE',
    order: 30,
  },
  {
    space: 'LEGAL',
    slug: 'sinistre-corporel',
    title: 'Sinistre corporel',
    kind: 'PROCEDURE',
    order: 40,
  },
  {
    space: 'LEGAL',
    slug: 'intoxication-alimentaire',
    title: 'Intoxication alimentaire (TIAC)',
    kind: 'PROCEDURE',
    order: 50,
  },
  { space: 'LEGAL', slug: 'livrets', title: 'Livrets', kind: 'PAGE', order: 60 },
  // Technique, Informatique, Flux financier
  {
    space: 'TECHNICAL',
    slug: 'livret-technique',
    title: 'Livret technique',
    kind: 'PAGE',
    order: 10,
  },
  {
    space: 'IT',
    slug: 'livret-informatique',
    title: 'Livret informatique',
    kind: 'PAGE',
    order: 10,
  },
  {
    space: 'FINANCE',
    slug: 'guide-des-procedures-des-flux',
    title: 'Guide des procédures des flux',
    kind: 'PROCEDURE',
    order: 10,
  },
];

/**
 * Crée les pages manquantes de l'arborescence, en brouillon (« en attente de validation ») et
 * sans texte. Idempotent : une page existante (même modifiée) n'est jamais touchée.
 */
export async function createContentStructure(
  services: AppServices,
  principal: Principal,
  request: FastifyRequest,
): Promise<{ created: number; existing: number }> {
  if (!can(principal, 'admin')) throw new AppError('FORBIDDEN');
  const { prisma, audit } = services;
  const author = await authorName(services, principal);
  return prisma.$transaction(async (tx) => {
    const present = await tx.contentPage.findMany({
      where: { OR: CONTENT_STRUCTURE.map(({ space, slug }) => ({ space, slug })) },
      select: { space: true, slug: true },
    });
    const known = new Set(present.map((row) => `${row.space}/${row.slug}`));
    const missing = CONTENT_STRUCTURE.filter((entry) => !known.has(`${entry.space}/${entry.slug}`));
    for (const entry of missing) {
      const page = await tx.contentPage.create({
        data: {
          ...entry,
          banner: null,
          status: 'PENDING',
          body: '',
          version: 1,
          updatedBy: author,
        },
      });
      await tx.contentVersion.create({
        data: {
          pageId: page.id,
          version: 1,
          title: entry.title,
          status: 'PENDING',
          body: '',
          note: 'Page créée par l’arborescence des contenus',
          createdBy: author,
        },
      });
    }
    await audit.record(
      {
        action: 'content.structure',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'content',
        after: { created: missing.map((entry) => `${entry.space}/${entry.slug}`) },
        request,
      },
      tx,
    );
    return { created: missing.length, existing: present.length };
  });
}

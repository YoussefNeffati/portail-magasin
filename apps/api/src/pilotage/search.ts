import type { SearchGroup, SearchResult } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import { bannerFilter, visibleBanners } from '../contents/contents.js';
import { DocumentService } from '../contents/documents.js';
import { readableContentFilter } from '../policy/contents.js';
import { discrepancyScope, financeAuditScope } from '../policy/finance.js';
import { canReadSanctionDetail, sanctionDetailScope, sanctionStatusScope } from '../policy/hr.js';
import { interventionScope, interventionView } from '../policy/interventions.js';
import { canReadLegalDetail, legalDetailScope, legalOwnScope } from '../policy/legal.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';

/** Nombre maximal de résultats par groupe : la recherche oriente, la liste du module détaille. */
export const SEARCH_LIMIT = 5;

const insensitive = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** Magasin : code Gescode (préfixe) ou nom. */
const storeMatch = (q: string) => ({
  store: { OR: [{ gescode: { startsWith: q } }, { name: insensitive(q) }] },
});

const storeLabel = (store: { gescode: string; name: string }) => `${store.gescode} · ${store.name}`;

/**
 * Recherche globale (prompt 07, tâche 6). Chaque module y applique **sa propre** règle de
 * périmètre, issue du module de politique : un résultat n'apparaît que si l'utilisateur pourrait
 * l'ouvrir depuis le module. Les dossiers RH et juridiques ne sont cherchés que par numéro ou
 * magasin, et leurs résultats n'exposent ni nom de salarié ni montant.
 */
export class SearchService {
  constructor(private readonly services: AppServices) {}

  async search(principal: Principal, q: string, request: FastifyRequest) {
    const groups = await Promise.all([
      this.contents(principal, q),
      this.documents(principal, q),
      this.contacts(principal, q),
      this.interventions(principal, q),
      this.discrepancies(principal, q),
      this.audits(principal, q),
      this.sanctions(principal, q),
      this.legal(principal, q),
    ]);
    const items = groups.flat();
    const sensitive = items.filter((item) => item.group === 'sanctions' || item.group === 'legal');
    if (sensitive.length > 0)
      // Le texte cherché n'est pas journalisé : il peut contenir un nom.
      await this.services.audit.record({
        action: 'search.sensitive',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'search',
        metadata: {
          sanctions: sensitive.filter((item) => item.group === 'sanctions').length,
          legal: sensitive.filter((item) => item.group === 'legal').length,
        },
        request,
      });
    return { q, items };
  }

  private result(
    group: SearchGroup,
    id: string,
    title: string,
    subtitle: string | null,
    link: string,
  ): SearchResult {
    return { group, id, title, subtitle, link };
  }

  private async contents(principal: Principal, q: string) {
    const banners = await visibleBanners(this.services, principal);
    const rows = await this.services.prisma.contentPage.findMany({
      where: {
        AND: [bannerFilter(banners), readableContentFilter(principal), { title: insensitive(q) }],
      },
      orderBy: { title: 'asc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result('contents', row.id, row.title, null, `/contenus/${row.space}/${row.slug}`),
    );
  }

  private async documents(principal: Principal, q: string) {
    const scope = await new DocumentService(this.services).scope(principal);
    const rows = await this.services.prisma.document.findMany({
      where: { AND: [scope, { title: insensitive(q) }] },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: [{ title: 'asc' }, { version: 'desc' }],
      distinct: ['title', 'type', 'storeId'],
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result(
        'documents',
        row.id,
        row.title,
        row.store ? storeLabel(row.store) : null,
        `/documentation?type=${row.type}`,
      ),
    );
  }

  private async contacts(principal: Principal, q: string) {
    const banners = await visibleBanners(this.services, principal);
    const rows = await this.services.prisma.contact.findMany({
      where: {
        AND: [bannerFilter(banners), { OR: [{ name: insensitive(q) }, { role: insensitive(q) }] }],
      },
      orderBy: { name: 'asc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result('contacts', row.id, row.name, row.role, '/contacts-utiles'),
    );
  }

  private async interventions(principal: Principal, q: string) {
    const view = interventionView(principal);
    if (!view) return [];
    // Vue « suivi » : le stade seulement, donc pas de recherche dans la description.
    const text = view === 'track' ? [] : [{ description: insensitive(q) }];
    const rows = await this.services.prisma.interventionRequest.findMany({
      where: {
        AND: [
          interventionScope(principal),
          { OR: [{ number: { startsWith: q.toUpperCase() } }, storeMatch(q), ...text] },
        ],
      },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result(
        'interventions',
        row.id,
        view === 'track' ? row.number : `${row.number} · ${row.breakdownType}`,
        storeLabel(row.store),
        `/interventions/${row.id}`,
      ),
    );
  }

  private async discrepancies(principal: Principal, q: string) {
    const rows = await this.services.prisma.cashDiscrepancy.findMany({
      where: {
        AND: [
          discrepancyScope(principal),
          { OR: [{ number: { startsWith: q.toUpperCase() } }, storeMatch(q)] },
        ],
      },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result(
        'discrepancies',
        row.id,
        row.number,
        storeLabel(row.store),
        `/finance/ecarts/${row.id}`,
      ),
    );
  }

  private async audits(principal: Principal, q: string) {
    const rows = await this.services.prisma.financeAudit.findMany({
      where: {
        AND: [
          financeAuditScope(principal),
          { OR: [{ number: { startsWith: q.toUpperCase() } }, storeMatch(q)] },
        ],
      },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: { auditDate: 'desc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result('audits', row.id, row.number, storeLabel(row.store), `/finance/audits/${row.id}`),
    );
  }

  private async sanctions(principal: Principal, q: string) {
    const detail = canReadSanctionDetail(principal);
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: {
        AND: [
          detail ? sanctionDetailScope(principal) : sanctionStatusScope(principal),
          { OR: [{ number: { startsWith: q.toUpperCase() } }, storeMatch(q)] },
        ],
      },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result(
        'sanctions',
        row.id,
        row.number,
        storeLabel(row.store),
        detail ? `/rh/sanctions/${row.id}` : '/rh/sanctions/statuts',
      ),
    );
  }

  private async legal(principal: Principal, q: string) {
    const detail = canReadLegalDetail(principal);
    const rows = await this.services.prisma.legalCase.findMany({
      where: {
        AND: [
          detail ? legalDetailScope(principal) : legalOwnScope(principal),
          { OR: [{ number: { startsWith: q.toUpperCase() } }, storeMatch(q)] },
        ],
      },
      include: { store: { select: { gescode: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: SEARCH_LIMIT,
    });
    return rows.map((row) =>
      this.result(
        'legal',
        row.id,
        row.number,
        storeLabel(row.store),
        detail ? `/juridique/dossiers/${row.id}` : `/juridique/mes-declarations/${row.id}`,
      ),
    );
  }
}

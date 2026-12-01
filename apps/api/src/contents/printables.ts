import { AppError } from '../errors.js';
import { heading, line, PRIMARY, render } from '../documents/pdf.js';
import { storeScope, type Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';

/** Texte brut d'un Markdown pour le PDF (aucun HTML n'est interprété). */
export function markdownToPlainLines(markdown: string): { text: string; heading: boolean }[] {
  return markdown
    .split(/\r?\n/)
    .map((raw) => raw.trimEnd())
    .filter((raw, index, all) => raw !== '' || (index > 0 && all[index - 1] !== ''))
    .map((raw) => {
      const isHeading = /^#{1,6}\s/.test(raw);
      const text = raw
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\s*[-*+]\s+/, '• ')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\*(.+?)\*/g, '$1')
        .replace(/`(.+?)`/g, '$1')
        .replace(/\[(.+?)\]\((.+?)\)/g, '$1 ($2)')
        .replace(/<[^>]*>/g, '');
      return { text, heading: isHeading };
    });
}

/**
 * Documents pré-remplis imprimables (prompt 07, tâche 3), générés à partir des données du
 * magasin. Le texte des affichages vient d'un contenu éditable (aucun texte légal écrit en dur).
 */
export class PrintableService {
  constructor(private readonly services: AppServices) {}

  private async store(principal: Principal, storeId: string) {
    const store = await this.services.prisma.store.findFirst({
      // AND explicite : le filtre de périmètre contient lui-même une clé « id ».
      where: { AND: [{ id: storeId }, storeScope(principal)] },
      include: {
        legalEntity: { select: { name: true } },
        regionalManager: { select: { firstName: true, lastName: true, phone: true, email: true } },
        hrOfficer: { select: { firstName: true, lastName: true, phone: true, email: true } },
      },
    });
    if (!store) throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    return store;
  }

  async notices(principal: Principal, storeId: string): Promise<Buffer> {
    const store = await this.store(principal, storeId);
    const page = await this.services.prisma.contentPage.findUnique({
      where: { space_slug: { space: 'HR', slug: 'affichages-obligatoires' } },
    });
    const person = (
      value: {
        firstName: string;
        lastName: string;
        phone: string | null;
        email: string | null;
      } | null,
    ) =>
      value
        ? `${value.firstName} ${value.lastName}${value.phone ? ` – ${value.phone}` : ''}${value.email ? ` – ${value.email}` : ''}`
        : null;
    return render(
      (doc) => {
        doc
          .fillColor(PRIMARY)
          .font('Helvetica-Bold')
          .fontSize(18)
          .text('Affichages obligatoires')
          .fillColor('black');
        doc
          .font('Helvetica')
          .fontSize(10)
          .text(`${store.legalEntity.name} – magasin ${store.gescode} ${store.name}`);
        heading(doc, 'Coordonnées du magasin');
        line(
          doc,
          'Adresse',
          [store.addressLine, [store.postalCode, store.city].filter(Boolean).join(' ')]
            .filter(Boolean)
            .join(', ') || null,
        );
        line(doc, 'Téléphone', store.phone);
        line(doc, 'Horaires', store.openingHours);
        line(doc, 'Manager régional', person(store.regionalManager));
        line(doc, 'Chargé(e) RH', person(store.hrOfficer));
        line(doc, 'Convention collective', store.collectiveAgreement);
        if (!page) {
          heading(doc, 'Textes à afficher');
          doc.text('Le texte des affichages obligatoires n’a pas encore été fourni par la RH.');
          return;
        }
        if (page.status !== 'VALIDATED') {
          doc
            .moveDown()
            .fillColor('#b91c1c')
            .font('Helvetica-Bold')
            .text('EN ATTENTE DE VALIDATION')
            .fillColor('black')
            .font('Helvetica');
        }
        heading(doc, page.title);
        for (const item of markdownToPlainLines(page.body)) {
          if (item.heading)
            doc.moveDown(0.4).font('Helvetica-Bold').text(item.text).font('Helvetica');
          else doc.text(item.text);
        }
        doc
          .moveDown()
          .fontSize(8)
          .fillColor('#52606d')
          .text(`Version ${String(page.version)} du ${page.updatedAt.toLocaleDateString('fr-FR')}`);
        // Document destiné à l'affichage en magasin : pas de mention de confidentialité.
      },
      `Affichages obligatoires – ${store.gescode}`,
      { confidential: false },
    );
  }

  /** Formulaire d'accident : en-tête pré-rempli, rubriques génériques à compléter à la main. */
  async accidentForm(principal: Principal, storeId: string): Promise<Buffer> {
    const store = await this.store(principal, storeId);
    const blank = (doc: PDFKit.PDFDocument, label: string, lines = 1) => {
      doc.font('Helvetica-Bold').text(label).font('Helvetica');
      for (let index = 0; index < lines; index += 1) doc.text('_'.repeat(90));
      doc.moveDown(0.3);
    };
    return render((doc) => {
      doc
        .fillColor(PRIMARY)
        .font('Helvetica-Bold')
        .fontSize(18)
        .text('Déclaration interne d’accident')
        .fillColor('black');
      doc
        .font('Helvetica')
        .fontSize(10)
        .text(
          'À compléter sur place puis à transmettre au service concerné. Ne remplace aucune déclaration officielle.',
        );
      heading(doc, 'Magasin');
      line(doc, 'Entité', store.legalEntity.name);
      line(doc, 'Magasin', `${store.gescode} – ${store.name}`);
      line(
        doc,
        'Adresse',
        [store.addressLine, [store.postalCode, store.city].filter(Boolean).join(' ')]
          .filter(Boolean)
          .join(', ') || null,
      );
      line(doc, 'Téléphone', store.phone);
      heading(doc, 'Accident');
      blank(doc, 'Date et heure');
      blank(doc, 'Lieu précis dans le magasin');
      blank(doc, 'Personne concernée (catégorie : salarié, client, prestataire, autre)');
      blank(doc, 'Circonstances', 4);
      blank(doc, 'Secours appelés (oui / non) et heure');
      blank(doc, 'Témoins présents (oui / non)');
      heading(doc, 'Déclarant');
      blank(doc, 'Nom, prénom et fonction');
      blank(doc, 'Date et signature');
    }, `Formulaire d’accident – ${store.gescode}`);
  }
}

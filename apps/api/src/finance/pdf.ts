import {
  ACTION_PRIORITY_LABELS,
  ACTION_STATUS_LABELS,
  AUDIT_LEVEL_LABELS,
  DISCREPANCY_REASON_LABELS,
  formatBasisPoints,
  formatEuros,
  itemOutcome,
  type ActionPlanDto,
  type AuditAnswers,
  type AuditLevel,
  type AuditSection,
  type AuditThresholds,
  type DiscrepancyReason,
  type DiscrepancyStats,
  type FinanceAuditStats,
} from '@portail/shared';
import { SPACE_COLORS } from '../documents/export-kit.js';
import { barChart, documentTitle, heading, line, render } from '../documents/pdf.js';

const day = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' });

const FINANCE = { space: 'FINANCE' } as const;

function title(doc: PDFKit.PDFDocument, text: string, subtitle: string[]): void {
  doc
    .fillColor(`#${SPACE_COLORS.FINANCE}`)
    .font('Helvetica-Bold')
    .fontSize(18)
    .text(text)
    .fillColor('black');
  doc.font('Helvetica').fontSize(10);
  for (const lineText of subtitle) doc.text(lineText);
}

export interface DiscrepancySummaryData {
  number: string;
  store: { gescode: string; name: string };
  entityName: string;
  date: string;
  amountCents: number;
  reason: DiscrepancyReason;
  comment: string | null;
  declarant: string;
  attachments: string[];
  createdAt: Date;
}

/** Récapitulatif joint au mail du service Flux financier (prompt 04, tâche 2). */
export function buildDiscrepancySummaryPdf(data: DiscrepancySummaryData): Promise<Buffer> {
  return render(
    (doc) => {
      title(doc, `Écart de caisse ${data.number}`, [
        `${data.entityName} – magasin ${data.store.gescode} ${data.store.name}`,
        `Déclaré le ${data.createdAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`,
      ]);
      heading(doc, 'Écart');
      line(doc, 'Date de l’écart', day(data.date));
      line(doc, 'Montant', formatEuros(data.amountCents));
      line(doc, 'Sens', data.amountCents > 0 ? 'Excédent' : 'Manque');
      line(doc, 'Motif', DISCREPANCY_REASON_LABELS[data.reason]);
      line(doc, 'Commentaire', data.comment);
      heading(doc, 'Déclarant');
      line(doc, 'Déclaré par', data.declarant);
      heading(doc, 'Pièces jointes');
      doc.text(data.attachments.length ? data.attachments.join(', ') : 'Aucune.');
    },
    `Écart de caisse ${data.number}`,
    FINANCE,
  );
}

export function buildDiscrepancyStatsPdf(
  stats: DiscrepancyStats,
  scopeLabel: string,
  generatedAt = new Date(),
): Promise<Buffer> {
  return render(
    (doc) => {
      documentTitle(doc, 'Écarts de caisse – statistiques', {
        ...FINANCE,
        scopeLabel,
        generatedAt,
      });
      heading(doc, 'Synthèse');
      line(doc, 'Écarts', String(stats.count));
      line(doc, 'Montant cumulé', formatEuros(stats.totalCents));
      line(doc, 'Excédents', formatEuros(stats.positiveCents));
      line(doc, 'Manques', formatEuros(stats.negativeCents));
      barChart(doc, 'Par motif', stats.byReason);
      barChart(doc, 'Par mois', stats.byMonth);
      barChart(doc, 'Par magasin (15 premiers)', stats.byStore);
      barChart(doc, 'Par MR', stats.byManager);
      barChart(doc, 'Par DR', stats.byDirector);
    },
    'Statistiques des écarts de caisse',
    FINANCE,
  );
}

const OUTCOME_LABELS = {
  COMPLIANT: 'Conforme',
  NON_COMPLIANT: 'Non conforme',
  NOT_SCORED: '—',
  MISSING: 'Sans réponse',
} as const;

function answerText(
  item: AuditSection['items'][number],
  answer: AuditAnswers[string] | undefined,
): string {
  if (!answer) return '—';
  if (item.type === 'AMOUNT') return formatEuros(answer.amountCents);
  const labels: Record<string, string> = {
    COMPLIANT: 'Conforme',
    NON_COMPLIANT: 'Non conforme',
    NA: 'N/A',
    YES: 'Oui',
    NO: 'Non',
  };
  return answer.value ? (labels[answer.value] ?? answer.value) : '—';
}

export interface AuditReportData {
  number: string;
  store: { gescode: string; name: string };
  auditDate: string;
  auditor: string;
  modelName: string;
  modelVersion: number;
  status: 'DRAFT' | 'VALIDATED';
  scoreBp: number | null;
  level: AuditLevel | null;
  thresholds: AuditThresholds;
  sections: readonly AuditSection[];
  answers: AuditAnswers;
  generalComment: string | null;
  criticalItems: readonly string[];
  actionPlans: readonly ActionPlanDto[] | undefined;
}

/** Rapport d'audit imprimable (prompt 04, tâche 10). */
export function buildAuditReportPdf(data: AuditReportData): Promise<Buffer> {
  return render(
    (doc) => {
      title(doc, `Audit ${data.number}`, [
        `Magasin ${data.store.gescode} ${data.store.name} – audit du ${day(data.auditDate)}`,
        `Auditeur : ${data.auditor} – modèle « ${data.modelName} », version ${String(data.modelVersion)}`,
        data.status === 'DRAFT' ? 'BROUILLON : résultat provisoire' : 'Audit validé',
      ]);
      heading(doc, 'Résultat');
      line(doc, 'Score', formatBasisPoints(data.scoreBp));
      line(doc, 'Niveau', data.level ? AUDIT_LEVEL_LABELS[data.level] : null);
      line(
        doc,
        'Seuils',
        `Satisfaisant à partir de ${formatBasisPoints(data.thresholds.satisfactoryMinBp)}, à améliorer à partir de ${formatBasisPoints(data.thresholds.toImproveMinBp)}`,
      );
      if (data.criticalItems.length > 0)
        line(doc, 'Items critiques non conformes', String(data.criticalItems.length));
      line(doc, 'Commentaire général', data.generalComment);
      for (const section of data.sections) {
        heading(doc, section.title);
        for (const item of section.items) {
          if (doc.y > doc.page.height - doc.page.margins.bottom - 40) doc.addPage();
          const answer = data.answers[item.key];
          const outcome = itemOutcome(item, answer);
          doc
            .font('Helvetica-Bold')
            .text(`${item.critical ? '[Critique] ' : ''}${item.label}`)
            .font('Helvetica')
            .text(
              `Réponse : ${answerText(item, answer)}${outcome === 'NOT_SCORED' ? '' : ` – ${OUTCOME_LABELS[outcome]}`}`,
            );
          if (answer?.comment) doc.fillColor('#52606d').text(answer.comment).fillColor('black');
          doc.moveDown(0.3);
        }
      }
      if (data.actionPlans) {
        heading(doc, 'Plans d’action');
        if (data.actionPlans.length === 0) doc.text('Aucun plan d’action.');
        for (const plan of data.actionPlans) {
          doc.text(
            `• ${plan.action} – ${ACTION_PRIORITY_LABELS[plan.priority]}, échéance ${day(plan.dueDate)}, ${plan.owner} – ${ACTION_STATUS_LABELS[plan.status]}${plan.overdue ? ' (en retard)' : ''}`,
          );
        }
      }
    },
    `Audit ${data.number}`,
    FINANCE,
  );
}

export function buildAuditStatsPdf(
  stats: FinanceAuditStats,
  scopeLabel: string,
  groupLabel: string,
  generatedAt = new Date(),
): Promise<Buffer> {
  return render(
    (doc) => {
      documentTitle(doc, 'Audits de magasin – statistiques', {
        ...FINANCE,
        scopeLabel,
        generatedAt,
      });
      heading(doc, 'Synthèse');
      line(doc, 'Audits validés', String(stats.count));
      line(doc, 'Score moyen', formatBasisPoints(stats.averageScoreBp));
      line(doc, 'Plans d’action en retard', String(stats.overdueActions.length));
      barChart(doc, 'Par niveau', stats.byLevel);
      barChart(
        doc,
        `Score moyen par ${groupLabel} (en %)`,
        stats.byGroup.map((row) => ({
          label: row.label,
          count: Math.round((row.averageScoreBp ?? 0) / 100),
        })),
      );
      barChart(doc, 'Items les plus souvent non conformes', stats.topNonCompliant);
    },
    'Statistiques des audits',
    FINANCE,
  );
}

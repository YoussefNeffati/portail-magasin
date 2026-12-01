import {
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_STATUS_LABELS,
  interventionDetailSchema,
  interventionTrackSchema,
  URGENCY_LABELS,
  type InterventionDetail,
} from '@portail/shared';
import { useParams, useLocation, Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { AttachmentList } from './AttachmentList';
import { HeadquartersActions } from './HeadquartersActions';
import { StoreReply } from './StoreReply';
import { formatDateTime, formatDay, statusTone } from './labels';
import { useRecordRecent } from '../home/recent';

const detailResponseSchema = z.union([
  interventionTrackSchema.extend({ trackOnly: z.literal(true) }),
  interventionDetailSchema,
]);

/** Fiche d'une demande : informations, fil des échanges et actions permises (le serveur décide). */
export function InterventionDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const created = (location.state as { created?: string } | null)?.created;
  const { data, error, reload } = useApi(`/interventions/${id}`, detailResponseSchema);
  useRecordRecent(
    data && {
      type: 'intervention',
      resourceId: id,
      label: `Demande ${data.number}`,
      link: `/interventions/${id}`,
    },
  );

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;

  return (
    <section aria-labelledby="titre-demande" className="page">
      <p>
        <Link to="/interventions">← Toutes les demandes</Link>
      </p>
      {created && (
        <Alert tone="success">Demande {created} enregistrée. Le service est prévenu.</Alert>
      )}
      <div className="page-header">
        <h1 id="titre-demande">Demande {data.number}</h1>
        <span className={`badge badge-large tone-${statusTone(data.status)}`}>
          {INTERVENTION_STATUS_LABELS[data.status]}
        </span>
      </div>
      <p className="muted">
        {data.store.gescode} – {data.store.name} · {INTERVENTION_SERVICE_LABELS[data.service]} ·{' '}
        {URGENCY_LABELS[data.urgency]} · créée le {formatDateTime(data.createdAt)}
      </p>
      {'trackOnly' in data ? (
        <Alert tone="info">
          Votre profil permet de suivre le stade de la demande, pas son contenu.
        </Alert>
      ) : (
        <FullDetail detail={data} reload={reload} />
      )}
    </section>
  );
}

function FullDetail({ detail, reload }: { detail: InterventionDetail; reload: () => void }) {
  const { session, hasPermission } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const rows: [string, string][] = [
    ['Type de panne', detail.breakdownType],
    ['Description', detail.description],
    ['Commentaire', detail.comment ?? '—'],
    [
      'Déclarant',
      detail.declarantName
        ? `${detail.declarantName}${detail.declarantRole ? ` (${detail.declarantRole})` : ''}`
        : '—',
    ],
    ['Prestataire', detail.provider?.name ?? '—'],
    ['Échéance', formatDay(detail.deadline)],
    [
      'Intervention',
      detail.startDate ? `du ${formatDay(detail.startDate)} au ${formatDay(detail.endDate)}` : '—',
    ],
  ];
  if (!isStore) {
    rows.push(['Montant HT', formatEuros(detail.amountExcludingTaxCents)]);
    if (detail.activity) rows.push(['Activité', detail.activity]);
    if (detail.hqComment) rows.push(['Commentaire du siège', detail.hqComment]);
  }
  if (detail.statusReason) rows.push(['Motif', detail.statusReason]);

  return (
    <div className="detail-grid">
      <div className="detail-main">
        <div className="card">
          <dl className="definition-list">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <AttachmentList attachments={detail.attachments} />
        {isStore && hasPermission('di.comment') && <StoreReply detail={detail} onDone={reload} />}
        <Timeline detail={detail} isStore={isStore} />
      </div>
      {!isStore && (
        <aside className="detail-side" aria-label="Actions du siège">
          <HeadquartersActions detail={detail} onDone={reload} />
        </aside>
      )}
    </div>
  );
}

function Timeline({ detail, isStore }: { detail: InterventionDetail; isStore: boolean }) {
  return (
    <div className="card">
      <h2>Historique</h2>
      {detail.events.length === 0 && <p className="muted">Aucun événement.</p>}
      <ol className="timeline">
        {[...detail.events].reverse().map((event) => (
          <li key={event.id} className="timeline-item">
            <p className="timeline-meta">
              <strong>{event.declarantName ?? event.authorLabel}</strong>
              {event.declarantRole
                ? ` (${event.declarantRole}${event.viaSharedAccount ? ', compte magasin' : ''})`
                : ''}{' '}
              · <time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
              {!isStore && !event.visibleToStore && (
                <span className="badge badge-muted">Interne</span>
              )}
            </p>
            <p className="timeline-title">{eventTitle(event.type, event.data)}</p>
            {event.text && <p className="timeline-text">{event.text}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

const EVENT_TITLES: Record<string, string> = {
  CREATED: 'Demande créée',
  QUALIFIED: 'Demande qualifiée',
  COMMENT: 'Commentaire',
  STORE_REPLY: 'Réponse du magasin',
  UPDATED: 'Suivi mis à jour',
  PROVIDER_CHANGED: 'Prestataire choisi',
  REASSIGNED: 'Demande réaffectée',
  QUOTE_ADDED: 'Devis enregistré',
  QUOTE_DECIDED: 'Décision sur devis',
  INVOICE_ADDED: 'Facture enregistrée',
  PAYMENT_VALIDATED: 'Paiement validé',
  ATTACHMENT_ADDED: 'Pièce jointe ajoutée',
  ATTACHMENT_REJECTED: 'Pièce jointe refusée (analyse antivirus)',
  WORK_ORDER_QUEUED: 'Bon d’intervention préparé',
  WORK_ORDER_SENT: 'Bon d’intervention envoyé',
  WORK_ORDER_FAILED: 'Échec d’envoi du bon',
  REMINDER_ADDED: 'Relance programmée',
  REMINDER_DUE: 'Relance à faire',
  REMINDER_DONE: 'Relance traitée',
};

function eventTitle(type: string, data: unknown): string {
  if (
    (type === 'STATUS_CHANGED' || type === 'QUALIFIED') &&
    data &&
    typeof data === 'object' &&
    'to' in data
  ) {
    const to = (data as { to: keyof typeof INTERVENTION_STATUS_LABELS }).to;
    return `Stade : ${INTERVENTION_STATUS_LABELS[to]}`;
  }
  return EVENT_TITLES[type] ?? type;
}

import type { AttachmentDto } from '@portail/shared';
import { useState } from 'react';
import { z } from 'zod';
import { api, errorMessage } from '../../api/client';
import { Alert } from '../../components/Alert';
import { formatBytes } from '../../utils/images';
import { formatDateTime } from './labels';

const KIND_LABELS: Record<AttachmentDto['kind'], string> = {
  PHOTO: 'Photo',
  QUOTE: 'Devis',
  INVOICE: 'Facture',
  WORK_ORDER: 'Bon d’intervention',
  OTHER: 'Document',
};

const linkSchema = z.object({ url: z.string(), expiresAt: z.string() });

/** Pièces jointes : ouverture par un lien signé à durée courte, demandé au moment du clic. */
export function AttachmentList({ attachments }: { attachments: AttachmentDto[] }) {
  const [error, setError] = useState<string>();
  if (attachments.length === 0) return null;

  async function open(id: string) {
    setError(undefined);
    // La fenêtre s'ouvre pendant le clic (sinon bloquée), puis reçoit le lien signé.
    const target = window.open('', '_blank', 'noopener');
    try {
      const { url } = await api(`/attachments/${id}/link`, { schema: linkSchema });
      if (target) target.location.href = url;
      else window.location.assign(url);
    } catch (caught) {
      target?.close();
      setError(errorMessage(caught));
    }
  }

  return (
    <div className="card">
      <h2>Pièces jointes</h2>
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="list" aria-label="Pièces jointes">
        {attachments.map((attachment) => (
          <li key={attachment.id} className="list-item row">
            <span>
              <strong>{KIND_LABELS[attachment.kind]}</strong> · {attachment.fileName} (
              {formatBytes(attachment.size)}) · {formatDateTime(attachment.createdAt)}
            </span>
            {attachment.scanStatus === 'CLEAN' ? (
              <button
                type="button"
                className="button-secondary"
                onClick={() => void open(attachment.id)}
              >
                Ouvrir
              </button>
            ) : (
              <span className="badge badge-warning">
                {attachment.scanStatus === 'INFECTED' ? 'Refusé (antivirus)' : 'Analyse en cours'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

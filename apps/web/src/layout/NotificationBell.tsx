import { notificationSchema } from '@portail/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { api } from '../api/client';
import { useApi } from '../api/useApi';
import { formatDateTime } from '../pages/interventions/labels';

const listSchema = z.object({ items: z.array(notificationSchema), unread: z.number().int() });
const REFRESH_MS = 60_000;

/** Notifications internes : compteur dans l'en-tête, liste déroulante, marquage comme lu. */
export function NotificationBell() {
  const { data, reload } = useApi('/notifications', listSchema);
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(reload, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [reload]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const unread = data?.unread ?? 0;
  const markRead = (id: string) => {
    void api(`/notifications/${id}/read`, { method: 'POST' })
      .then(reload)
      .catch(() => undefined);
    setOpen(false);
  };

  return (
    <div className="notifications" ref={panel}>
      <button
        type="button"
        className="button-ghost"
        aria-expanded={open}
        aria-controls="panneau-notifications"
        onClick={() => {
          setOpen(!open);
        }}
      >
        Notifications
        {unread > 0 && (
          <span className="counter" aria-label={`${String(unread)} non lue(s)`}>
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div
          id="panneau-notifications"
          className="notifications-panel card"
          role="region"
          aria-label="Notifications"
        >
          {unread > 0 && (
            <button
              type="button"
              className="button-ghost"
              onClick={() =>
                void api('/notifications/read-all', { method: 'POST' })
                  .then(reload)
                  .catch(() => undefined)
              }
            >
              Tout marquer comme lu
            </button>
          )}
          {data?.items.length === 0 && <p className="muted">Aucune notification.</p>}
          <ul className="list">
            {data?.items.map((item) => (
              <li key={item.id} className={`list-item row${item.readAt ? '' : ' unread'}`}>
                {item.link ? (
                  <Link
                    to={item.link}
                    onClick={() => {
                      markRead(item.id);
                    }}
                  >
                    <strong>{item.title}</strong>
                  </Link>
                ) : (
                  <strong>{item.title}</strong>
                )}
                <span className="block">{item.body}</span>
                <span className="muted block">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

import type { SpaceKey } from './spaces';

export type IconName = SpaceKey | 'home' | 'suivi' | 'contacts' | 'logout' | 'store' | 'chevron';

/** Pictogrammes au trait de la navigation (décoratifs : le libellé est toujours écrit à côté). */
const PATHS: Readonly<Record<IconName, string>> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v9.5h5v-5h3v5h5V10',
  rh: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18.5 14.5A6.5 6.5 0 0 1 21.5 20',
  juridique: 'M12 3v18M5 21h14M6 7h12M6 7l-3 7a3 3 0 0 0 6 0L6 7Zm12 0-3 7a3 3 0 0 0 6 0l-3-7Z',
  technique:
    'M14.5 6.5a4 4 0 0 0-5.3 5.3L3.5 17.5l3 3 5.7-5.7a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z',
  informatique: 'M3.5 5h17v11h-17zM9 20h6M12 16v4',
  finance: 'M4 7h16v12H4zM4 11h16M8 15h3M16.5 4.5 8 7',
  ressources: 'M6 3.5h8l4 4V20.5H6zM14 3.5V8h4M9 12h6M9 16h6',
  acces: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5a7.5 7.5 0 0 1 15 0',
  suivi: 'M5 5h14M5 12h14M5 19h9M3 5h.01M3 12h.01M3 19h.01',
  contacts:
    'M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM11.5 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 16.5a3.5 3.5 0 0 1 7 0M18 8h2M18 12h2',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  store: 'M4 10v10h16V10M3 10l2-6h14l2 6H3Zm6 10v-6h6v6',
  chevron: 'm7 10 5 5 5-5',
};

export function SpaceIcon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

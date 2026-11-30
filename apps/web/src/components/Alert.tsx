import type { ReactNode } from 'react';

/** Message d'état : « error » est annoncé immédiatement, « info » et « success » poliment. */
export function Alert({
  tone,
  children,
}: {
  tone: 'error' | 'info' | 'success';
  children: ReactNode;
}) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

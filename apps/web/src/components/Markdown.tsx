import { useMemo } from 'react';
import { renderMarkdown } from './markdown';

export function Markdown({ source, className }: { source: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  return (
    <div
      className={`markdown${className ? ` ${className}` : ''}`}
      // Sortie de markdown-it avec html: false : tout HTML saisi est échappé (voir les tests).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

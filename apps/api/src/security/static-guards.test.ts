import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Garde-fous statiques issus de la revue de sécurité 2026-12 : des motifs qui ont causé (ou
 * auraient pu causer) une faille ne doivent pas réapparaître dans le code.
 */
const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

function sources(dir: string, extensions: readonly string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return ['node_modules', 'generated', 'dist'].includes(name) ? [] : sources(path, extensions);
    return extensions.some((extension) => name.endsWith(extension)) && !/\.test\.tsx?$/.test(name)
      ? [path]
      : [];
  });
}

const files = [
  ...sources(join(ROOT, 'apps/api/src'), ['.ts']),
  ...sources(join(ROOT, 'apps/web/src'), ['.ts', '.tsx']),
  ...sources(join(ROOT, 'packages/shared/src'), ['.ts']),
].map((path) => ({
  path: relative(ROOT, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}));

const matching = (pattern: RegExp) =>
  files.filter((file) => pattern.test(file.text)).map((file) => file.path);

describe('garde-fous de sécurité', () => {
  it('un périmètre ne s’étale jamais dans un filtre (il pourrait écraser l’identifiant demandé)', () => {
    expect(matching(/\.\.\.\w*[sS]cope\(/)).toEqual([]);
  });

  it('aucune requête SQL brute non paramétrée', () => {
    expect(matching(/\$(queryRaw|executeRaw)Unsafe/)).toEqual([]);
  });

  it('le seul HTML injecté est le rendu Markdown assaini', () => {
    expect(matching(/dangerouslySetInnerHTML/)).toEqual(['apps/web/src/components/Markdown.tsx']);
  });

  it('aucune règle de lint désactivée dans le code', () => {
    expect(matching(/eslint-disable/)).toEqual([]);
  });

  it('aucun console.log dans l’API (journaux structurés et masqués uniquement)', () => {
    expect(
      matching(/console\.(log|info|debug)\(/).filter((path) => path.startsWith('apps/api')),
    ).toEqual([]);
  });
});

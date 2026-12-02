import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { renderMarkdown } from '../../components/markdown';
import { activeSession, mockApi } from '../../test/mockApi';
import { browser } from './documents';

const NOW = '2026-11-30T10:00:00.000Z';
const PAGE_ID = '00000000-0000-4000-8000-0000000000c1';
const DOC_ID = '00000000-0000-4000-8000-0000000000c2';
const COMMON = {
  'GET /notifications': { body: { items: [], unread: 0 } },
  'GET /me/recent': { body: { items: [] } },
  'GET /contacts': { body: { items: [] } },
  'GET /calendar': { body: { items: [] } },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function summary(overrides: Record<string, unknown> = {}) {
  return {
    id: PAGE_ID,
    space: 'HR',
    slug: 'embauche',
    title: 'Embauche fictive',
    kind: 'PROCEDURE',
    banner: null,
    order: 0,
    status: 'VALIDATED',
    version: 2,
    updatedAt: NOW,
    updatedBy: 'Prénom Fictif',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rendu Markdown assaini', () => {
  it('n’interprète jamais le HTML saisi ni les liens dangereux', () => {
    const html = renderMarkdown(
      [
        '<script>alert(1)</script>',
        '<img src=x onerror="alert(2)">',
        '[piège](javascript:alert(3))',
        '[données](data:text/html,<b>x</b>)',
        '[site](https://example.test/page)',
        '[interne](/contenus/HR/embauche)',
      ].join('\n\n'),
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).not.toMatch(/href="data:/i);
    expect(html).toContain(
      '<a href="https://example.test/page" target="_blank" rel="noopener noreferrer">site</a>',
    );
    expect(html).toContain('<a href="/contenus/HR/embauche">interne</a>');
  });
});

describe('contenus', () => {
  it('affiche le bandeau « en attente » et enregistre la consultation', async () => {
    const { calls } = mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ permissions: [] }),
      'GET /contents/HR/embauche': {
        body: {
          ...summary({ status: 'PENDING' }),
          body: '# Étape\n\nTexte fictif.',
          canEdit: false,
        },
      },
      'POST /me/recent': { status: 204 },
    });
    renderAt('/contenus/HR/embauche');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Embauche fictive' }),
    ).toBeVisible();
    expect(screen.getByText(/en attente de validation/i)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Étape' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Modifier' })).toBeNull();
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'POST' && call.path === '/me/recent')).toBe(true);
    });
  });

  it('mémorise les filtres côté serveur et trie par colonne', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ permissions: [] }),
      'GET /me/preferences/contents.filters': { body: { value: { space: 'HR', kind: '' } } },
      'PUT /me/preferences/contents.filters': { status: 204 },
      'GET /contents': {
        body: {
          items: [
            summary({ id: PAGE_ID, title: 'Bêta', slug: 'beta' }),
            summary({ id: '00000000-0000-4000-8000-0000000000c3', title: 'Alpha', slug: 'alpha' }),
          ],
        },
      },
    });
    renderAt('/contenus');
    // Filtre mémorisé relu et appliqué à la requête.
    await waitFor(() => {
      expect(calls.some((call) => call.path === '/contents' && call.search === '?space=HR')).toBe(
        true,
      );
    });
    const links = await screen.findAllByRole('link', { name: /Alpha|Bêta/ });
    expect(links.map((link) => link.textContent)).toEqual(['Alpha', 'Bêta']);
    const header = screen.getByRole('columnheader', { name: /Titre/ });
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    await user.click(screen.getByRole('button', { name: /Titre/ }));
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(
      screen.getAllByRole('link', { name: /Alpha|Bêta/ }).map((link) => link.textContent),
    ).toEqual(['Bêta', 'Alpha']);

    await user.selectOptions(screen.getByLabelText('Type'), 'SHEET');
    await waitFor(
      () => {
        const saved = calls.find(
          (call) => call.method === 'PUT' && call.path === '/me/preferences/contents.filters',
        );
        expect(saved?.body).toEqual({ value: { space: 'HR', kind: 'SHEET' } });
      },
      { timeout: 2000 },
    );
  });

  it('onglet « Procédures » d’un espace : l’espace de l’adresse prime sur le filtre retenu', async () => {
    const { calls } = mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ permissions: ['legal.declare'] }),
      'GET /me/preferences/contents.filters': { body: { value: { space: 'HR', kind: '' } } },
      'GET /contents': { body: { items: [summary({ space: 'LEGAL', title: 'Sinistres' })] } },
    });
    renderAt('/contenus?espace=LEGAL');
    expect(
      await screen.findByRole('heading', { level: 1, name: /Procédures et fiches – Juridique/ }),
    ).toBeVisible();
    await waitFor(() => {
      expect(
        calls.some((call) => call.path === '/contents' && call.search === '?space=LEGAL'),
      ).toBe(true);
    });
    const tabs = screen.getByRole('navigation', { name: 'Juridique' });
    expect(within(tabs).getByRole('link', { name: 'Procédures' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Le bouton d'arborescence est réservé à l'administrateur.
    expect(screen.queryByRole('button', { name: 'Créer l’arborescence' })).toBeNull();
  });

  it('administrateur : crée l’arborescence des contenus puis recharge la liste', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ permissions: ['admin', 'content.edit'] }),
      'GET /me/preferences/contents.filters': { body: { value: { space: '', kind: '' } } },
      'GET /contents': { body: { items: [] } },
      'POST /contents/structure': { body: { created: 21, existing: 0 } },
    });
    renderAt('/contenus');
    await user.click(await screen.findByRole('button', { name: 'Créer l’arborescence' }));
    expect(await screen.findByText(/21 page\(s\) créée\(s\)/)).toBeVisible();
    await waitFor(() => {
      expect(calls.filter((call) => call.path === '/contents').length).toBeGreaterThan(1);
    });
  });
});

describe('documents', () => {
  it('ouvre un document par lien temporaire signé', async () => {
    const user = userEvent.setup();
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    const { calls } = mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ kind: 'STORE_ACCOUNT', role: 'STORE' }),
      'GET /me/preferences/documents.type': { status: 404 },
      'GET /documents/duerp': { body: { document: null } },
      'GET /stores': { body: { items: [] } },
      'GET /documents': {
        body: {
          items: [
            {
              id: DOC_ID,
              type: 'WELCOME_BOOKLET',
              title: 'Livret fictif',
              banner: null,
              store: null,
              version: 1,
              documentDate: '2026-11-01',
              fileName: 'livret.pdf',
              size: 10,
              createdAt: NOW,
            },
          ],
        },
      },
      [`GET /documents/${DOC_ID}/link`]: {
        body: { url: `/documents/${DOC_ID}/download?exp=1&sig=abc`, expiresAt: NOW },
      },
    });
    renderAt('/documentation');
    expect(await screen.findByText('Aucun DUERP déposé pour ce magasin.')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: /Ouvrir Livret fictif/ }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(`/documents/${DOC_ID}/download?exp=1&sig=abc`);
    });
    expect(calls.some((call) => call.path === `/documents/${DOC_ID}/link`)).toBe(true);
    // Pas de dépôt pour un magasin.
    expect(screen.queryByText('Déposer un document')).toBeNull();
  });
});

describe('recherche globale', () => {
  it('raccourcis Ctrl+K et « / », puis résultats par module', async () => {
    const user = userEvent.setup();
    mockApi({
      ...COMMON,
      'GET /auth/session': activeSession({ permissions: [] }),
      'GET /search': {
        body: {
          q: 'fictif',
          items: [
            {
              group: 'interventions',
              id: 'a',
              title: 'DS-26-00001',
              subtitle: '900001 · Magasin fictif',
              link: '/interventions/a',
            },
          ],
        },
      },
    });
    renderAt('/');
    const input = await screen.findByRole('searchbox', { name: 'Rechercher dans le portail' });
    await user.keyboard('{Control>}k{/Control}');
    expect(input).toHaveFocus();
    input.blur();
    await user.keyboard('/');
    expect(input).toHaveFocus();
    await user.type(input, 'fictif{Enter}');
    expect(await screen.findByRole('heading', { name: 'Demandes d’intervention' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'DS-26-00001' })).toHaveAttribute(
      'href',
      '/interventions/a',
    );
  });
});

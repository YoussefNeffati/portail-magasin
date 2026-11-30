import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { activeSession, mockApi } from '../../test/mockApi';

const ID = '00000000-0000-4000-8000-0000000000f1';
const STORE = {
  id: '00000000-0000-4000-8000-0000000000b1',
  gescode: '900001',
  name: 'Magasin fictif',
  banner: 'FRANPRIX',
};
const NOTIFICATIONS = { body: { items: [], unread: 0 } };
const STORE_SESSION = activeSession({
  kind: 'STORE_ACCOUNT',
  role: 'STORE',
  permissions: ['finance.discrepancy.create', 'finance.safefund.view', 'finance.audit.view'],
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const item = (key: string, label: string, extra: Record<string, unknown> = {}) => ({
  key,
  label,
  type: 'COMPLIANCE',
  critical: false,
  options: [],
  expected: null,
  expectedCents: null,
  toleranceCents: 0,
  help: null,
  ...extra,
});

function audit(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    number: 'AUD-26-0001',
    store: STORE,
    auditDate: '2026-11-30',
    auditor: 'Auditeur fictif',
    status: 'DRAFT',
    modelName: 'Grille fictive',
    modelVersion: 1,
    scoreBp: null,
    level: null,
    criticalFailures: 0,
    validatedAt: null,
    sections: [
      {
        key: 'caisse',
        title: 'Caisse',
        items: [
          item('fond', 'Fond de caisse conforme', { critical: true }),
          item('registre', 'Registre tenu'),
        ],
      },
      { key: 'coffre', title: 'Coffre', items: [item('coffre', 'Coffre fermé')] },
    ],
    answers: {},
    thresholds: { satisfactoryMinBp: 5_000, toImproveMinBp: 3_000 },
    generalComment: null,
    compliant: 0,
    nonCompliant: 0,
    criticalItems: [],
    canEdit: true,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('écart de caisse depuis un compte magasin', () => {
  it('refuse un montant à trois décimales sans appeler le serveur, puis envoie un manque signé avec le déclarant', async () => {
    const { calls } = mockApi({
      'GET /auth/session': STORE_SESSION,
      'GET /notifications': NOTIFICATIONS,
      'POST /cash-discrepancies': {
        status: 201,
        body: {
          id: ID,
          number: 'EC-26-00001',
          recipients: ['flux@example.test'],
          copies: ['mr@example.test'],
        },
      },
    });
    renderAt('/finance/ecarts/nouveau');
    expect(
      await screen.findByRole('heading', { name: 'Déclarer un écart de caisse' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Magasin' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Montant (€)'), '12,505');
    await userEvent.click(screen.getByRole('radio', { name: 'Écart d’espèces à justifier' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Envoyer au service Flux financier' }),
    );
    expect(await screen.findByText(/Montant invalide/)).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    await userEvent.clear(screen.getByLabelText('Montant (€)'));
    await userEvent.type(screen.getByLabelText('Montant (€)'), '12,50');
    await userEvent.type(screen.getByLabelText('Prénom'), 'Prénom');
    await userEvent.type(screen.getByLabelText('Nom'), 'Fictif');
    await userEvent.type(screen.getByLabelText(/Fonction/), 'Adjoint');
    await userEvent.click(
      screen.getByRole('button', { name: 'Envoyer au service Flux financier' }),
    );
    expect(await screen.findByText(/Écart EC-26-00001/)).toBeInTheDocument();
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      amountCents: -1250,
      reason: 'CASH_TO_JUSTIFY',
      attachments: [],
      declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Adjoint' },
    });
    // Pas de suivi des écarts côté magasin.
    expect(screen.queryByRole('link', { name: 'Écarts de caisse' })).not.toBeInTheDocument();
  });
});

describe('fonds de coffre', () => {
  it('le magasin ne voit que le fonds de référence', async () => {
    mockApi({
      'GET /auth/session': STORE_SESSION,
      'GET /notifications': NOTIFICATIONS,
      'GET /safe-funds': {
        body: {
          items: [{ id: ID, store: STORE, year: 2026, referenceCents: 150_000, archivedAt: null }],
        },
      },
    });
    renderAt('/finance/fonds');
    expect(await screen.findByText('1 500,00 €')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Montant courant' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Définir un fonds de référence/)).not.toBeInTheDocument();
  });
});

describe('audit de magasin', () => {
  it('saisie section par section, sauvegarde automatique et résultat provisoire', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        role: 'MRDR',
        permissions: ['finance.audit.view', 'finance.audit.create', 'stats'],
      }),
      'GET /notifications': NOTIFICATIONS,
      [`GET /finance-audits/${ID}`]: { body: audit() },
      [`PUT /finance-audits/${ID}/draft`]: { body: { savedAt: '2026-11-30T10:00:00.000Z' } },
    });
    renderAt(`/finance/audits/${ID}`);
    expect(
      await screen.findByRole('heading', { name: /Section 1 sur 2 : Caisse/ }),
    ).toBeInTheDocument();
    const nonConforme = screen.getAllByRole('radio', { name: 'Non conforme' })[0];
    if (nonConforme) await userEvent.click(nonConforme);
    const conformes = screen.getAllByRole('radio', { name: 'Conforme' });
    if (conformes[1]) await userEvent.click(conformes[1]);
    await waitFor(
      () => {
        expect(calls.some((call) => call.method === 'PUT')).toBe(true);
      },
      { timeout: 3000 },
    );
    const put = calls.filter((call) => call.method === 'PUT').at(-1);
    expect(put?.body).toMatchObject({
      answers: { fond: { value: 'NON_COMPLIANT' }, registre: { value: 'COMPLIANT' } },
    });
    // 1 conforme sur 2 (50 %) : seuil atteint, mais l'item critique non conforme l'interdit.
    expect(screen.getByText(/Score 50 % · À améliorer/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Section suivante' }));
    expect(screen.getByRole('heading', { name: /Section 2 sur 2 : Coffre/ })).toHaveFocus();
  });

  it('magasin : résultat en lecture seule, sans plans d’action ni saisie', async () => {
    mockApi({
      'GET /auth/session': STORE_SESSION,
      'GET /notifications': NOTIFICATIONS,
      [`GET /finance-audits/${ID}`]: {
        body: audit({
          status: 'VALIDATED',
          canEdit: false,
          scoreBp: 6_667,
          level: 'TO_IMPROVE',
          compliant: 2,
          nonCompliant: 1,
          criticalItems: ['fond'],
          answers: {
            fond: { value: 'NON_COMPLIANT', amountCents: null, comment: null },
            registre: { value: 'COMPLIANT', amountCents: null, comment: null },
            coffre: { value: 'COMPLIANT', amountCents: null, comment: null },
          },
        }),
      },
    });
    renderAt(`/finance/audits/${ID}`);
    expect(await screen.findByText('66,67 %')).toBeInTheDocument();
    expect(screen.getByText('À améliorer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Valider l’audit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Plans d’action' })).not.toBeInTheDocument();
  });
});

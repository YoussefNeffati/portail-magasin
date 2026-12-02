import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { activeSession, mockApi } from '../../test/mockApi';

const ID = '00000000-0000-4000-8000-0000000000a1';
const STORE = {
  id: '00000000-0000-4000-8000-0000000000b1',
  gescode: '900001',
  name: 'Magasin fictif',
  banner: 'FRANPRIX',
};
const SETTINGS = {
  blockThreshold: 5,
  paymentStep2ThresholdCents: null,
  photoMaxBytes: 2_000_000,
  breakdownTypes: {
    TECHNICAL: ['Froid', 'Électricité'],
    IT: ['Caisse'],
    LEGAL_COOWNERSHIP: ['Parties communes'],
  },
};
const NOW = '2026-11-30T10:00:00.000Z';

function detail(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    number: '26FP090000100001',
    store: STORE,
    service: 'TECHNICAL',
    urgency: 'URGENT',
    status: 'NEW',
    createdAt: NOW,
    updatedAt: NOW,
    breakdownType: 'Froid',
    description: 'Vitrine en panne',
    provider: null,
    comment: null,
    statusReason: null,
    declarantName: 'Prénom Fictif',
    declarantRole: 'Adjoint',
    viaSharedAccount: true,
    deadline: null,
    activity: null,
    startDate: null,
    endDate: null,
    arrivalAt: null,
    departureAt: null,
    qualityRating: null,
    events: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        type: 'CREATED',
        createdAt: NOW,
        authorLabel: 'Magasin 900001',
        declarantName: 'Prénom Fictif',
        declarantRole: 'Adjoint',
        viaSharedAccount: true,
        text: null,
        data: null,
        visibleToStore: true,
      },
    ],
    attachments: [],
    ...overrides,
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('création depuis un compte magasin', () => {
  it('exige le déclarant, envoie la demande puis ouvre la fiche', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        kind: 'STORE_ACCOUNT',
        role: 'STORE',
        permissions: ['di.create', 'di.own', 'di.comment'],
      }),
      'GET /settings/interventions': { body: SETTINGS },
      'GET /notifications': { body: { items: [], unread: 0 } },
      'POST /interventions': {
        status: 201,
        body: (({ events: _events, attachments: _attachments, ...summary }) => summary)(detail()),
      },
      [`GET /interventions/${ID}`]: { body: detail() },
    });
    renderAt('/interventions/nouvelle');
    expect(
      await screen.findByRole('group', { name: 'Qui fait cette déclaration ?' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Magasin' })).not.toBeInTheDocument();
    const photo = screen.getByLabelText(/Photos/);
    expect(photo).toHaveAttribute('capture', 'environment');
    expect(photo).toHaveAttribute('accept', 'image/*');

    await screen.findByRole('option', { name: 'Froid' });
    await userEvent.selectOptions(screen.getByLabelText('Type de panne'), 'Froid');
    await userEvent.type(screen.getByLabelText('Description de la panne'), 'Vitrine en panne');
    await userEvent.type(screen.getByLabelText('Prénom'), 'Prénom');
    await userEvent.type(screen.getByLabelText('Nom'), 'Fictif');
    await userEvent.type(screen.getByLabelText(/Fonction/), 'Adjoint');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande' }));

    expect(await screen.findByText(/Demande 26FP090000100001 enregistrée/)).toBeInTheDocument();
    const post = calls.find((call) => call.method === 'POST' && call.path === '/interventions');
    expect(post?.body).toMatchObject({
      service: 'TECHNICAL',
      breakdownType: 'Froid',
      declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Adjoint' },
    });
    expect(post?.headers['x-csrf-token']).toBe('jeton-csrf-de-test');
    // Vue magasin : ni action du siège, ni montant.
    expect(screen.queryByText('Qualifier la demande')).not.toBeInTheDocument();
    expect(screen.queryByText('Montant HT')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Envoyer un message' })).toBeInTheDocument();
  });

  it('panne bloquante : marche à suivre, urgence fixée, alerte envoyée', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        kind: 'STORE_ACCOUNT',
        role: 'STORE',
        permissions: ['di.create', 'di.own', 'di.comment'],
      }),
      'GET /settings/interventions': { body: SETTINGS },
      'GET /notifications': { body: { items: [], unread: 0 } },
      'GET /stores?status=active&limit=1': { body: { items: [] } },
      'POST /interventions': {
        status: 201,
        body: (({ events: _events, attachments: _attachments, ...summary }) => summary)(
          detail({ urgency: 'BLOCKING' }),
        ),
      },
      [`GET /interventions/${ID}`]: { body: detail({ urgency: 'BLOCKING' }) },
    });
    renderAt('/interventions/panne-bloquante?service=TECHNICAL');
    expect(await screen.findByRole('heading', { level: 1, name: 'Panne bloquante' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Que faire ?' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '112' })).toHaveAttribute('href', 'tel:112');
    // Urgence fixée : pas de choix proposé.
    expect(screen.queryByRole('group', { name: 'Urgence' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Photos/)).toHaveAccessibleName(/3 au maximum/);

    await screen.findByRole('option', { name: 'Froid' });
    await userEvent.selectOptions(screen.getByLabelText('Type de panne'), 'Froid');
    await userEvent.type(
      screen.getByLabelText('Description de la panne'),
      'Chambre froide en panne',
    );
    await userEvent.type(screen.getByLabelText('Prénom'), 'Prénom');
    await userEvent.type(screen.getByLabelText('Nom'), 'Fictif');
    await userEvent.type(screen.getByLabelText(/Fonction/), 'Adjoint');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer l’alerte immédiatement' }));

    await screen.findByText(/Demande 26FP090000100001 enregistrée/);
    const post = calls.find((call) => call.method === 'POST' && call.path === '/interventions');
    expect(post?.body).toMatchObject({ service: 'TECHNICAL', urgency: 'BLOCKING' });
  });
});

describe('liste', () => {
  it('affiche les stades cliquables et filtre par stade côté serveur', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({ permissions: ['track'] }),
      'GET /notifications': { body: { items: [], unread: 0 } },
      'GET /people': { body: { items: [] } },
      'GET /interventions': {
        body: {
          view: 'track',
          items: [
            {
              id: ID,
              number: '26FP090000100001',
              store: STORE,
              service: 'TECHNICAL',
              urgency: 'BLOCKING',
              status: 'NEW',
              createdAt: NOW,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 30,
          statusCounts: { NEW: 1, ACCEPTED: 3 },
        },
      },
    });
    renderAt('/interventions');
    expect(await screen.findByText(/suivi du stade uniquement/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nouvelle demande' })).not.toBeInTheDocument();
    const chips = screen.getByRole('group', { name: 'Filtrer par stade' });
    expect(within(chips).getByRole('button', { name: 'Tous (4)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(chips).getByRole('button', { name: 'Acceptée (3)' }));
    expect(within(chips).getByRole('button', { name: 'Acceptée (3)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const last = calls.filter((call) => call.path === '/interventions').at(-1);
    expect(new URLSearchParams(last?.search).get('statuses')).toBe('ACCEPTED');
    expect(screen.getByText('Bloquant', { selector: '.badge' })).toBeInTheDocument();
  });
});

describe('fiche côté siège', () => {
  it('propose la qualification, marque les événements internes et envoie la décision', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        permissions: ['di.view', 'di.qualify', 'di.comment', 'di.edit'],
      }),
      'GET /notifications': { body: { items: [], unread: 2 } },
      'GET /settings/interventions': { body: SETTINGS },
      [`GET /interventions/${ID}`]: {
        body: detail({
          amountExcludingTaxCents: null,
          hqComment: null,
          quotes: [],
          invoices: [],
          workOrders: [],
          reminders: [],
          events: [
            {
              id: '00000000-0000-4000-8000-0000000000c2',
              type: 'COMMENT',
              createdAt: NOW,
              authorLabel: 'Technicien fictif',
              declarantName: null,
              declarantRole: null,
              viaSharedAccount: false,
              text: 'Note interne',
              data: null,
              visibleToStore: false,
            },
          ],
        }),
      },
      [`POST /interventions/${ID}/qualification`]: { status: 204 },
    });
    renderAt(`/interventions/${ID}`);
    expect(await screen.findByText('Qualifier la demande')).toBeInTheDocument();
    expect(screen.getByText('Interne')).toBeInTheDocument();
    expect(screen.getByLabelText('2 non lue(s)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Refuser' }));
    await userEvent.type(screen.getByLabelText('Motif du refus'), 'Hors contrat');
    await userEvent.click(screen.getByRole('button', { name: 'Valider' }));
    const post = calls.find((call) => call.path === `/interventions/${ID}/qualification`);
    expect(post?.body).toEqual({ decision: 'REFUSE', message: 'Hors contrat' });
  });

  it('n’affiche la validation de paiement qu’avec la permission de l’étape', async () => {
    mockApi({
      'GET /auth/session': activeSession({ role: 'HQ_FINANCE', permissions: ['di.view', 'pay.1'] }),
      'GET /notifications': { body: { items: [], unread: 0 } },
      [`GET /interventions/${ID}`]: {
        body: detail({
          status: 'DONE_AWAITING_INVOICE',
          amountExcludingTaxCents: 120000,
          invoices: [
            {
              id: '00000000-0000-4000-8000-0000000000d1',
              reference: 'FAC-1',
              amountCents: 120000,
              invoiceDate: '2026-11-29',
              attachmentId: null,
              validations: [],
              requiredSteps: [1, 2],
            },
          ],
        }),
      },
    });
    renderAt(`/interventions/${ID}`);
    expect(
      await screen.findByRole('button', { name: 'Valider le paiement (étape 1)' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Valider le paiement (étape 2)' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Changer le stade')).not.toBeInTheDocument();
    expect(screen.getByText('1 200,00 €')).toBeInTheDocument();
  });
});

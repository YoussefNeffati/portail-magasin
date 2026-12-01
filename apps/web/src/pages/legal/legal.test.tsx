import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { activeSession, mockApi } from '../../test/mockApi';

const ID = '00000000-0000-4000-8000-0000000000d1';
const STORE = {
  id: '00000000-0000-4000-8000-0000000000b1',
  gescode: '900001',
  name: 'Magasin fictif',
  banner: 'FRANPRIX',
};
const NOW = '2026-11-30T10:00:00.000Z';
const NOTIFICATIONS = { body: { items: [], unread: 0 } };

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function detail(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    number: 'SIN-26-0001',
    kind: 'CLAIM',
    store: STORE,
    status: 'SENT_TO_INSURER',
    statusLabel: 'Envoyé à l’assureur',
    eventDate: '2026-11-28',
    subtype: 'Dégât des eaux',
    createdAt: NOW,
    updatedAt: NOW,
    declarantName: 'Prénom Fictif',
    declarantRole: 'Directeur',
    viaSharedAccount: true,
    fields: [{ key: 'type', label: 'Type de sinistre', value: 'Dégât des eaux' }],
    insurerReference: null,
    compensationCents: null,
    bailiffReport: false,
    closureReason: null,
    attachments: [],
    allowedStatuses: ['COMPENSATED', 'DEDUCTIBLE_NO_ACTION'],
    canEdit: true,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('déclaration depuis un compte magasin', () => {
  it('sinistre corporel : formulaire dédié, aucune identité de victime demandée', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        kind: 'STORE_ACCOUNT',
        role: 'STORE',
        permissions: ['legal.declare'],
      }),
      'GET /notifications': NOTIFICATIONS,
      'POST /legal/cases': { status: 201, body: { id: ID, number: 'SIN-26-0001' } },
      [`GET /legal/my-cases/${ID}`]: {
        body: {
          ...detail({ status: 'DECLARED', statusLabel: 'Déclaré' }),
          events: [],
          canUpload: true,
        },
      },
    });
    renderAt('/juridique/declarer');
    await userEvent.click(await screen.findByRole('radio', { name: 'Sinistre' }));
    await userEvent.selectOptions(screen.getByLabelText('Type de sinistre'), 'BODILY_INJURY');
    expect(screen.getByRole('group', { name: 'Sinistre corporel' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Nom de la victime/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Circonstances'), 'Chute fictive en rayon.');
    await userEvent.selectOptions(screen.getByLabelText('Victime'), 'CUSTOMER');
    await userEvent.type(screen.getByLabelText('Nature des blessures'), 'Entorse fictive.');
    await userEvent.click(screen.getByRole('radio', { name: 'Non' }));
    await userEvent.type(screen.getByLabelText('Prénom', { exact: true }), 'Prénom');
    await userEvent.type(screen.getByLabelText('Nom', { exact: true }), 'Fictif');
    await userEvent.type(screen.getByLabelText(/^Fonction$/), 'Directeur');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la déclaration' }));
    expect(
      await screen.findByText('Déclaration SIN-26-0001 transmise au service juridique.'),
    ).toBeInTheDocument();
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      kind: 'CLAIM',
      claimType: 'BODILY_INJURY',
      victimCategory: 'CUSTOMER',
      emergencyServicesCalled: false,
      declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' },
    });
  });
});

describe('fiche côté siège', () => {
  it('juridique : statuts permis par la matrice, motif pour « sous franchise », franchise affichée', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        role: 'HQ_LEGAL',
        permissions: ['legal.view', 'legal.edit', 'legal.analytics'],
      }),
      'GET /notifications': NOTIFICATIONS,
      [`GET /legal/cases/${ID}`]: { body: detail({ deductibleCents: 30_000 }) },
      [`GET /legal/cases/${ID}/events`]: { body: { scope: 'store', items: [] } },
      [`GET /legal/cases/${ID}/internal-events`]: { body: { scope: 'internal', items: [] } },
      [`POST /legal/cases/${ID}/status`]: { status: 204 },
    });
    renderAt(`/juridique/dossiers/${ID}`);
    expect(await screen.findByText('300,00 €')).toBeInTheDocument();
    const select = screen.getByLabelText('Nouveau statut');
    expect([...(select as HTMLSelectElement).options].map((option) => option.value)).toEqual([
      'COMPENSATED',
      'DEDUCTIBLE_NO_ACTION',
    ]);
    await userEvent.selectOptions(select, 'DEDUCTIBLE_NO_ACTION');
    await userEvent.type(
      screen.getByLabelText('Motif (obligatoire, interne)'),
      'Sous la franchise (fictif).',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le statut' }));
    const post = calls.find(
      (call) => call.method === 'POST' && call.path === `/legal/cases/${ID}/status`,
    );
    expect(post?.body).toMatchObject({
      status: 'DEDUCTIBLE_NO_ACTION',
      reason: 'Sous la franchise (fictif).',
    });
  });

  it('MR en lecture : ni traitement, ni franchise', async () => {
    mockApi({
      'GET /auth/session': activeSession({
        role: 'MRDR',
        permissions: ['legal.view', 'legal.declare'],
      }),
      'GET /notifications': NOTIFICATIONS,
      [`GET /legal/cases/${ID}`]: { body: detail({ canEdit: false, allowedStatuses: [] }) },
      [`GET /legal/cases/${ID}/events`]: { body: { scope: 'store', items: [] } },
    });
    renderAt(`/juridique/dossiers/${ID}`);
    expect(await screen.findByRole('heading', { name: 'Dossier SIN-26-0001' })).toBeInTheDocument();
    expect(screen.queryByText('Franchise')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Changer le statut' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Chronologie interne' })).not.toBeInTheDocument();
  });
});

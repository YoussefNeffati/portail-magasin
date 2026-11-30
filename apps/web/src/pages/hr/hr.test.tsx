import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { activeSession, mockApi } from '../../test/mockApi';

const ID = '00000000-0000-4000-8000-0000000000e1';
const STORE = {
  id: '00000000-0000-4000-8000-0000000000b1',
  gescode: '900001',
  name: 'Magasin fictif',
  banner: 'FRANPRIX',
};
const NOW = '2026-11-30T10:00:00.000Z';
const NOTIFICATIONS = { body: { items: [], unread: 0 } };
const MISCONDUCTS = {
  body: {
    items: [
      {
        code: 'ABSENCE',
        label: 'Absence',
        documents: ['Planning de la semaine (fictif)'],
        withAmount: false,
        isActive: true,
      },
      { code: 'THEFT', label: 'Vol', documents: [], withAmount: true, isActive: true },
    ],
  },
};
const STORE_SESSION = activeSession({
  kind: 'STORE_ACCOUNT',
  role: 'STORE',
  permissions: ['hr.sanction.create', 'hr.inspection.declare'],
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

const event = (overrides: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-0000000000c1',
  type: 'CREATED',
  createdAt: NOW,
  authorLabel: 'Magasin 900001',
  declarantName: null,
  declarantRole: null,
  text: null,
  status: 'NEW',
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dépôt depuis un compte magasin', () => {
  it('formulaire guidé par manquement, déclarant exigé, puis statut seulement', async () => {
    const { calls } = mockApi({
      'GET /auth/session': STORE_SESSION,
      'GET /notifications': NOTIFICATIONS,
      'GET /hr/misconducts': MISCONDUCTS,
      'POST /hr/sanctions': { status: 201, body: { id: ID, number: 'DS-26-00001' } },
      [`GET /hr/sanction-statuses/${ID}`]: {
        body: {
          id: ID,
          number: 'DS-26-00001',
          store: STORE,
          status: 'NEW',
          createdAt: NOW,
          updatedAt: NOW,
          awaitingReply: false,
          events: [event({})],
          canReply: false,
          canUpload: true,
        },
      },
    });
    renderAt('/rh/sanctions/nouvelle');
    expect(await screen.findByRole('heading', { name: 'Demande de sanction' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Magasin' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Absence' }));
    expect(screen.getByText('Planning de la semaine (fictif)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Montant concerné (€)')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Prénom du salarié'), 'Salarié');
    await userEvent.type(screen.getByLabelText('Nom du salarié'), 'Fictif');
    await userEvent.type(screen.getByLabelText('Fonction du salarié'), 'Employé');
    await userEvent.type(
      screen.getByLabelText('Description des faits'),
      'Faits fictifs pour le test.',
    );
    await userEvent.type(screen.getByLabelText('Prénom', { exact: true }), 'Prénom');
    await userEvent.type(screen.getByLabelText('Nom', { exact: true }), 'Directeur');
    await userEvent.type(screen.getByLabelText(/^Fonction$/), 'Directeur');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer la demande à la RH' }));
    expect(await screen.findByText('Demande DS-26-00001 envoyée à la RH.')).toBeInTheDocument();
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      employee: { firstName: 'Salarié', lastName: 'Fictif', jobTitle: 'Employé' },
      misconductCodes: ['ABSENCE'],
      declarant: { firstName: 'Prénom', lastName: 'Directeur', jobTitle: 'Directeur' },
    });
    // Vue magasin : le statut, jamais le détail du dossier (pas d'appel au détail).
    expect(
      await screen.findByText(/Le détail du dossier est traité par la RH/),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.path === `/hr/sanctions/${ID}`)).toBe(false);
  });

  it('un compte magasin qui force l’adresse du suivi voit un refus', async () => {
    mockApi({ 'GET /auth/session': STORE_SESSION, 'GET /notifications': NOTIFICATIONS });
    renderAt('/rh/sanctions');
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
  });
});

describe('traitement RH', () => {
  it('affiche les deux chronologies séparément et envoie une demande de compléments', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession({
        role: 'HQ_HR',
        permissions: ['hr.sanction.view', 'hr.sanction.process', 'hr.sanction.stats'],
      }),
      'GET /notifications': NOTIFICATIONS,
      'GET /hr/misconducts': MISCONDUCTS,
      [`GET /hr/sanctions/${ID}`]: {
        body: {
          id: ID,
          number: 'DS-26-00001',
          store: STORE,
          status: 'HR_ANALYSIS',
          createdAt: NOW,
          updatedAt: NOW,
          awaitingReply: false,
          employeeName: 'Salarié Fictif',
          misconductCodes: ['ABSENCE'],
          factsDate: '2026-11-28',
          seriousMisconduct: true,
          decision: null,
          anonymized: false,
          employee: {
            firstName: 'Salarié',
            lastName: 'Fictif',
            jobTitle: 'Employé',
            employeeNumber: null,
          },
          findingDate: '2026-11-29',
          amountCents: null,
          description: 'Faits fictifs.',
          declarantName: 'Prénom Directeur',
          declarantRole: 'Directeur',
          viaSharedAccount: true,
          sourceDiscrepancyId: null,
          convocationDate: null,
          interviewDate: null,
          interviewCompanion: null,
          interviewSummary: null,
          proposedSanction: null,
          decisionDetail: null,
          notifiedAt: null,
          closureReason: null,
          attachments: [],
          allowedActions: [
            'REQUEST_INFO',
            'SEND_CONVOCATION',
            'NOTIFY_DECISION',
            'CLOSE_NO_ACTION',
          ],
          canReply: false,
          canUpload: true,
        },
      },
      [`GET /hr/sanctions/${ID}/events`]: { body: { scope: 'store', items: [event({})] } },
      [`GET /hr/sanctions/${ID}/internal-events`]: {
        body: {
          scope: 'internal',
          items: [
            event({
              id: '00000000-0000-4000-8000-0000000000c2',
              type: 'HR_NOTE',
              text: 'Note interne fictive',
              status: null,
            }),
          ],
        },
      },
      [`POST /hr/sanctions/${ID}/transition`]: { status: 204 },
    });
    renderAt(`/rh/sanctions/${ID}`);
    expect(
      await screen.findByRole('heading', { name: 'Suivi visible du magasin' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Chronologie interne RH' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Note interne fictive')).toBeInTheDocument();
    expect(screen.getByText('Faute grave')).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('Compléments demandés (visibles du déposant)'),
      'Joindre le planning.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer l’étape' }));
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toEqual({ action: 'REQUEST_INFO', message: 'Joindre le planning.' });
  });
});

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './AppRoutes';
import { AuthProvider } from './auth/AuthContext';
import { ANONYMOUS, activeSession, mockApi } from './test/mockApi';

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

describe('coquille et navigation', () => {
  it('renvoie vers la connexion sans session', async () => {
    mockApi({ 'GET /auth/session': ANONYMOUS });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toHaveAttribute(
      'href',
      '#contenu',
    );
  });

  it('affiche l’accueil et masque l’administration sans le droit correspondant', async () => {
    mockApi({ 'GET /auth/session': activeSession() });
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: /que souhaitez-vous faire/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Profil « Siège – Technique »/)).toBeInTheDocument();
    const rail = screen.getByRole('navigation', { name: 'Navigation principale' });
    // Espaces de la barre latérale selon les droits : RH et Flux financier absents sans droit.
    expect(within(rail).getByRole('link', { name: 'Accueil' })).toBeInTheDocument();
    expect(within(rail).queryByRole('link', { name: 'Flux financier' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/profil');
    const tabs = await screen.findByRole('navigation', { name: 'Mon accès' });
    expect(within(tabs).queryByRole('link', { name: 'Comptes' })).not.toBeInTheDocument();
  });

  it('affiche l’administration avec le droit, mais refuse la page sinon', async () => {
    mockApi({ 'GET /auth/session': activeSession({ permissions: ['users.manage'] }) });
    renderAt('/profil');
    const tabs = await screen.findByRole('navigation', { name: 'Mon accès' });
    expect(within(tabs).getByRole('link', { name: 'Comptes' })).toBeInTheDocument();
    expect(within(tabs).queryByRole('link', { name: 'Journal' })).not.toBeInTheDocument();
  });

  it('sépare Technique et Informatique : le service suit l’espace choisi', async () => {
    mockApi({ 'GET /auth/session': activeSession({ permissions: ['di.view', 'di.create'] }) });
    renderAt('/');
    await screen.findByRole('heading', { name: /que souhaitez-vous faire/ });
    const rail = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(rail).getByRole('link', { name: 'Technique' })).toHaveAttribute(
      'href',
      '/interventions/nouvelle?service=TECHNICAL',
    );
    expect(within(rail).getByRole('link', { name: 'Informatique' })).toHaveAttribute(
      'href',
      '/interventions/nouvelle?service=IT',
    );
  });

  it('montre « Accès refusé » en forçant l’URL d’une page sans droit', async () => {
    mockApi({ 'GET /auth/session': activeSession() });
    renderAt('/admin/journal');
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
  });

  it('renvoie vers la saisie du code si la double authentification est attendue', async () => {
    mockApi({ 'GET /auth/session': activeSession({ stage: 'MFA_REQUIRED' }) });
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: 'Code de vérification' }),
    ).toBeInTheDocument();
  });

  it('affiche une page introuvable pour une adresse inconnue', async () => {
    mockApi({ 'GET /auth/session': ANONYMOUS });
    renderAt('/nexiste-pas');
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument();
  });
});

describe('connexion', () => {
  it('connecte, puis ouvre l’accueil', async () => {
    let authenticated = false;
    mockApi({
      'GET /auth/session': () => (authenticated ? activeSession() : ANONYMOUS),
      'POST /auth/login': () => {
        authenticated = true;
        return { body: { stage: 'ACTIVE' } };
      },
    });
    renderAt('/connexion');
    await userEvent.type(await screen.findByLabelText('Identifiant'), 'personne@example.test');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'phrase de passe fictive');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(
      await screen.findByRole('heading', { name: /que souhaitez-vous faire/ }),
    ).toBeInTheDocument();
  });

  it('compte magasin : Gescode et mot de passe, comme tout le monde', async () => {
    const { calls } = mockApi({
      'GET /auth/session': ANONYMOUS,
      'POST /auth/login': { body: { stage: 'ACTIVE' } },
    });
    renderAt('/connexion');
    await userEvent.type(await screen.findByLabelText('Identifiant'), '900001');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'phrase du magasin fictif');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    await waitFor(() => {
      expect(calls.find((call) => call.path === '/auth/login')?.body).toEqual({
        identifier: '900001',
        secret: 'phrase du magasin fictif',
      });
    });
  });

  it('mot de passe oublié : e-mail ou Gescode, pour tous les comptes', async () => {
    const { calls } = mockApi({
      'GET /auth/session': ANONYMOUS,
      'POST /auth/password-reset/request': {
        status: 202,
        body: {
          message: 'Si un compte correspond à cet identifiant, un lien vient d’être envoyé.',
        },
      },
    });
    renderAt('/mot-de-passe-oublie');
    await userEvent.type(await screen.findByLabelText('Adresse e-mail ou Gescode'), '900001');
    await userEvent.click(screen.getByRole('button', { name: 'Recevoir un lien' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Si un compte correspond');
    expect(calls.find((call) => call.path === '/auth/password-reset/request')?.body).toEqual({
      identifier: '900001',
    });
  });

  it('affiche le message d’erreur du serveur', async () => {
    mockApi({
      'GET /auth/session': ANONYMOUS,
      'POST /auth/login': {
        status: 401,
        body: {
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Identifiant ou mot de passe incorrect.',
            correlationId: 't',
          },
        },
      },
    });
    renderAt('/connexion');
    await userEvent.type(await screen.findByLabelText('Identifiant'), 'personne@example.test');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'faux');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Identifiant ou mot de passe incorrect.',
    );
  });

  it('envoie le jeton CSRF avec une requête qui modifie des données', async () => {
    const { calls } = mockApi({
      'GET /auth/session': activeSession(),
      'POST /auth/logout': { status: 204 },
    });
    renderAt('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Se déconnecter' }));
    const logout = calls.find((call) => call.path === '/auth/logout');
    expect(logout?.headers['x-csrf-token']).toBe('jeton-csrf-de-test');
  });
});

describe('bandeau d’environnement', () => {
  it.each(['dev', 'recette'])(
    'affiche « DÉMO » en %s, dès la page de connexion',
    async (environment) => {
      mockApi({ 'GET /auth/session': { body: { authenticated: false, environment } } });
      renderAt('/connexion');
      expect(await screen.findByRole('note')).toHaveTextContent(
        /DÉMO.*données fictives uniquement/,
      );
    },
  );

  it('affiche la version livrée en pied de page, une fois connecté', async () => {
    const session = activeSession();
    mockApi({ 'GET /auth/session': { body: { ...session.body, version: 'abc12345' } } });
    renderAt('/');
    expect(await screen.findByText('Version abc12345')).toBeVisible();
  });

  it('n’affiche aucun bandeau en production', async () => {
    mockApi({ 'GET /auth/session': { body: { authenticated: false, environment: 'prod' } } });
    renderAt('/connexion');
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeVisible();
    expect(screen.queryByRole('note')).toBeNull();
  });
});

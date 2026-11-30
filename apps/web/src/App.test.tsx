import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './AppRoutes';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('coquille de l’application', () => {
  it('affiche l’accueil en français avec la navigation', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Accueil' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toHaveAttribute(
      'href',
      '#contenu',
    );
  });

  it('affiche une page introuvable pour une adresse inconnue', () => {
    renderAt('/nexiste-pas');
    expect(screen.getByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument();
  });

  it('navigue vers la connexion', async () => {
    renderAt('/');
    await userEvent.click(screen.getByRole('link', { name: 'Connexion' }));
    expect(screen.getByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
  });
});

describe('page de connexion factice', () => {
  it('ne transmet aucun identifiant et affiche un message', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderAt('/connexion');
    await userEvent.type(screen.getByLabelText('Identifiant'), 'directeur@example.test');
    await userEvent.type(screen.getByLabelText('Mot de passe ou code d’accès'), 'fictif');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(screen.getByRole('status')).toHaveTextContent('pas encore disponible');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

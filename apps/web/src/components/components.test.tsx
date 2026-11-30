import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SetPasswordPage } from '../pages/auth/SetPasswordPage';
import { mockApi } from '../test/mockApi';
import { DeclarantFields } from './DeclarantFields';
import { EMPTY_DECLARANT } from './declarant';
import { Field } from './Field';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Field', () => {
  it('relie l’erreur au champ pour les lecteurs d’écran', () => {
    render(<Field label="Adresse" error="Adresse invalide." />);
    const input = screen.getByLabelText('Adresse');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Adresse invalide.');
  });

  it('permet d’afficher un mot de passe', async () => {
    render(<Field label="Mot de passe" type="password" />);
    await userEvent.click(screen.getByRole('button', { name: 'Afficher' }));
    expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('type', 'text');
  });
});

describe('DeclarantFields', () => {
  function Harness() {
    const [value, setValue] = useState(EMPTY_DECLARANT);
    return (
      <>
        <DeclarantFields
          value={value}
          onChange={setValue}
          errors={{ jobTitle: 'Champ obligatoire.' }}
        />
        <output>{JSON.stringify(value)}</output>
      </>
    );
  }

  it('demande prénom, nom et fonction, champs obligatoires', async () => {
    render(<Harness />);
    expect(screen.getByRole('group', { name: 'Qui fait cette déclaration ?' })).toBeInTheDocument();
    for (const label of ['Prénom', 'Nom', 'Fonction'])
      expect(screen.getByLabelText(label)).toBeRequired();
    await userEvent.type(screen.getByLabelText('Fonction'), 'Adjoint');
    expect(screen.getByRole('status')).toHaveTextContent('"jobTitle":"Adjoint"');
    expect(screen.getByText('Champ obligatoire.')).toBeInTheDocument();
  });
});

describe('SetPasswordPage', () => {
  it('lit le jeton dans le fragment de l’URL puis l’efface', async () => {
    window.history.replaceState(null, '', '/activation#jeton=jeton-fictif-de-test-123456');
    const { calls } = mockApi({ 'POST /auth/activate': { status: 204 } });
    render(
      <MemoryRouter>
        <SetPasswordPage mode="activation" />
      </MemoryRouter>,
    );
    expect(window.location.hash).toBe('');
    await userEvent.type(
      screen.getByLabelText('Nouveau mot de passe'),
      'une phrase de passe neuve',
    );
    await userEvent.type(
      screen.getByLabelText('Confirmer le mot de passe'),
      'une phrase de passe neuve',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Votre compte est activé.')).toBeInTheDocument();
    expect(calls[0]?.body).toEqual({
      token: 'jeton-fictif-de-test-123456',
      password: 'une phrase de passe neuve',
    });
  });

  it('signale des mots de passe différents sans appeler le serveur', async () => {
    window.history.replaceState(null, '', '/activation#jeton=jeton-fictif-de-test-123456');
    const { calls } = mockApi({});
    render(
      <MemoryRouter>
        <SetPasswordPage mode="activation" />
      </MemoryRouter>,
    );
    await userEvent.type(
      screen.getByLabelText('Nouveau mot de passe'),
      'une phrase de passe neuve',
    );
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'une autre phrase');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('ne correspondent pas');
    expect(calls).toHaveLength(0);
  });
});

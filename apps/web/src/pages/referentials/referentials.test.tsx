import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../AppRoutes';
import { AuthProvider } from '../../auth/AuthContext';
import { StoreSelector } from '../../components/StoreSelector';
import { activeSession, mockApi } from '../../test/mockApi';

const ENTITY = '00000000-0000-4000-8000-0000000000e1';
const store = (index: number) => ({
  id: `00000000-0000-4000-8000-00000000000${String(index)}`,
  gescode: `90000${String(index)}`,
  name: `Magasin fictif ${String(index)}`,
  tradeName: null,
  banner: 'FRANPRIX',
  legalEntityId: ENTITY,
  addressLine: null,
  postalCode: null,
  city: 'Ville fictive',
  phone: null,
  email: null,
  openingHours: null,
  regionalManager: null,
  regionalDirector: null,
  hrOfficer: null,
  mutualInsuranceScheme: null,
  collectiveAgreement: null,
  isActive: true,
  deactivatedAt: null,
  deactivationReason: null,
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('StoreSelector', () => {
  it('cherche côté serveur et se choisit au clavier', async () => {
    const { calls } = mockApi({ 'GET /stores': { body: { items: [store(1), store(2)] } } });
    const onSelect = vi.fn();
    render(<StoreSelector label="Magasin" onSelect={onSelect} />);
    const input = screen.getByRole('combobox', { name: 'Magasin' });
    await userEvent.type(input, '9000');
    expect(
      await screen.findByRole('option', { name: /900001 – Magasin fictif 1/ }),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.path === '/stores')).toBe(true);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ gescode: '900002' }));
  });
});

describe('magasins', () => {
  it('masque la création sans le droit administrateur', async () => {
    mockApi({
      'GET /auth/session': activeSession({ permissions: ['inv.view'] }),
      'GET /stores': { body: { items: [store(1)] } },
      'GET /people': { body: { items: [] } },
    });
    renderAt('/referentiels/magasins');
    expect(await screen.findByText('900001 – Magasin fictif 1')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nouveau magasin' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Inventaire' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Prestataires' })).not.toBeInTheDocument();
  });
});

describe('import', () => {
  it('affiche les erreurs ligne par ligne et bloque la confirmation', async () => {
    mockApi({
      'GET /auth/session': activeSession({ permissions: ['admin'] }),
      'POST /imports/stores/preview': {
        status: 201,
        body: {
          id: '00000000-0000-4000-8000-0000000000aa',
          kind: 'stores',
          fileName: 'magasins.xlsx',
          status: 'PREVIEWED',
          fileErrors: [],
          total: 2,
          errorCount: 1,
          rows: [
            { line: 2, action: 'create', label: '900001 – Magasin fictif', errors: [] },
            {
              line: 3,
              action: 'create',
              label: '900002',
              errors: [{ column: 'Nom', message: 'Valeur obligatoire.' }],
            },
          ],
        },
      },
    });
    renderAt('/referentiels/import');
    const file = new File(['PK'], 'magasins.xlsx');
    await userEvent.upload(await screen.findByLabelText(/Fichier Excel/), file);
    await userEvent.click(screen.getByRole('button', { name: 'Analyser le fichier' }));
    expect(await screen.findByText(/2 ligne\(s\) lue\(s\)/)).toBeInTheDocument();
    expect(screen.getByText('Valeur obligatoire.')).toBeInTheDocument();
    expect(screen.getByText(/Rien n’a été importé/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer l’import' })).toBeDisabled();
  });
});

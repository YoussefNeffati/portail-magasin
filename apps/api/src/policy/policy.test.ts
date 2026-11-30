import type { Permission } from '@portail/shared';
import { describe, expect, it } from 'vitest';
import { defaultPermissionGrants, LOCKED_GRANTS } from './defaults.js';
import { can, storeScope, type Principal } from './policy.js';

const principal = (overrides: Partial<Principal>): Principal => ({
  userId: 'u',
  kind: 'PERSON',
  role: 'HQ_TECH',
  login: 'x@example.test',
  permissions: new Set<Permission>(['di.view']),
  legalEntityIds: ['A'],
  storeIds: 'ALL',
  spaces: ['TECHNICAL'],
  ...overrides,
});

describe('can', () => {
  it('refuse sans la permission', () => {
    expect(can(principal({ permissions: new Set() }), 'di.view')).toBe(false);
  });

  it('refuse une ressource d’une autre entité', () => {
    expect(can(principal({}), 'di.view', { legalEntityId: 'B' })).toBe(false);
    expect(can(principal({}), 'di.view', { legalEntityId: 'A' })).toBe(true);
  });

  it('refuse un magasin hors périmètre pour un profil rattaché à des magasins', () => {
    const store = principal({ role: 'STORE', kind: 'STORE_ACCOUNT', storeIds: ['S1'], spaces: [] });
    expect(can(store, 'di.view', { storeId: 'S2' })).toBe(false);
    expect(can(store, 'di.view', { storeId: 'S1' })).toBe(true);
  });

  it('limite un profil siège à ses espaces : un HQ_TECH ne voit pas l’espace RH', () => {
    expect(can(principal({}), 'di.view', { space: 'HR' })).toBe(false);
    expect(can(principal({}), 'di.view', { space: 'TECHNICAL' })).toBe(true);
  });

  it('ne limite pas par espace la direction', () => {
    expect(can(principal({ role: 'DIRECTION', spaces: [] }), 'di.view', { space: 'HR' })).toBe(
      true,
    );
  });
});

describe('storeScope', () => {
  it('filtre par entité et, si besoin, par magasin', () => {
    expect(storeScope(principal({}))).toEqual({ legalEntityId: { in: ['A'] } });
    expect(storeScope(principal({ storeIds: ['S1'] }))).toEqual({
      legalEntityId: { in: ['A'] },
      id: { in: ['S1'] },
    });
  });
});

describe('droits par défaut', () => {
  it('reprennent le tableau de docs/03', () => {
    const grants = defaultPermissionGrants();
    const has = (role: string, permission: string) =>
      grants.some((g) => g.role === role && g.permission === permission);
    expect(has('STORE', 'di.create')).toBe(true);
    expect(has('STORE', 'di.view')).toBe(false);
    expect(has('HQ_CONSULT', 'di.qualify')).toBe(false);
    expect(has('ADMIN', 'pay.2')).toBe(true);
    expect(has('HQ_TECH', 'pay.2')).toBe(false);
    expect(grants.some((g) => g.permission === 'users.manage.limited')).toBe(false);
  });

  it('protègent le droit admin de l’administrateur', () => {
    expect(LOCKED_GRANTS).toContainEqual({ role: 'ADMIN', permission: 'admin' });
  });
});

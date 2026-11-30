import { z } from 'zod';

export const ROLES = [
  'STORE',
  'HQ_HR',
  'HQ_LEGAL',
  'HQ_TECH',
  'HQ_IT',
  'HQ_FINANCE',
  'HQ_CONSULT',
  'MRDR',
  'DIRECTION',
  'ADMIN',
] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  STORE: 'Compte magasin',
  HQ_HR: 'Siège – RH',
  HQ_LEGAL: 'Siège – Juridique',
  HQ_TECH: 'Siège – Technique',
  HQ_IT: 'Siège – Informatique',
  HQ_FINANCE: 'Siège – Finance',
  HQ_CONSULT: 'Siège – Consultation',
  MRDR: 'MR / DR',
  DIRECTION: 'Direction',
  ADMIN: 'Administrateur',
};

/** Profils du siège par service (« hq » dans docs/03). */
export const HQ_SERVICE_ROLES = ['HQ_HR', 'HQ_LEGAL', 'HQ_TECH', 'HQ_IT', 'HQ_FINANCE'] as const;

/** Rôles des comptes personnels (tout sauf le compte magasin partagé). */
export const PERSON_ROLES = ROLES.filter((role) => role !== 'STORE');

export const SPACES = ['HR', 'LEGAL', 'TECHNICAL', 'IT', 'FINANCE'] as const;
export const spaceSchema = z.enum(SPACES);
export type Space = z.infer<typeof spaceSchema>;

export const SPACE_LABELS: Readonly<Record<Space, string>> = {
  HR: 'RH',
  LEGAL: 'Juridique',
  TECHNICAL: 'Technique',
  IT: 'Informatique',
  FINANCE: 'Flux financier',
};

export const USER_KINDS = ['PERSON', 'STORE_ACCOUNT'] as const;
export const userKindSchema = z.enum(USER_KINDS);
export type UserKind = z.infer<typeof userKindSchema>;

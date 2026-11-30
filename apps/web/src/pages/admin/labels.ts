import type { AdminUser } from '@portail/shared';

export function displayName(
  user: Pick<AdminUser, 'kind' | 'login' | 'firstName' | 'lastName'>,
): string {
  if (user.kind === 'STORE_ACCOUNT') return `Compte magasin ${user.login}`;
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.login;
}

export function formatDate(value: string | null): string {
  return value
    ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
    : 'jamais';
}

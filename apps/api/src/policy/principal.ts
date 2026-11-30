import type { FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import type { Principal } from './policy.js';

/** Utilisateur authentifié de la requête (garanti par le contrôle d'accès sur une route protégée). */
export function requirePrincipal(request: FastifyRequest): Principal {
  const principal = request.auth?.principal;
  if (!principal) throw new AppError('UNAUTHENTICATED');
  return principal;
}

export function actorOf(principal: Principal): { userId: string; login: string } {
  return { userId: principal.userId, login: principal.login };
}

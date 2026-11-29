import {
  DEFAULT_ERROR_MESSAGES,
  type ApiError,
  type ErrorCode,
  type FieldIssue,
} from '@portail/shared';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from './errors.js';

export function errorBody(
  request: FastifyRequest,
  code: ErrorCode,
  message: string = DEFAULT_ERROR_MESSAGES[code],
  details?: FieldIssue[],
): ApiError {
  return {
    error: {
      code,
      message,
      correlationId: request.id,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
}

function codeForHttpStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'NOT_READY';
    default:
      return status >= 400 && status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR';
  }
}

/**
 * Gestionnaire d'erreurs unique : toute erreur sort au format `ApiError`, avec un message en
 * français et l'identifiant de corrélation. Les détails techniques restent dans les logs.
 */
export function handleError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (hasZodFastifySchemaValidationErrors(error)) {
    const details = error.validation.map((issue) => ({
      path: issue.instancePath.replace(/^\//, '').replaceAll('/', '.'),
      message: issue.message ?? 'Valeur invalide.',
    }));
    return reply.status(400).send(errorBody(request, 'VALIDATION_ERROR', undefined, details));
  }

  if (error instanceof AppError) {
    if (error.statusCode >= 500) request.log.error({ err: error }, error.message);
    return reply
      .status(error.statusCode)
      .send(errorBody(request, error.code, error.message, error.details));
  }

  const status = typeof error.statusCode === 'number' ? error.statusCode : 500;
  const code = codeForHttpStatus(status);
  if (status >= 500) {
    request.log.error({ err: error }, 'Erreur non gérée');
  } else {
    request.log.info({ err: { code: error.code, message: error.message } }, 'Requête refusée');
  }
  return reply.status(status >= 400 && status < 600 ? status : 500).send(errorBody(request, code));
}

import { randomUUID } from 'node:crypto';
import helmet from '@fastify/helmet';
import { CORRELATION_ID_HEADER, configureFrenchValidationMessages } from '@portail/shared';
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Adapters } from './adapters/index.js';
import type { AppConfig } from './config/env.js';
import type { DatabaseHealth } from './db.js';
import { errorBody, handleError } from './error-handler.js';
import { healthRoutes } from './routes/health.js';
import { isWebNavigation, registerWebApp } from './static.js';

export interface AppDependencies {
  config: AppConfig;
  database: DatabaseHealth;
  adapters: Adapters;
  /** Logger pino partagé avec les adaptateurs ; absent dans les tests (logs désactivés). */
  logger?: FastifyBaseLogger;
  /** Dossier du front compilé à servir ; absent en développement (Vite sert le front). */
  webDistPath?: string | undefined;
}

declare module 'fastify' {
  interface FastifyInstance {
    adapters: Adapters;
  }
}

const INCOMING_CORRELATION_ID = /^[A-Za-z0-9._-]{8,128}$/;

configureFrenchValidationMessages();

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    ...(deps.logger ? { loggerInstance: deps.logger } : { logger: false }),
    trustProxy: config.NODE_ENV === 'production',
    bodyLimit: 1024 * 1024,
    logController: new LogController({ requestIdLogLabel: 'correlationId' }),
    genReqId(request) {
      const incoming = request.headers[CORRELATION_ID_HEADER];
      return typeof incoming === 'string' && INCOMING_CORRELATION_ID.test(incoming)
        ? incoming
        : randomUUID();
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.decorate('adapters', deps.adapters);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onRequest', async (request, reply) => {
    void reply.header(CORRELATION_ID_HEADER, request.id);
  });

  const https = config.APP_BASE_URL.startsWith('https://');
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(https ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: https ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  app.setErrorHandler(handleError);

  await app.register(healthRoutes, { database: deps.database });

  if (deps.webDistPath) {
    await registerWebApp(app, deps.webDistPath);
  }

  app.setNotFoundHandler(async (request, reply) => {
    if (deps.webDistPath && isWebNavigation(request)) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    }
    return reply.status(404).send(errorBody(request, 'NOT_FOUND'));
  });

  return app;
}

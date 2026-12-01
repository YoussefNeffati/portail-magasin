import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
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
import { auditRoutes } from './audit/routes.js';
import { FinanceAuditService } from './finance/audits.js';
import { financeRoutes } from './finance/routes.js';
import { HrComplianceService } from './hr/compliance.js';
import { hrRoutes } from './hr/routes.js';
import { SanctionService } from './hr/sanctions.js';
import { InterventionService } from './interventions/intervention-service.js';
import { legalRoutes } from './legal/routes.js';
import { contentRoutes } from './contents/routes.js';
import { observabilityRoutes } from './observability/routes.js';
import { pilotageRoutes } from './pilotage/routes.js';
import { interventionRoutes } from './interventions/routes.js';
import { WorkOrderService } from './interventions/work-orders.js';
import { equipmentRoutes } from './referentials/equipment.js';
import { exportRoutes } from './referentials/exports.js';
import { importRoutes } from './referentials/imports.js';
import { personRoutes } from './referentials/people.js';
import { providerRoutes } from './referentials/providers.js';
import { storeRoutes } from './referentials/stores.js';
import { authRoutes } from './auth/routes.js';
import type { DatabaseHealth } from './db.js';
import { errorBody, handleError } from './error-handler.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { registerAccessControl, type RegisteredRoute } from './policy/access.js';
import { healthRoutes } from './routes/health.js';
import { createServices, type AppServices } from './services.js';
import { isWebNavigation, registerWebApp } from './static.js';
import { userAdminRoutes } from './users/routes.js';
import { REQUEST_TIMEOUT_MS, registerRateLimits } from './security/limits.js';

export interface AppDependencies {
  config: AppConfig;
  database: DatabaseHealth;
  prisma: PrismaClient;
  adapters: Adapters;
  /** Routes supplémentaires (tests) enregistrées avant le démarrage, sous le contrôle d'accès. */
  extraRoutes?: (app: FastifyInstance, services: AppServices) => void;
  /** Logger pino partagé avec les adaptateurs ; absent dans les tests (logs désactivés). */
  logger?: FastifyBaseLogger;
  /** Dossier du front compilé à servir ; absent en développement (Vite sert le front). */
  webDistPath?: string | undefined;
}

declare module 'fastify' {
  interface FastifyInstance {
    adapters: Adapters;
    services: AppServices;
    /** Routes et déclarations d'accès, figées au démarrage (tests de contrat et de périmètre). */
    routeRegistry: RegisteredRoute[];
    interventions: InterventionService;
    financeAudits: FinanceAuditService;
    hrCompliance: HrComplianceService;
  }
}

const INCOMING_CORRELATION_ID = /^[A-Za-z0-9._-]{8,128}$/;

configureFrenchValidationMessages();

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config } = deps;
  const app = Fastify({
    ...(deps.logger ? { loggerInstance: deps.logger } : { logger: false }),
    // Seuls les N derniers mandataires sont crus (revue de sécurité 2026-12) : sinon un client
    // choisit son adresse IP via X-Forwarded-For et contourne la limitation par IP.
    // (équivalent de proxy-addr pour un nombre de sauts : on croit les `hops` premiers sauts)
    trustProxy:
      config.TRUST_PROXY_HOPS > 0
        ? (_address: string, hop: number) => hop < config.TRUST_PROXY_HOPS
        : false,
    bodyLimit: 1024 * 1024,
    // Une requête qui traîne (client lent, export bloqué) est coupée.
    requestTimeout: REQUEST_TIMEOUT_MS,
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
    // Fonctions de l'appareil : appareil photo autorisé pour le portail lui-même (photos jointes).
    void reply.header(
      'permissions-policy',
      'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );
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

  const services = createServices(config, deps.prisma, deps.adapters, app.log);
  // Métriques (route déclarée, jamais l'URL brute : ni identifiant ni paramètre).
  app.addHook('onResponse', async (request, reply) => {
    services.metrics.recordRequest(
      request.method,
      request.routeOptions.url,
      reply.statusCode,
      reply.elapsedTime,
    );
  });
  app.decorate('services', services);
  await app.register(cookie);
  const registry = registerAccessControl(app, {
    prisma: deps.prisma,
    sessions: services.sessions,
    audit: services.audit,
    allowedOrigin: new URL(config.APP_BASE_URL).origin,
    secureCookies: services.cookie.secure,
  });
  app.decorate('routeRegistry', registry);
  await registerRateLimits(app, config);

  await app.register(healthRoutes, { database: deps.database });
  await app.register(authRoutes, { services });
  await app.register(storeRoutes, { services });
  await app.register(personRoutes, { services });
  await app.register(providerRoutes, { services });
  await app.register(equipmentRoutes, { services });
  await app.register(importRoutes, { services });
  await app.register(exportRoutes, { services });
  const interventions = new InterventionService(services);
  app.decorate('interventions', interventions);
  await app.register(
    interventionRoutes({
      interventions,
      workOrders: new WorkOrderService(services, interventions),
    }),
    { services },
  );
  const financeAudits = new FinanceAuditService(services);
  app.decorate('financeAudits', financeAudits);
  await app.register(financeRoutes({ audits: financeAudits }), { services });
  const sanctions = new SanctionService(services);
  const hrCompliance = new HrComplianceService(services, sanctions);
  app.decorate('hrCompliance', hrCompliance);
  await app.register(hrRoutes({ sanctions, compliance: hrCompliance }), { services });
  await app.register(legalRoutes, { services });
  await app.register(contentRoutes, { services });
  await app.register(pilotageRoutes, { services });
  await app.register(observabilityRoutes, { services });
  await app.register(userAdminRoutes, { services });
  await app.register(auditRoutes, { services });
  deps.extraRoutes?.(app, services);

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

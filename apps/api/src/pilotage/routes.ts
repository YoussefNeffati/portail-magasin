import {
  calendarItemSchema,
  dashboardSchema,
  perimeterQuerySchema,
  searchResponseSchema,
} from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { CALENDAR_MAX_DAYS, CalendarService } from './calendar.js';
import { DashboardService } from './dashboard.js';
import { SearchService } from './search.js';

const AUTH = { authenticated: true } as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.');

/**
 * Pilotage transversal (prompt 07) : recherche globale, calendrier, tableau de bord. Chaque route
 * est ouverte à tout utilisateur connecté ; ce qu'elle renvoie est filtré, module par module, par
 * les règles de périmètre du module de politique.
 */
export const pilotageRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const search = new SearchService(services);
  const calendar = new CalendarService(services);
  const dashboard = new DashboardService(services);

  app.get(
    '/search',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({
          q: z.string().trim().min(2, 'Saisissez au moins deux caractères.').max(80),
        }),
        response: { 200: searchResponseSchema },
      },
    },
    async (request) => search.search(requirePrincipal(request), request.query.q, request),
  );

  app.get(
    '/calendar',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({ from: isoDate, to: isoDate }),
        response: { 200: z.object({ items: z.array(calendarItemSchema) }) },
      },
    },
    async (request) => {
      const { from, to } = request.query;
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
      if (!(days >= 0 && days <= CALENDAR_MAX_DAYS))
        throw new AppError(
          'VALIDATION_ERROR',
          `La période doit compter au plus ${String(CALENDAR_MAX_DAYS)} jours.`,
          [{ path: 'to', message: 'Période invalide.' }],
        );
      return { items: await calendar.items(requirePrincipal(request), from, to) };
    },
  );

  app.get(
    '/dashboard',
    {
      config: { access: AUTH },
      schema: { querystring: perimeterQuerySchema, response: { 200: dashboardSchema } },
    },
    async (request) => dashboard.tiles(requirePrincipal(request), request.query),
  );

  done();
};

import { z } from 'zod';

/** Une valeur vide (`VAR=` dans .env) est traitée comme absente. */
const emptyAsUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalText = z.preprocess(emptyAsUndefined, z.string().trim().min(1).optional());

const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      emptyAsUndefined,
      z.enum(['development', 'test', 'production']).default('development'),
    ),
    HOST: z.preprocess(emptyAsUndefined, z.string().min(1).default('127.0.0.1')),
    PORT: z.preprocess(emptyAsUndefined, z.coerce.number().int().min(1).max(65535).default(3000)),
    LOG_LEVEL: z.preprocess(
      emptyAsUndefined,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    ),
    APP_BASE_URL: z.preprocess(emptyAsUndefined, z.url({ protocol: /^https?$/ })),
    DATABASE_URL: z.preprocess(
      emptyAsUndefined,
      z.string().regex(/^postgres(ql)?:\/\/.+/, 'doit être une URL postgresql://'),
    ),
    MAIL_PROVIDER: z.preprocess(emptyAsUndefined, z.enum(['console', 'graph']).default('console')),
    FILE_STORAGE: z.preprocess(emptyAsUndefined, z.enum(['disk', 'blob']).default('disk')),
    FILE_STORAGE_PATH: z.preprocess(emptyAsUndefined, z.string().min(1).default('./storage')),
    /** Dossier du front compilé, servi par l'API (une seule origine). Par défaut en production : apps/web/dist. */
    WEB_DIST_PATH: optionalText,
    GRAPH_TENANT_ID: optionalText,
    GRAPH_CLIENT_ID: optionalText,
    GRAPH_CLIENT_SECRET: optionalText,
    BLOB_ACCOUNT_URL: optionalText,
    BLOB_CONTAINER: optionalText,
  })
  .superRefine((env, ctx) => {
    const requireWhen = (condition: boolean, keys: (keyof typeof env)[], reason: string) => {
      if (!condition) return;
      for (const key of keys) {
        if (env[key] === undefined) {
          ctx.addIssue({ code: 'custom', path: [key], message: `obligatoire quand ${reason}` });
        }
      }
    };
    requireWhen(
      env.MAIL_PROVIDER === 'graph',
      ['GRAPH_TENANT_ID', 'GRAPH_CLIENT_ID', 'GRAPH_CLIENT_SECRET'],
      'MAIL_PROVIDER=graph',
    );
    requireWhen(
      env.FILE_STORAGE === 'blob',
      ['BLOB_ACCOUNT_URL', 'BLOB_CONTAINER'],
      'FILE_STORAGE=blob',
    );
  });

export type AppConfig = z.infer<typeof envSchema>;

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(
      [
        'Configuration invalide : le serveur ne peut pas démarrer.',
        ...issues.map((issue) => `  - ${issue}`),
        'Voir .env.example pour la liste des variables attendues.',
      ].join('\n'),
    );
    this.name = 'ConfigError';
  }
}

/**
 * Lit et valide les variables d'environnement. Lève une `ConfigError` lisible si une variable
 * obligatoire manque ou est invalide. Les valeurs ne sont jamais recopiées dans le message.
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  const result = envSchema.safeParse(env);
  if (result.success) return result.data;

  const issues = result.error.issues.map((issue) => {
    const key = issue.path.join('.');
    const missing = emptyAsUndefined(env[key]) === undefined;
    const detail =
      issue.code === 'custom'
        ? issue.message
        : missing
          ? 'variable obligatoire absente'
          : 'valeur invalide';
    return `${key} : ${detail}`;
  });
  throw new ConfigError(issues);
}

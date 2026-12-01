import { z } from 'zod';

/** Une valeur vide (`VAR=` dans .env) est traitée comme absente. */
const emptyAsUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalText = z.preprocess(emptyAsUndefined, z.string().trim().min(1).optional());

const intSetting = (defaultValue: number, min: number, max: number) =>
  z.preprocess(emptyAsUndefined, z.coerce.number().int().min(min).max(max).default(defaultValue));

/** Clé de 32 octets encodée en base64 (chiffrement des secrets TOTP, empreintes poivrées). */
const encryptionKey = z.preprocess(
  emptyAsUndefined,
  z
    .string()
    .refine(
      (value) => /^[A-Za-z0-9+/]+={0,2}$/.test(value) && Buffer.from(value, 'base64').length === 32,
      'doit être 32 octets encodés en base64 (openssl rand -base64 32)',
    ),
);

const ROLE_LIST = /^([A-Z_]+(,[A-Z_]+)*)?$/;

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
    MAIL_PROVIDER: z.preprocess(
      emptyAsUndefined,
      z.enum(['console', 'file', 'graph']).default('console'),
    ),
    /** Dossier des mails écrits par MAIL_PROVIDER=file (développement et tests e2e uniquement). */
    MAIL_FILE_PATH: z.preprocess(emptyAsUndefined, z.string().min(1).default('./storage/mails')),
    /** Clé maîtresse (Key Vault en production) : chiffrement des secrets TOTP, poivre des codes. */
    AUTH_SECRET_KEY: encryptionKey,
    /** Sessions des comptes personnels. */
    SESSION_IDLE_MINUTES: intSetting(60, 5, 24 * 60),
    SESSION_MAX_HOURS: intSetting(12, 1, 24 * 7),
    /** Sessions des comptes magasin partagés : courtes (12 h maximum, docs/05). */
    STORE_SESSION_IDLE_MINUTES: intSetting(30, 5, 12 * 60),
    STORE_SESSION_MAX_HOURS: intSetting(12, 1, 12),
    /**
     * Rôles soumis à la double authentification. Décision de la DSI (décembre 2026) : aucun par
     * défaut, elle reste proposée à chacun. Exemple pour la réimposer : ADMIN,DIRECTION.
     */
    MFA_REQUIRED_ROLES: z.preprocess(
      emptyAsUndefined,
      z.string().regex(ROLE_LIST, 'liste de rôles séparés par des virgules').default(''),
    ),
    /** true : double authentification imposée aussi à tout compte qui voit plusieurs entités. */
    MFA_REQUIRED_MULTI_ENTITY: z.preprocess(
      emptyAsUndefined,
      z.enum(['true', 'false']).default('false'),
    ),
    /** Anti-force brute (docs/05) : échecs avant délai, délais croissants, alerte magasin. */
    AUTH_ACCOUNT_FAILURE_THRESHOLD: intSetting(5, 1, 100),
    AUTH_IP_FAILURE_THRESHOLD: intSetting(30, 1, 10_000),
    AUTH_BLOCK_BASE_SECONDS: intSetting(30, 1, 3600),
    AUTH_BLOCK_MAX_SECONDS: intSetting(900, 1, 86_400),
    AUTH_STORE_ALERT_THRESHOLD: intSetting(10, 1, 1000),
    /** Durée minimale d'une réponse de connexion (masque l'existence du compte). */
    AUTH_MIN_RESPONSE_MS: intSetting(400, 0, 5000),
    ACTIVATION_TOKEN_HOURS: intSetting(48, 1, 24 * 7),
    PASSWORD_RESET_TOKEN_MINUTES: intSetting(30, 5, 24 * 60),
    FILE_STORAGE: z.preprocess(emptyAsUndefined, z.enum(['disk', 'blob']).default('disk')),
    FILE_STORAGE_PATH: z.preprocess(emptyAsUndefined, z.string().min(1).default('./storage')),
    /** Dossier du front compilé, servi par l'API (une seule origine). Par défaut en production : apps/web/dist. */
    WEB_DIST_PATH: optionalText,
    GRAPH_TENANT_ID: optionalText,
    GRAPH_CLIENT_ID: optionalText,
    GRAPH_CLIENT_SECRET: optionalText,
    /** Boîte d'expédition par défaut et boîtes partagées autorisées (virgules), pour Graph. */
    GRAPH_DEFAULT_SENDER: optionalText,
    GRAPH_ALLOWED_SENDERS: optionalText,
    /** Identité managée attribuée par l'utilisateur (sinon celle du système). */
    AZURE_CLIENT_ID: optionalText,
    /** Connexion à PostgreSQL : mot de passe de l'URL, ou jeton de l'identité managée (Azure). */
    DATABASE_AUTH: z.preprocess(
      emptyAsUndefined,
      z.enum(['password', 'managed-identity']).default('password'),
    ),
    /** Environnement affiché (bandeau « DÉMO » partout sauf en production). */
    APP_ENVIRONMENT: z.preprocess(
      emptyAsUndefined,
      z.enum(['local', 'dev', 'recette', 'prod']).default('local'),
    ),
    BLOB_ACCOUNT_URL: optionalText,
    BLOB_CONTAINER: optionalText,
    /**
     * Nombre de mandataires inverses de confiance devant l'API (App Service : 1). 0 : l'en-tête
     * X-Forwarded-For est ignoré. Une valeur « tout faire confiance » permettrait de falsifier
     * l'adresse IP (limitation de débit, journal d'audit).
     */
    TRUST_PROXY_HOPS: intSetting(0, 0, 5),
    /** Jeton du point /metrics (Key Vault en production) ; absent : /metrics répond 404. */
    METRICS_TOKEN: z.preprocess(emptyAsUndefined, z.string().min(32).optional()),
    /** Destinataires des alertes d'exploitation (virgules) ; à défaut, les administrateurs actifs. */
    OPS_ALERT_EMAILS: optionalText,
    /** Seuils d'alerte : erreurs 5xx en 5 min, retard de la file (min), échecs de connexion en 15 min. */
    ALERT_SERVER_ERRORS: intSetting(10, 1, 10_000),
    ALERT_QUEUE_DELAY_MINUTES: intSetting(15, 1, 1440),
    ALERT_LOGIN_FAILURES: intSetting(30, 1, 100_000),
    /** Limitation de débit par catégorie de route (désactivée seulement dans les tests unitaires). */
    RATE_LIMITS: z.preprocess(emptyAsUndefined, z.enum(['on', 'off']).default('on')),
    /**
     * Analyse antivirus simulée (F3, en attente de la solution de la DSI). En production, elle
     * doit être acceptée explicitement, pour une recette sur données fictives uniquement.
     */
    ALLOW_SIMULATED_MALWARE_SCANNER: z.preprocess(
      emptyAsUndefined,
      z.enum(['true', 'false']).default('false'),
    ),
    /**
     * Antivirus des pièces jointes : simulation (développement, tests) ou Microsoft Defender for
     * Storage (Azure, analyse à l'envoi dans un conteneur d'analyse dédié du compte de stockage).
     */
    MALWARE_SCANNER: z.preprocess(
      emptyAsUndefined,
      z.enum(['simulated', 'defender']).default('simulated'),
    ),
    DEFENDER_SCAN_CONTAINER: z.preprocess(emptyAsUndefined, z.string().default('analyse')),
    /** Attente maximale du verdict de Defender avant de refuser le dépôt (« réessayez »). */
    DEFENDER_SCAN_TIMEOUT_SECONDS: intSetting(60, 5, 600),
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
      ['GRAPH_DEFAULT_SENDER', 'GRAPH_ALLOWED_SENDERS'],
      'MAIL_PROVIDER=graph',
    );
    // Secret client : les trois valeurs ensemble, ou aucune (identité managée sur Azure).
    const clientSecret = [env.GRAPH_TENANT_ID, env.GRAPH_CLIENT_ID, env.GRAPH_CLIENT_SECRET];
    if (clientSecret.some(Boolean) && !clientSecret.every(Boolean))
      ctx.addIssue({
        code: 'custom',
        path: ['GRAPH_CLIENT_SECRET'],
        message: 'GRAPH_TENANT_ID, GRAPH_CLIENT_ID et GRAPH_CLIENT_SECRET vont ensemble',
      });
    if (env.NODE_ENV === 'production') {
      // Revue de sécurité 2026-12 : les mails simulés écriraient les liens d'activation et de
      // réinitialisation (jetons) dans les journaux ou sur disque.
      if (env.MAIL_PROVIDER !== 'graph')
        ctx.addIssue({
          code: 'custom',
          path: ['MAIL_PROVIDER'],
          message:
            'seul graph est autorisé en production (console et file sont réservés au développement)',
        });
      // Cookies « Secure » et HSTS n'existent qu'en HTTPS.
      if (!env.APP_BASE_URL.startsWith('https://'))
        ctx.addIssue({
          code: 'custom',
          path: ['APP_BASE_URL'],
          message: 'doit être en https:// en production',
        });
      if (env.MALWARE_SCANNER === 'simulated' && env.ALLOW_SIMULATED_MALWARE_SCANNER !== 'true')
        ctx.addIssue({
          code: 'custom',
          path: ['ALLOW_SIMULATED_MALWARE_SCANNER'],
          message:
            'antivirus simulé : mettre MALWARE_SCANNER=defender, ou true pour des données fictives uniquement',
        });
    }
    requireWhen(
      env.FILE_STORAGE === 'blob' || env.MALWARE_SCANNER === 'defender',
      ['BLOB_ACCOUNT_URL', 'BLOB_CONTAINER'],
      'FILE_STORAGE=blob ou MALWARE_SCANNER=defender',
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

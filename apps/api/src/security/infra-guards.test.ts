import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Garde-fous sur l'infrastructure en code (phase 9) : aucun secret dans les paramètres ni dans les
 * réglages de l'application, et les invariants de la production (`docs/adr/0003`).
 */
const INFRA = fileURLToPath(new URL('../../../../infra', import.meta.url));
const read = (path: string) => readFileSync(join(INFRA, path), 'utf8');
// Modèles versionnés seulement (les copies locales remplies, *.local.bicepparam, sont ignorées par Git).
const envFiles = readdirSync(join(INFRA, 'env')).filter(
  (name) => name.endsWith('.bicepparam') && !name.endsWith('.local.bicepparam'),
);
const SECRET_NAME = /(secret|password|motdepasse|token|apikey|connection|key\b)/i;

/** Valeurs `param nom = valeur` d'un fichier de paramètres. */
function params(file: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of read(join('env', file)).split('\n')) {
    const match = /^param\s+(\w+)\s*=\s*(.+)$/.exec(line.trim());
    if (match?.[1] && match[2]) values.set(match[1], match[2].trim());
  }
  return values;
}

describe('infrastructure en code', () => {
  it('trois environnements', () => {
    expect(envFiles.sort()).toEqual(['dev.bicepparam', 'prod.bicepparam', 'recette.bicepparam']);
  });

  it.each(envFiles)('%s : aucun paramètre secret', (file) => {
    for (const [name, value] of params(file)) {
      expect(SECRET_NAME.test(name), `${file} : ${name}`).toBe(false);
      // Pas de chaîne qui ressemble à une clé (longue suite base64 ou hexadécimale).
      expect(value, `${file} : ${name}`).not.toMatch(/[A-Za-z0-9+/=]{40,}|[0-9a-f]{40,}/);
    }
    expect(read(join('env', file))).not.toMatch(/getSecret\(|BEGIN [A-Z ]*PRIVATE KEY/);
  });

  it('le modèle ne déclare aucun paramètre secret', () => {
    const declared = [...read('main.bicep').matchAll(/^param\s+(\w+)/gm)].map((match) => match[1]);
    expect(declared.filter((name) => name && SECRET_NAME.test(name))).toEqual([]);
  });

  it('les secrets de l’application ne sont que des références Key Vault', () => {
    const application = read('modules/application.bicep');
    for (const name of ['AUTH_SECRET_KEY', 'METRICS_TOKEN'])
      expect(application).toMatch(
        new RegExp(`${name}: '@Microsoft\\.KeyVault\\(SecretUri=\\$\\{keyVaultUri\\}secrets/`),
      );
    // Aucune chaîne de connexion avec mot de passe : identité managée.
    expect(application).toMatch(/DATABASE_AUTH: 'managed-identity'/);
    expect(application).not.toMatch(/postgresql:\/\/[^@'\s]+:[^@'\s]+@/);
  });

  it('mot de passe de démonstration : dev seulement, référence Key Vault', () => {
    const application = read('modules/application.bicep');
    expect(application).toMatch(
      /appEnvironment == 'dev'\s*\?\s*\{ SEED_DEMO_PASSWORD: '@Microsoft\.KeyVault\(SecretUri=\$\{keyVaultUri\}secrets\/seed-demo-password\/\)' \}/,
    );
    expect(read('scripts/deployer.sh')).toMatch(
      /if \[ "\$\{ENV\}" = "dev" \]; then\n\s+ensure_secret seed-demo-password/,
    );
  });

  it('production : antivirus réel exigé, sauvegardes ; domaine vide ou valide', () => {
    const prod = params('prod.bicepparam');
    // Réseau privé facultatif (F16). Sans lui, les protections ci-dessous restent : aucune
    // authentification par mot de passe ni clé partagée, base fermée hors services Azure.
    expect(['true', 'false']).toContain(prod.get('privateNetwork'));
    expect(prod.get('allowSimulatedMalwareScanner')).toBe('false');
    expect(prod.get('geoRedundantBackup')).toBe('true');
    expect(Number(prod.get('backupRetentionDays'))).toBeGreaterThanOrEqual(30);
    // Journaux d'au moins 90 jours (enquête sur incident, traçabilité).
    expect(Number(prod.get('logRetentionDays'))).toBeGreaterThanOrEqual(90);
    // Vide au premier déploiement (adresse Azure en HTTPS), domaine ajouté ensuite.
    expect(prod.get('customDomain')).toMatch(/^'([a-z0-9-]+(\.[a-z0-9-]+)+)?'$/);
  });

  it.each(envFiles)('%s : combinaisons d’offres acceptées par Azure', (file) => {
    const values = params(file);
    // Emplacement de préproduction : offres Standard, Premium (pas B ni F).
    if (values.get('useSlot') === 'true')
      expect(values.get('planSku'), file).not.toMatch(/^'[BF]\d/);
    // Haute disponibilité de la base : jamais en Burstable.
    if (values.get('highAvailability') === 'true')
      expect(values.get('postgresTier'), file).not.toBe("'Burstable'");
  });

  it('sans réseau privé : base limitée aux services Azure, stockage et coffre en Entra ID seul', () => {
    const postgres = read('modules/postgres.bicep');
    expect(postgres).toMatch(
      /firewallRules[\s\S]*if \(!privateAccess\)[\s\S]*startIpAddress: '0\.0\.0\.0', endIpAddress: '0\.0\.0\.0'/,
    );
    expect(postgres).not.toMatch(/endIpAddress: '255/);
    expect(read('modules/coffre.bicep')).toMatch(/enableRbacAuthorization: true/);
    expect(read('modules/stockage.bicep')).toMatch(/allowSharedKeyAccess: false/);
  });

  it('antivirus réel partout : Defender for Storage, verdict lu dans le seul conteneur d’analyse', () => {
    for (const file of envFiles)
      expect(params(file).get('allowSimulatedMalwareScanner'), file).toBe('false');
    const storage = read('modules/stockage.bicep');
    expect(storage).toMatch(/defenderForStorageSettings/);
    expect(storage).toMatch(/malwareScanning: \{ onUpload: \{ isEnabled: true/);
    expect(storage).toMatch(/prefixMatch: \['analyse\/'\]/);
    expect(read('modules/application.bicep')).toMatch(/MALWARE_SCANNER: 'defender'/);
    // Le rôle « Owner » des données est limité au conteneur d'analyse.
    expect(read('modules/roles.bicep')).toMatch(/scope: scanContainer/);
  });

  it('PostgreSQL : aucune étape manuelle ; l’identité de l’application est administratrice Entra', () => {
    const postgres = read('modules/postgres.bicep');
    expect(postgres).toMatch(/principalType: 'ServicePrincipal'/);
    expect(postgres).not.toMatch(/flexibleServers\/databases/);
    expect(read('scripts/deployer.sh')).not.toMatch(/psql/);
  });

  it('stockage et coffre : aucune clé partagée, aucun accès public anonyme, purge interdite', () => {
    const storage = read('modules/stockage.bicep');
    expect(storage).toMatch(/allowSharedKeyAccess: false/);
    expect(storage).toMatch(/allowBlobPublicAccess: false/);
    expect(storage).toMatch(/publicAccess: 'None'/);
    const vault = read('modules/coffre.bicep');
    expect(vault).toMatch(/enablePurgeProtection: true/);
    expect(vault).toMatch(/enableRbacAuthorization: true/);
    const postgres = read('modules/postgres.bicep');
    expect(postgres).toMatch(/passwordAuth: 'Disabled'/);
  });
});

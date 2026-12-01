import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD, E2E_STORE_CODES_FILE } from './support/env';
import { totp } from './support/totp';

// Comptes fictifs du seed : un magasin Monop' (entité B) et le siège juridique.
const STORE = '900101';
const LEGAL = 'juridique@example.test';

function storeCode(gescode: string): string {
  const codes = JSON.parse(readFileSync(E2E_STORE_CODES_FILE, 'utf8')) as Record<string, string>;
  const code = codes[gescode];
  if (!code) throw new Error(`Code du magasin ${gescode} absent de la sortie du seed.`);
  return code;
}

async function login(page: Page, identifier: string, password: string) {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(identifier);
  await page
    .getByLabel(/^\d+$/.test(identifier) ? 'Code d’accès du magasin' : 'Mot de passe', {
      exact: true,
    })
    .fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
}

async function fillDeclarant(page: Page) {
  await page.getByLabel('Prénom', { exact: true }).fill('Prénom');
  await page.getByLabel('Nom', { exact: true }).fill('Fictif');
  await page.getByLabel(/^Fonction$/).fill('Directeur');
}

test.describe.configure({ mode: 'serial' });

test('sinistre : déclaration magasin, suivi juridique, sous franchise ; magasin sans franchise ni motif interne', async ({
  browser,
}) => {
  // 1. Le magasin déclare un dégât des eaux.
  const store = await browser.newPage();
  await login(store, STORE, storeCode(STORE));
  await store
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Juridique', exact: true })
    .click();
  await store.getByRole('radio', { name: 'Sinistre' }).check();
  await store.getByLabel('Type de sinistre').selectOption('WATER_DAMAGE');
  await store.getByLabel('Circonstances').fill('Fuite fictive au plafond de la réserve.');
  await fillDeclarant(store);
  await store.getByRole('button', { name: 'Envoyer la déclaration' }).click();
  const created = store.getByText(/Déclaration SIN-\d{2}-\d{4} transmise au service juridique/);
  await expect(created).toBeVisible();
  const number = /(SIN-\d{2}-\d{4})/.exec((await created.textContent()) ?? '')?.[1] ?? '';
  const storeUrl = store.url();

  // 2. Le siège juridique suit le dossier.
  const legal = await browser.newPage();
  await login(legal, LEGAL, E2E_PASSWORD);
  await legal.getByRole('button', { name: 'Afficher le QR code' }).click();
  await legal.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  const key = (await legal.locator('.manual-key').textContent()) ?? '';
  await legal.getByLabel('Code à 6 chiffres').fill(totp(key));
  await legal.getByRole('button', { name: 'Activer' }).click();
  await legal.getByRole('link', { name: 'Continuer' }).click();
  await legal
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Juridique', exact: true })
    .click();
  await legal.getByRole('link', { name: new RegExp(number) }).click();
  await expect(legal.getByRole('heading', { name: `Dossier ${number}` })).toBeVisible();
  const setStatus = async (label: string, fill?: () => Promise<void>) => {
    await legal.getByLabel('Nouveau statut').selectOption({ label });
    if (fill) await fill();
    await legal.getByRole('button', { name: 'Enregistrer le statut' }).click();
    await expect(legal.locator('.badge-large')).toHaveText(label);
  };
  await setStatus('Pièces en cours de collecte', async () => {
    await legal
      .getByLabel('Message au magasin (facultatif)')
      .fill('Merci d’envoyer les photos (fictif).');
  });
  await legal.getByLabel('Franchise (€)').fill('300');
  await legal.getByRole('button', { name: 'Enregistrer le suivi' }).click();
  await expect(legal.getByText('300,00 €')).toBeVisible();
  await setStatus('Envoyé à l’assureur');
  await setStatus('Sous franchise / sans suite', async () => {
    await legal
      .getByLabel('Motif (obligatoire, interne)')
      .fill('MOTIF-INTERNE-E2E sous la franchise.');
  });

  // 3. Le magasin voit le statut et le message, jamais la franchise ni le motif interne.
  await store.goto(storeUrl);
  await expect(store.locator('.badge-large')).toHaveText('Sous franchise / sans suite');
  await expect(store.getByText('Merci d’envoyer les photos (fictif).')).toBeVisible();
  await expect(store.getByText('MOTIF-INTERNE-E2E')).toHaveCount(0);
  await expect(store.getByText('300,00 €')).toHaveCount(0);
  await store.goto('/juridique/dossiers');
  await expect(store.getByRole('heading', { name: 'Accès refusé' })).toBeVisible();

  // 4. Commission de sécurité : action créée par le juridique, réalisée par le magasin.
  await legal.goto('/juridique/commission-securite');
  await legal.getByText('Nouvelle action').click();
  await legal.getByRole('combobox', { name: 'Magasin' }).fill(STORE);
  await legal.getByRole('option', { name: new RegExp(STORE) }).click();
  await legal.getByLabel('Action demandée').fill('Dégager l’issue de secours E2E (fictif).');
  await legal.getByRole('button', { name: 'Créer l’action' }).click();
  await expect(legal.getByText('Dégager l’issue de secours E2E (fictif).')).toBeVisible();
  await store.goto('/juridique/commission-securite');
  await fillDeclarant(store);
  await store
    .getByLabel('Statut de « Dégager l’issue de secours E2E (fictif). »')
    .selectOption('DONE');
  await expect(store.getByText(/mis à jour par Prénom Fictif \(Directeur\)/)).toBeVisible();
});

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD, E2E_STORE_CODES_FILE } from './support/env';
import { totp } from './support/totp';

// Comptes fictifs du seed : un compte magasin et le siège informatique (HQ_IT).
const STORE = '900002';
const IT = 'informatique@example.test';

function storeCode(gescode: string): string {
  const codes = JSON.parse(readFileSync(E2E_STORE_CODES_FILE, 'utf8')) as Record<string, string>;
  const code = codes[gescode];
  if (!code) throw new Error(`Code du magasin ${gescode} absent de la sortie du seed.`);
  return code;
}

async function login(page: Page, identifier: string, password: string) {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(identifier);
  // Un Gescode bascule le champ en « Code d'accès du magasin ».
  await page
    .getByLabel(/^\d+$/.test(identifier) ? 'Code d’accès du magasin' : 'Mot de passe', {
      exact: true,
    })
    .fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
}

async function fillDeclarant(page: Page) {
  await page.getByLabel('Prénom').fill('Prénom');
  await page.getByLabel('Nom', { exact: true }).fill('Fictif');
  await page.getByLabel(/Fonction/).fill('Adjoint');
}

test.describe.configure({ mode: 'serial' });

test('demande d’intervention : création en magasin, qualification, traitement, bon, facture, clôture', async ({
  browser,
}) => {
  // 1. Le magasin déclare une panne, avec photo prise depuis l'appareil.
  const store = await browser.newPage();
  await login(store, STORE, storeCode(STORE));
  await store
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Interventions', exact: true })
    .click();
  await store.getByRole('link', { name: 'Nouvelle demande' }).click();
  await store.getByLabel('Service', { exact: true }).selectOption('IT');
  await store.getByLabel('Type de panne').selectOption({ index: 1 });
  await store.getByRole('radio', { name: /^Urgent/ }).check();
  await store.getByLabel('Description de la panne').fill('Caisse 2 bloquée au démarrage (fictif).');
  await store.getByLabel(/Photos/).setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(store.getByRole('list', { name: 'Photos ajoutées' })).toContainText('photo');
  await fillDeclarant(store);
  await store.getByRole('button', { name: 'Envoyer la demande' }).click();
  const created = store.getByText(/Demande \d{2}FP\d+ enregistrée/);
  await expect(created).toBeVisible();
  // Numéro : année, enseigne, Gescode, séquence (docs/04).
  const number = /(\d{2}FP\d+)/.exec((await created.textContent()) ?? '')?.[1] ?? '';
  expect(number).toMatch(new RegExp(`^\\d{2}FP${STORE}\\d{5}$`));
  await expect(store.getByRole('list', { name: 'Pièces jointes' })).toContainText('Photo');
  const url = store.url();

  // 2. Le siège informatique qualifie, choisit le prestataire et envoie le bon.
  const hq = await browser.newPage();
  await login(hq, IT, E2E_PASSWORD);
  await hq.getByRole('button', { name: 'Afficher le QR code' }).click();
  await hq.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  const key = (await hq.locator('.manual-key').textContent()) ?? '';
  await hq.getByLabel('Code à 6 chiffres').fill(totp(key));
  await hq.getByRole('button', { name: 'Activer' }).click();
  await hq.getByRole('link', { name: 'Continuer' }).click();
  await hq.goto(url);
  await expect(hq.getByRole('heading', { level: 1, name: `Demande ${number}` })).toBeVisible();
  await hq.getByRole('radio', { name: 'Accepter' }).check();
  await hq.getByRole('button', { name: 'Valider' }).click();
  await expect(hq.locator('.badge-large')).toHaveText('Acceptée');

  const block = (title: string) =>
    hq.locator('details.action-block').filter({ has: hq.locator('summary', { hasText: title }) });
  const treatment = block('Suivi du traitement');
  await treatment.getByLabel('Prestataire').selectOption({ index: 1 });
  await treatment.getByLabel('Montant HT (€)').fill('250,00');
  await treatment.getByRole('button', { name: 'Enregistrer le suivi' }).click();
  const workOrder = block('Bon d’intervention');
  await workOrder.locator('summary').click();
  await expect(workOrder.getByRole('button', { name: /Envoyer le bon à/ })).toBeVisible();
  const preview = await hq.request.get(`${new URL(url).pathname}/work-order/preview`);
  expect(preview.headers()['content-type']).toContain('application/pdf');
  await workOrder.getByRole('button', { name: /Envoyer le bon à/ }).click();
  await expect(workOrder.getByRole('list', { name: 'Bons envoyés' })).toContainText('Envoyé');

  await block('Changer le stade').getByLabel('Stade').selectOption('DONE_AWAITING_INVOICE');
  await block('Changer le stade').getByRole('button', { name: 'Enregistrer le stade' }).click();
  await expect(hq.locator('.badge-large')).toHaveText('Terminée en attente de facture');

  // 3. Facture, puis clôture « Terminée facturée ».
  const invoices = block('Factures');
  await invoices.locator('summary').click();
  await invoices.getByLabel('Référence').fill('FAC-E2E-1');
  await invoices.getByLabel('Montant HT (€)').fill('250,00');
  await invoices.getByRole('button', { name: 'Enregistrer la facture' }).click();
  await expect(hq.getByRole('list', { name: 'Factures' })).toContainText('FAC-E2E-1');
  await block('Changer le stade').getByLabel('Stade').selectOption('DONE_INVOICED');
  await block('Changer le stade').getByRole('button', { name: 'Enregistrer le stade' }).click();
  await expect(hq.locator('.badge-large')).toHaveText('Terminée facturée');

  // 4. Le magasin voit le stade final, sans les éléments internes (montant, bon).
  await store.reload();
  await expect(store.locator('.badge-large')).toHaveText('Terminée facturée');
  await expect(store.getByText('Montant HT')).toHaveCount(0);
  await expect(store.getByText('Bon d’intervention envoyé')).toHaveCount(0);
});

test('formulaire de demande utilisable sur un téléphone de 360 px, avec prise de photo', async ({
  browser,
}) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, hasTouch: true });
  await login(page, '900001', storeCode('900001'));
  await page.goto('/interventions/nouvelle');
  await expect(
    page.getByRole('heading', { name: 'Nouvelle demande d’intervention' }),
  ).toBeVisible();
  await expect(page.getByLabel(/Photos/)).toHaveAttribute('capture', 'environment');
  // Pas de défilement horizontal (expression évaluée dans la page).
  const overflow: unknown = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const submit = page.getByRole('button', { name: 'Envoyer la demande' });
  const box = await submit.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD, E2E_STORE_CODES_FILE } from './support/env';
import { totp } from './support/totp';

// Comptes fictifs du seed : un magasin Monop' (entité B) et le siège finance.
const STORE = '900101';
const FINANCE = 'finance@example.test';
const PDF = Buffer.from('%PDF-1.4\n% justificatif fictif\n');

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

test.describe.configure({ mode: 'serial' });

test('flux financier : écart déclaré en magasin, suivi, audit validé avec plan d’action, fonds de coffre', async ({
  browser,
}) => {
  // 1. Le magasin déclare un manque avec une pièce jointe.
  const store = await browser.newPage();
  await login(store, STORE, storeCode(STORE));
  await store
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Flux financier', exact: true })
    .click();
  await expect(store.getByRole('heading', { name: 'Déclarer un écart de caisse' })).toBeVisible();
  await store.getByLabel('Montant (€)').fill('23,40');
  await store.getByRole('radio', { name: 'Écart d’espèces à justifier' }).check();
  await store.getByLabel('Commentaire').fill('Écart fictif constaté à la fermeture.');
  await store.getByLabel(/Pièces jointes/).setInputFiles({
    name: 'ticket.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(store.getByRole('list', { name: 'Pièces ajoutées' })).toContainText('ticket.pdf');
  await store.getByLabel('Prénom').fill('Prénom');
  await store.getByLabel('Nom', { exact: true }).fill('Fictif');
  await store.getByLabel(/Fonction/).fill('Adjoint');
  await store.getByRole('button', { name: 'Envoyer au service Flux financier' }).click();
  const receipt = store.getByText(/Écart EC-\d{2}-\d{5}/);
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText('-23,40');
  const number = /(EC-\d{2}-\d{5})/.exec((await receipt.textContent()) ?? '')?.[1] ?? '';

  // 2. Le siège finance retrouve l'écart, avec ses documents.
  const finance = await browser.newPage();
  await login(finance, FINANCE, E2E_PASSWORD);
  await finance.getByRole('button', { name: 'Afficher le QR code' }).click();
  await finance.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  const key = (await finance.locator('.manual-key').textContent()) ?? '';
  await finance.getByLabel('Code à 6 chiffres').fill(totp(key));
  await finance.getByRole('button', { name: 'Activer' }).click();
  await finance.getByRole('link', { name: 'Continuer' }).click();
  await finance
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Flux financier', exact: true })
    .click();
  await expect(finance.getByRole('heading', { level: 1, name: 'Écarts de caisse' })).toBeVisible();
  await finance.getByRole('link', { name: new RegExp(number) }).click();
  await expect(finance.getByRole('heading', { name: `Écart ${number}` })).toBeVisible();
  await expect(finance.getByText('Prénom Fictif (Adjoint), compte magasin')).toBeVisible();
  await expect(finance.getByText('ticket.pdf')).toBeVisible();
  const summary = await finance.request.get(
    `${new URL(finance.url()).pathname.replace('/finance/ecarts/', '/cash-discrepancies/')}/files/summary`,
  );
  expect(summary.headers()['content-type']).toContain('application/pdf');

  // 3. Audit du magasin, saisi section par section, validé, avec un plan d'action.
  await finance
    .getByRole('navigation', { name: 'Flux financier' })
    .getByRole('link', { name: 'Audits' })
    .click();
  await finance.getByText('Nouvel audit').click();
  await finance.getByRole('combobox', { name: 'Magasin audité' }).fill(STORE);
  await finance.getByRole('option', { name: new RegExp(STORE) }).click();
  await finance.getByRole('button', { name: 'Commencer l’audit' }).click();
  await expect(finance.getByRole('heading', { name: /Section 1 sur/ })).toBeVisible();
  for (;;) {
    const form = finance.locator('.card.form');
    for (const radio of await form.getByRole('radio', { name: 'Conforme', exact: true }).all())
      await radio.check();
    for (const radio of await form.getByRole('radio', { name: 'Oui', exact: true }).all())
      await radio.check();
    for (const radio of await form.getByRole('radio', { name: 'Quotidienne' }).all())
      await radio.check();
    for (const input of await form.getByLabel(/^Montant \(€\)/).all()) await input.fill('0');
    for (const text of await form.getByLabel('Réponse', { exact: true }).all())
      await text.fill('RAS (fictif)');
    const next = finance.getByRole('button', { name: 'Section suivante' });
    if ((await next.count()) === 0) break;
    await next.click();
  }
  await expect(finance.getByText(/Brouillon enregistré/)).toBeVisible();
  await finance.getByRole('button', { name: 'Valider l’audit' }).click();
  await expect(finance.getByText('Satisfaisant')).toBeVisible();
  await expect(finance.getByText('100 %')).toBeVisible();
  await finance
    .getByRole('textbox', { name: 'Action' })
    .fill('Contrôle de suivi fictif du coffre.');
  await finance.getByLabel('Responsable').fill('Directeur du magasin');
  await finance.getByRole('button', { name: 'Ajouter le plan d’action' }).click();
  await expect(finance.getByRole('list', { name: 'Plans d’action' })).toContainText(
    'Contrôle de suivi fictif',
  );
  const auditUrl = new URL(finance.url()).pathname;
  const report = await finance.request.get(
    `${auditUrl.replace('/finance/audits/', '/finance-audits/')}/report.pdf`,
  );
  expect(report.headers()['content-type']).toContain('application/pdf');

  // 4. Fonds de coffre : un mouvement fait évoluer le montant courant.
  await finance
    .getByRole('navigation', { name: 'Flux financier' })
    .getByRole('link', { name: 'Fonds de coffre' })
    .click();
  await finance.getByLabel('Rechercher un magasin').fill(STORE);
  await finance.getByRole('link', { name: new RegExp(`${STORE} –`) }).click();
  const current = await finance
    .locator('.kpi', { hasText: 'Montant courant' })
    .locator('dd')
    .textContent();
  await finance.getByLabel('Mouvement', { exact: true }).selectOption('THEFT');
  await finance.getByLabel('Montant (€)').fill('10');
  await finance.getByRole('button', { name: 'Enregistrer le mouvement' }).click();
  await expect(finance.getByRole('list', { name: 'Mouvements' })).toContainText('Diminution – vol');
  await expect(
    finance.locator('.kpi', { hasText: 'Montant courant' }).locator('dd'),
  ).not.toHaveText(current ?? '');

  // 5. Le magasin lit le résultat de son audit, sans les plans d'action internes.
  await store.goto(auditUrl);
  await expect(store.getByText('Satisfaisant')).toBeVisible();
  await expect(store.getByRole('heading', { name: 'Plans d’action' })).toHaveCount(0);
  await expect(store.getByRole('button', { name: 'Valider l’audit' })).toHaveCount(0);
});

test('déclaration d’un écart utilisable sur un téléphone de 360 px', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, hasTouch: true });
  await login(page, '900001', storeCode('900001'));
  await page.goto('/finance/ecarts/nouveau');
  await expect(page.getByRole('heading', { name: 'Déclarer un écart de caisse' })).toBeVisible();
  const overflow: unknown = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page
    .getByRole('button', { name: 'Envoyer au service Flux financier' })
    .boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

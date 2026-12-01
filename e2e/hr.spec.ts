import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD, E2E_STORE_CODES_FILE } from './support/env';
import { totp } from './support/totp';

// Comptes fictifs du seed : un magasin et le compte DRH (siège RH).
const STORE = '900002';
const DRH = 'drh@example.test';
const EMPLOYEE_LAST_NAME = 'Nomfictif-E2E';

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

test('demande de sanction : dépôt magasin, compléments, convocation, entretien, décision ; magasin limité au statut', async ({
  browser,
}) => {
  // 1. Le magasin dépose la demande.
  const store = await browser.newPage();
  await login(store, STORE, storeCode(STORE));
  await store
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'RH', exact: true })
    .click();
  await store
    .getByRole('navigation', { name: 'RH' })
    .getByRole('link', { name: 'Nouvelle demande' })
    .click();
  await store.getByLabel('Prénom du salarié').fill('Salarié');
  await store.getByLabel('Nom du salarié', { exact: true }).fill(EMPLOYEE_LAST_NAME);
  await store.getByLabel('Fonction du salarié').fill('Employé');
  await store.getByRole('checkbox', { name: 'Absence' }).check();
  await store
    .getByLabel('Description des faits')
    .fill('Absence fictive non justifiée (démonstration).');
  await fillDeclarant(store);
  await store.getByRole('button', { name: 'Envoyer la demande à la RH' }).click();
  const created = store.getByText(/Demande DS-\d{2}-\d{5} envoyée à la RH/);
  await expect(created).toBeVisible();
  const number = /(DS-\d{2}-\d{5})/.exec((await created.textContent()) ?? '')?.[1] ?? '';
  const statusUrl = store.url();
  await expect(store.getByText(/Le détail du dossier est traité par la RH/)).toBeVisible();
  await expect(store.getByText(EMPLOYEE_LAST_NAME)).toHaveCount(0);

  // 2. La RH demande des compléments.
  const hr = await browser.newPage();
  await login(hr, DRH, E2E_PASSWORD);
  await hr.getByRole('button', { name: 'Afficher le QR code' }).click();
  await hr.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  const key = (await hr.locator('.manual-key').textContent()) ?? '';
  await hr.getByLabel('Code à 6 chiffres').fill(totp(key));
  await hr.getByRole('button', { name: 'Activer' }).click();
  await hr.getByRole('link', { name: 'Continuer' }).click();
  await hr
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'RH', exact: true })
    .click();
  await hr.getByRole('link', { name: new RegExp(number) }).click();
  await expect(hr.getByText(EMPLOYEE_LAST_NAME, { exact: false })).toBeVisible();
  const step = async (action: string, fill?: () => Promise<void>) => {
    await hr.getByLabel('Étape').selectOption({ label: action });
    if (fill) await fill();
    await hr.getByRole('button', { name: 'Enregistrer l’étape' }).click();
  };
  await step('Demander des compléments', async () => {
    await hr
      .getByLabel('Compléments demandés (visibles du déposant)')
      .fill('Merci de joindre le planning (fictif).');
  });
  await expect(hr.locator('.badge-large')).toHaveText('Compléments demandés');
  await hr.getByLabel('Note (jamais visible du magasin)').fill('Note interne RH-E2E-SECRETE');
  await hr.getByRole('button', { name: 'Ajouter la note' }).click();
  await expect(hr.getByText('Note interne RH-E2E-SECRETE')).toBeVisible();

  // 3. Le magasin voit la question (pas la note interne) et répond.
  await store.goto(statusUrl);
  await expect(store.getByText('Merci de joindre le planning (fictif).')).toBeVisible();
  await expect(store.getByText('RH-E2E-SECRETE')).toHaveCount(0);
  await fillDeclarant(store);
  await store.getByLabel('Réponse').fill('Le planning sera remis en main propre (fictif).');
  await store.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(store.locator('.badge-large')).toHaveText('En analyse RH');

  // 4. Convocation, entretien, décision.
  await hr.reload();
  await expect(hr.locator('.badge-large')).toHaveText('En analyse RH');
  await step('Enregistrer la convocation');
  await expect(hr.locator('.badge-large')).toHaveText('Convocation envoyée');
  await step('Saisir le compte rendu d’entretien', async () => {
    await hr.getByLabel('Compte rendu de l’entretien').fill('Compte rendu fictif CR-E2E.');
    await hr.getByLabel('Sanction proposée').fill('Avertissement');
  });
  await expect(hr.locator('.badge-large')).toHaveText('Entretien réalisé');
  await step('Enregistrer la décision notifiée', async () => {
    await hr.getByLabel('Décision').selectOption('WARNING');
  });
  await expect(hr.locator('.badge-large')).toHaveText('Sanction notifiée');

  // 5. Le magasin voit le stade final, jamais le compte rendu ni la décision détaillée.
  await store.reload();
  await expect(store.locator('.badge-large')).toHaveText('Sanction notifiée');
  await expect(store.getByText('CR-E2E')).toHaveCount(0);
  await expect(store.getByText(EMPLOYEE_LAST_NAME)).toHaveCount(0);
  await store.goto('/rh/sanctions');
  await expect(store.getByRole('heading', { name: 'Accès refusé' })).toBeVisible();

  // 6. Visite de l'inspection du travail déclarée par le magasin, suivie par la RH.
  await store.goto('/rh/inspections/nouvelle');
  await store.getByLabel('Heure').fill('09:30');
  await store.getByLabel('Inspecteur ou inspectrice').fill('Inspecteur fictif');
  await store.getByLabel('Commentaire (obligatoire)').fill('Contrôle fictif des affichages.');
  await fillDeclarant(store);
  await store.getByRole('button', { name: 'Transmettre à la RH' }).click();
  const visit = store.getByText(/Visite IT-\d{2}-\d{4} transmise à la RH/);
  await expect(visit).toBeVisible();
  const visitNumber = /(IT-\d{2}-\d{4})/.exec((await visit.textContent()) ?? '')?.[1] ?? '';
  await hr.goto('/rh/inspections');
  await hr.getByRole('link', { name: new RegExp(visitNumber) }).click();
  await hr.getByLabel('Suite donnée').fill('Courrier de réponse préparé (fictif).');
  await hr.getByRole('button', { name: 'Enregistrer le suivi' }).click();
  await expect(hr.getByText('Courrier de réponse préparé (fictif).')).toBeVisible();
});

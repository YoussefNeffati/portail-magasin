import { expect, test } from '@playwright/test';
import { E2E_PASSWORD } from './support/env';
import { totp } from './support/totp';

// Compte fictif du seed : siège technique (presta.edit, inv.view, inv.edit), deux entités.
const TECH = 'technique@example.test';

test.describe.configure({ mode: 'serial' });

test('import de l’inventaire : modèle, prévisualisation, confirmation, puis consultation', async ({
  page,
}) => {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(TECH);
  await page.getByLabel('Mot de passe', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.getByRole('button', { name: 'Afficher le QR code' }).click();
  await page.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  const key = (await page.locator('.manual-key').textContent()) ?? '';
  await page.getByLabel('Code à 6 chiffres').fill(totp(key));
  await page.getByRole('button', { name: 'Activer' }).click();
  await page.getByRole('link', { name: 'Continuer' }).click();

  await page.getByRole('link', { name: 'Référentiels' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Magasins' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Magasins' }).getByRole('listitem')).toHaveCount(12);
  await page
    .getByRole('navigation', { name: 'Référentiels' })
    .getByRole('link', { name: 'Import' })
    .click();
  await page
    .getByLabel('Référentiel', { exact: true })
    .selectOption({ label: 'Inventaire du matériel' });

  // Un fichier qui n'est pas un classeur est refusé, sans rien importer.
  await page
    .getByLabel(/Fichier Excel/)
    .setInputFiles({
      name: 'faux.xlsx',
      mimeType: 'text/plain',
      buffer: Buffer.from('Gescode;Type'),
    });
  await page.getByRole('button', { name: 'Analyser le fichier' }).click();
  await expect(page.getByRole('alert')).toContainText('n’est pas un classeur Excel');

  // Le modèle téléchargeable contient une ligne d'exemple valide (magasin fictif 900001).
  const template = await page.request.get('/imports/templates/equipment');
  expect(template.ok()).toBe(true);
  await page.getByLabel(/Fichier Excel/).setInputFiles({
    name: 'inventaire.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await template.body(),
  });
  await page.getByRole('button', { name: 'Analyser le fichier' }).click();
  await expect(page.getByText(/1 ligne\(s\) lue\(s\)/)).toBeVisible();
  await expect(page.getByText('0 erreur(s)')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmer l’import' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Import terminé' })).toContainText(
    '1 création(s)',
  );

  await page
    .getByRole('navigation', { name: 'Référentiels' })
    .getByRole('link', { name: 'Inventaire' })
    .click();
  const selector = page.getByRole('combobox', { name: 'Magasin' });
  await selector.fill('900001');
  await page.getByRole('option', { name: /900001 – Franprix démo 1/ }).click();
  await expect(page.getByRole('list', { name: 'Matériels' })).toContainText('n° SN-0001');
});

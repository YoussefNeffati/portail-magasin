import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD } from './support/env';

// Compte magasin fictif du seed : Franprix démo 1, qui a un DUERP de démonstration.
const STORE = '900001';

async function loginStore(page: Page) {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(STORE);
  await page.getByLabel('Mot de passe', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
}

/** Audit axe : aucune violation « grave » ou « critique » (WCAG 2.1 A et AA). */
async function expectAccessible(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const blocking = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id} (${String(violation.nodes.length)}) : ${violation.help}`);
  expect(blocking, label).toEqual([]);
}

test('accueil, contenus, recherche et documents depuis un compte magasin', async ({
  page,
  isMobile,
}) => {
  // Barre latérale sur ordinateur, barre d'onglets du bas sur téléphone : mêmes libellés.
  const nav = page.getByRole('navigation', {
    name: isMobile ? 'Navigation rapide' : 'Navigation principale',
  });
  await loginStore(page);
  await expect(page.getByRole('heading', { name: 'Actions rapides' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Demande d’intervention technique/ })).toBeVisible();

  // Contenu de démonstration : rendu Markdown, puis « consultés récemment » sur l'accueil.
  await nav.getByRole('link', { name: 'Documents', exact: true }).click();
  await page.getByRole('link', { name: '[DÉMO] Bienvenue sur le portail' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: '[DÉMO] Bienvenue sur le portail' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Contacts' }).last()).toHaveAttribute(
    'href',
    '/contacts-utiles',
  );
  await nav.getByRole('link', { name: 'Accueil', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Consultés récemment' })
      .getByRole('link', { name: '[DÉMO] Bienvenue sur le portail' }),
  ).toBeVisible();

  // Recherche globale au clavier.
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('searchbox', { name: 'Rechercher dans le portail' })).toBeFocused();
  await page.keyboard.type('Bienvenue');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Procédures et fiches' })).toBeVisible();

  // DUERP du magasin : lien temporaire signé.
  await nav.getByRole('link', { name: 'Documents', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Ressources' })
    .getByRole('link', { name: 'Documents', exact: true })
    .click();
  const download = page.waitForResponse((response) => response.url().includes('/download?'));
  await page.getByRole('button', { name: /Ouvrir le DUERP/ }).click();
  const response = await download;
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/pdf');
});

test('accessibilité : audit axe des écrans principaux', async ({ page }) => {
  await page.goto('/connexion');
  await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
  await expectAccessible(page, 'connexion');

  await loginStore(page);
  const screens: [string, string | RegExp][] = [
    ['/', /que souhaitez-vous faire/],
    ['/contenus', 'Procédures et fiches'],
    ['/contenus/GENERAL/demo-bienvenue', '[DÉMO] Bienvenue sur le portail'],
    ['/documentation', 'Documents'],
    ['/formations', 'Formations et recrutement'],
    ['/contacts-utiles', 'Contacts utiles'],
    ['/calendrier', 'Calendrier'],
    ['/tableau-de-bord', 'Tableau de bord'],
    ['/recherche?q=demo', 'Recherche : « demo »'],
    ['/interventions', 'Demandes d’intervention'],
    ['/mes-suivis', 'Suivi'],
  ];
  for (const [path, title] of screens) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expectAccessible(page, path);
  }
});

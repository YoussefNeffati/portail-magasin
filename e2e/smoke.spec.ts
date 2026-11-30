import { expect, test } from '@playwright/test';

test('l’API répond sur /health', async ({ request }) => {
  const response = await request.get('/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

test('le portail est servi par l’API, en français, sans erreur CSP, et demande une connexion', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('401')) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  const response = await page.goto('/');
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page).toHaveTitle('Portail magasin');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest/);
  expect(errors).toEqual([]);
});

test('une adresse profonde est servie par le repli vers l’application', async ({ page }) => {
  await page.goto('/mot-de-passe-oublie');
  await expect(page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' })).toBeVisible();
});

test('une connexion incorrecte affiche un message en français', async ({ page }) => {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill('inconnu@example.test');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mauvais mot de passe fictif');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('alert')).toContainText('Identifiant ou mot de passe incorrect.');
});

test('le thème sombre s’active au clavier', async ({ page }) => {
  await page.goto('/connexion');
  await page.getByRole('button', { name: 'Passer au thème sombre' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

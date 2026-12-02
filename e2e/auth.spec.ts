import { expect, test, type Page } from '@playwright/test';
import { E2E_PASSWORD } from './support/env';
import { lastLinkSentTo } from './support/mailbox';
import { totp } from './support/totp';

// Comptes fictifs créés par seed:demo (voir e2e/global-setup.ts).
const ADMIN = 'admin@example.test';
const MR = 'mr.nord@example.test';
// Compte magasin fictif du seed et l'adresse de son magasin.
const STORE = '900101';
const STORE_EMAIL = 'magasin.900101@example.test';

test.describe.configure({ mode: 'serial' });

async function login(page: Page, identifier: string, password: string) {
  await page.goto('/connexion');
  await page.getByLabel('Identifiant').fill(identifier);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();
}

let manualKey = '';

test('connexion sans double authentification imposée, activation facultative, puis code demandé', async ({
  page,
}) => {
  // Décision de la DSI : aucune double authentification imposée, même à l'administrateur.
  await login(page, ADMIN, E2E_PASSWORD);
  await expect(
    page.getByRole('heading', { level: 1, name: /que souhaitez-vous faire/ }),
  ).toBeVisible();
  // Elle reste proposée depuis « Mon compte ».
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Mon accès' })
    .click();
  await expect(page.getByText('Recommandée.')).toBeVisible();
  await page.getByRole('link', { name: 'Activer' }).click();
  await expect(
    page.getByRole('heading', { name: 'Activer la double authentification' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Afficher le QR code' }).click();
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await page.getByText('Impossible de scanner ? Saisir la clé à la main').click();
  manualKey = (await page.locator('.manual-key').textContent()) ?? '';
  expect(manualKey).toMatch(/^[A-Z2-7]{32}$/);
  await page.getByLabel('Code à 6 chiffres').fill(totp(manualKey));
  await page.getByRole('button', { name: 'Activer' }).click();
  await expect(
    page.getByRole('heading', { name: 'Double authentification activée' }),
  ).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Vos codes de secours :' }).getByRole('listitem'),
  ).toHaveCount(10);
  await page.getByRole('link', { name: 'Continuer' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: /que souhaitez-vous faire/ }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Mon accès' })
    .click();
  await expect(
    page.getByRole('navigation', { name: 'Mon accès' }).getByRole('link', { name: 'Comptes' }),
  ).toBeVisible();

  await logout(page);
  // Sans session, une page protégée renvoie à la connexion.
  await page.goto('/admin/utilisateurs');
  await expect(page.getByRole('heading', { level: 1, name: 'Connexion' })).toBeVisible();

  // Connexion suivante : mot de passe puis code (pas suivant : jamais encore utilisé).
  await login(page, ADMIN, E2E_PASSWORD);
  await expect(page.getByRole('heading', { name: 'Code de vérification' })).toBeVisible();
  await page.getByLabel('Code à 6 chiffres').fill('000000');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByRole('alert')).toContainText('Code incorrect.');
  await page.getByLabel('Code à 6 chiffres').fill(totp(manualKey, 1));
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: /que souhaitez-vous faire/ }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Mon accès' })
    .click();
  await page
    .getByRole('navigation', { name: 'Mon accès' })
    .getByRole('link', { name: 'Journal' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Journal d’audit' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Entrées du journal' })).toContainText(
    'auth.mfa.verify',
  );
  await logout(page);
});

test('réinitialisation du mot de passe par lien à usage unique', async ({ page }) => {
  await page.goto('/connexion');
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  await page.getByLabel('Adresse e-mail ou Gescode').fill(MR);
  await page.getByRole('button', { name: 'Recevoir un lien' }).click();
  await expect(page.getByRole('status')).toContainText('Si un compte correspond à cet identifiant');

  const link = await lastLinkSentTo(MR);
  await page.goto(link);
  await expect(
    page.getByRole('heading', { name: 'Choisir un nouveau mot de passe' }),
  ).toBeVisible();
  // Le jeton est retiré de la barre d'adresse dès la lecture.
  expect(page.url()).not.toContain('jeton=');
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('azerty123456');
  await page.getByLabel('Confirmer le mot de passe').fill('azerty123456');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toContainText('trop courant');
  const newPassword = 'nouvelle phrase de passe e2e';
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirmer le mot de passe').fill(newPassword);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status')).toContainText('Votre mot de passe est modifié');

  // Le lien ne sert qu'une fois (page vide d'abord : seul le fragment changerait sinon).
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill('encore une autre phrase');
  await page.getByLabel('Confirmer le mot de passe').fill('encore une autre phrase');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toContainText('n’est plus valide');

  await login(page, MR, E2E_PASSWORD);
  await expect(page.getByRole('alert')).toContainText('Identifiant ou mot de passe incorrect.');
  await login(page, MR, newPassword);
  await expect(
    page.getByRole('heading', { level: 1, name: /que souhaitez-vous faire/ }),
  ).toBeVisible();
  await logout(page);
});

test('compte magasin : mot de passe oublié avec le Gescode, lien reçu à l’adresse du magasin', async ({
  page,
}) => {
  await page.goto('/connexion');
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  await page.getByLabel('Adresse e-mail ou Gescode').fill(STORE);
  await page.getByRole('button', { name: 'Recevoir un lien' }).click();
  await expect(page.getByRole('status')).toContainText('Si un compte correspond à cet identifiant');

  // Le lien ouvre la page de choix du mot de passe (le changement complet est couvert par les
  // tests d'intégration ; ici, le mot de passe du magasin de démonstration reste inchangé, les
  // autres parcours l'utilisent en parallèle).
  await page.goto(await lastLinkSentTo(STORE_EMAIL));
  await expect(
    page.getByRole('heading', { name: 'Choisir un nouveau mot de passe' }),
  ).toBeVisible();
});

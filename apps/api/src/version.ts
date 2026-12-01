/**
 * Version livrée : commit abrégé injecté à la construction (scripts/build.mjs), « local » en
 * développement. Visible des seuls utilisateurs connectés (pied de page) : les sondes publiques
 * /health et /ready ne la révèlent pas.
 */
export const APP_VERSION = process.env.APP_BUILD_VERSION ?? 'local';

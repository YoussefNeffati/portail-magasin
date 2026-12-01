-- Rôle PostgreSQL de l'identité managée de l'application (à exécuter une fois par environnement,
-- par l'administrateur Entra ID du serveur, via infra/scripts/deployer.sh).
-- Variables psql : :identite (nom de l'identité managée, ex. portail-dev-id).
--
-- 1. Sur la base « postgres » : créer le rôle rattaché à l'identité Entra ID (sans mot de passe).
--    SELECT * FROM pgaadauth_create_principal(:'identite', false, false);
-- 2. Sur la base « portail » : l'application exécute ses migrations, elle possède le schéma.
\connect portail
SELECT format('ALTER SCHEMA public OWNER TO %I', :'identite') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE portail TO %I', :'identite') \gexec
-- Aucun autre droit : pas de superutilisateur, pas d'accès aux autres bases.

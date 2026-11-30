import { verifyAgainstDummy, verifySecret } from '../../auth/passwords.js';
import { normalizeStoreAccessCode } from '../../auth/store-codes.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
import type { AuthenticationResult, AuthProvider, Credentials } from './auth-provider.js';

/**
 * Authentification locale (décision A5) : e-mail + mot de passe pour les personnes, Gescode + code
 * d'accès pour les comptes magasin. Vérification Argon2id côté serveur uniquement ; un compte
 * inconnu, inactif ou non activé coûte le même temps qu'un compte réel et répond pareil.
 */
export class LocalAuthProvider implements AuthProvider {
  readonly name = 'local';

  constructor(private readonly prisma: PrismaClient) {}

  async authenticate(credentials: Credentials): Promise<AuthenticationResult> {
    const [login, secret, kind] =
      credentials.kind === 'password'
        ? [credentials.email.trim().toLowerCase(), credentials.password, 'PERSON' as const]
        : [
            credentials.gescode.trim(),
            normalizeStoreAccessCode(credentials.accessCode),
            'STORE_ACCOUNT' as const,
          ];

    const user = await this.prisma.user.findUnique({
      where: { login },
      select: { id: true, kind: true, isActive: true, passwordHash: true },
    });
    if (!user?.passwordHash || !user.isActive || user.kind !== kind) {
      await verifyAgainstDummy(secret);
      return { ok: false, reason: 'invalid-credentials' };
    }
    return (await verifySecret(user.passwordHash, secret))
      ? { ok: true, userId: user.id }
      : { ok: false, reason: 'invalid-credentials' };
  }
}

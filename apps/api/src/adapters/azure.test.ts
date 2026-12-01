import { Readable } from 'node:stream';
import type { AccessToken, TokenCredential } from '@azure/identity';
import type { ContainerClient } from '@azure/storage-blob';
import { describe, expect, it, vi } from 'vitest';
import { POSTGRES_TOKEN_SCOPE, postgresTokenProvider } from './azure-credential.js';
import { GraphMailProvider, MailSenderNotAllowedError } from './mail/graph-mail-provider.js';
import { BlobFileStorage } from './storage/blob-file-storage.js';
import { FileNotFoundError, InvalidStorageKeyError } from './storage/file-storage.js';

function credential(expiresInMs = 3_600_000) {
  const getToken = vi.fn((scope: string | string[]): Promise<AccessToken> =>
    Promise.resolve({
      token: `jeton-${String(scope)}-${String(getToken.mock.calls.length)}`,
      expiresOnTimestamp: Date.now() + expiresInMs,
    }),
  );
  return { getToken, source: { getToken } as unknown as TokenCredential };
}

describe('Blob (identité managée, conteneur privé)', () => {
  function fakeContainer() {
    const blobs = new Map<string, { content: Buffer; contentType: string }>();
    const client = {
      getBlockBlobClient: (name: string) => ({
        uploadData: (
          content: Buffer,
          options: { blobHTTPHeaders: { blobContentType: string } },
        ) => {
          blobs.set(name, { content, contentType: options.blobHTTPHeaders.blobContentType });
          return Promise.resolve({});
        },
        download: () => {
          const blob = blobs.get(name);
          if (!blob)
            return Promise.reject(Object.assign(new Error('BlobNotFound'), { statusCode: 404 }));
          return Promise.resolve({
            readableStreamBody: Readable.from(blob.content),
            contentType: blob.contentType,
            contentLength: blob.content.length,
          });
        },
        exists: () => Promise.resolve(blobs.has(name)),
        deleteIfExists: () => Promise.resolve({ succeeded: blobs.delete(name) }),
      }),
    };
    return { blobs, client: client as unknown as ContainerClient };
  }

  it('écrit, relit, teste et supprime un fichier', async () => {
    const { client, blobs } = fakeContainer();
    const storage = new BlobFileStorage(client);
    await storage.put('documents/2026/12/abc', Buffer.from('%PDF-fictif'), 'application/pdf');
    expect(blobs.has('documents/2026/12/abc')).toBe(true);
    const file = await storage.get('documents/2026/12/abc');
    expect(file.contentType).toBe('application/pdf');
    const chunks: Buffer[] = [];
    for await (const chunk of file.stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('%PDF-fictif');
    expect(await storage.exists('documents/2026/12/abc')).toBe(true);
    await storage.delete('documents/2026/12/abc');
    expect(await storage.exists('documents/2026/12/abc')).toBe(false);
  });

  it('traduit l’absence en FileNotFoundError et refuse une clé dangereuse', async () => {
    const storage = new BlobFileStorage(fakeContainer().client);
    await expect(storage.get('documents/inconnu')).rejects.toBeInstanceOf(FileNotFoundError);
    await expect(storage.put('../evasion', Buffer.alloc(1), 'image/png')).rejects.toBeInstanceOf(
      InvalidStorageKeyError,
    );
  });
});

describe('Microsoft Graph', () => {
  const message = {
    sender: 'noreply' as const,
    to: ['destinataire@example.test'],
    subject: 'Sujet fictif',
    text: 'Corps fictif',
    attachments: [
      { fileName: 'piece.pdf', contentType: 'application/pdf', content: Buffer.from('x') },
    ],
  };

  it('envoie depuis une boîte autorisée avec le jeton de l’identité managée', async () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response(null, { status: 202 })));
    const provider = new GraphMailProvider({
      credential: credential().source,
      defaultSender: 'portail@example.test',
      allowedSenders: ['portail@example.test'],
      fetch: fetcher,
    });
    await provider.send(message);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graph.microsoft.com/v1.0/users/portail%40example.test/sendMail');
    expect((init.headers as Record<string, string>).authorization).toMatch(/^Bearer jeton-/);
    const body = JSON.parse(init.body as string) as {
      message: { body: { contentType: string }; attachments: { contentBytes: string }[] };
      saveToSentItems: boolean;
    };
    expect(body.message.body.contentType).toBe('Text');
    expect(body.message.attachments[0]?.contentBytes).toBe(Buffer.from('x').toString('base64'));
    expect(body.saveToSentItems).toBe(false);
  });

  it('refuse une boîte non autorisée, sans appel réseau', async () => {
    const fetcher = vi.fn();
    const provider = new GraphMailProvider({
      credential: credential().source,
      defaultSender: 'portail@example.test',
      allowedSenders: ['portail@example.test'],
      fetch: fetcher,
    });
    await expect(
      provider.send({ ...message, from: 'direction@example.test' }),
    ).rejects.toBeInstanceOf(MailSenderNotAllowedError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('remonte un refus de Graph sans recopier les destinataires', async () => {
    const provider = new GraphMailProvider({
      credential: credential().source,
      defaultSender: 'portail@example.test',
      allowedSenders: ['portail@example.test'],
      fetch: () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'ErrorAccessDenied' } }), { status: 403 }),
        ),
    });
    await expect(provider.send(message)).rejects.toThrow(/HTTP 403 ErrorAccessDenied/);
    await expect(provider.send(message)).rejects.not.toThrow(/destinataire@example\.test/);
  });
});

describe('PostgreSQL par identité managée', () => {
  it('demande un jeton Entra ID et le réutilise tant qu’il est valide', async () => {
    const { getToken, source } = credential();
    const password = postgresTokenProvider(source);
    const first = await password();
    expect(await password()).toBe(first);
    expect(getToken).toHaveBeenCalledOnce();
    expect(getToken).toHaveBeenCalledWith(POSTGRES_TOKEN_SCOPE);
  });

  it('renouvelle le jeton cinq minutes avant son expiration', async () => {
    const { getToken, source } = credential(2 * 60_000);
    const password = postgresTokenProvider(source);
    await password();
    await password();
    expect(getToken).toHaveBeenCalledTimes(2);
  });
});

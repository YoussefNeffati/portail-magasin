import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './test/helpers.js';

let dist: string;
let app: FastifyInstance;

beforeAll(async () => {
  dist = await mkdtemp(join(tmpdir(), 'portail-web-'));
  await mkdir(join(dist, 'assets'));
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Portail magasin</title>');
  await writeFile(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
  await writeFile(join(dist, 'sw.js'), '// service worker');
  app = await testApp({ webDistPath: dist });
});

afterAll(async () => {
  await app.close();
  await rm(dist, { recursive: true, force: true });
});

describe('front servi par l’API (une seule origine)', () => {
  it('sert index.html pour une navigation vers une page du front', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/connexion',
      headers: { accept: 'text/html' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.body).toContain('Portail magasin');
  });

  it('sert index.html à la racine', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/',
      headers: { accept: 'text/html' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.body).toContain('Portail magasin');
  });

  it('met en cache longue durée les fichiers hachés', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('ne met pas en cache le service worker', async () => {
    const response = await app.inject({ method: 'GET', url: '/sw.js' });
    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('garde les réponses JSON pour l’API', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/inconnu',
      headers: { accept: 'text/html' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.headers['content-type']).toContain('application/json');
  });

  it('renvoie 404 pour un fichier statique absent', async () => {
    const response = await app.inject({ method: 'GET', url: '/assets/absent.js' });
    expect(response.statusCode).toBe(404);
  });

  it('continue de répondre sur /health', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.json()).toEqual({ status: 'ok' });
  });
});

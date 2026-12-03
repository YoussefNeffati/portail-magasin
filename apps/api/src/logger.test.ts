import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { baseLoggerOptions } from './logger.js';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      done();
    },
  });
  return { logger: pino(baseLoggerOptions(), sink), lines };
}

describe('journal des erreurs', () => {
  it('erreur de base : code technique lisible, message masqué', () => {
    const { logger, lines } = capture();
    const error = Object.assign(new Error('Authentication failed for user alice'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P1000',
    });
    logger.error({ err: error }, 'échec');
    expect(lines[0]?.err).toEqual({
      type: 'PrismaClientKnownRequestError',
      code: '[masqué]',
      errorCode: 'P1000',
      message: '[message de la base masqué]',
    });
  });

  it('un « code » qui n’a pas la forme d’un identifiant technique reste masqué', () => {
    const { logger, lines } = capture();
    logger.error({ err: Object.assign(new Error('x'), { code: '1234 abcd' }) }, 'échec');
    const err = lines[0]?.err as Record<string, unknown>;
    expect(err.code).toBe('[masqué]');
    expect(err).not.toHaveProperty('errorCode');
  });
});

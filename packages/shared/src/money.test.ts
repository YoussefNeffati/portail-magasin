import { describe, expect, it } from 'vitest';
import { computeAuditScore, isActionOverdue, type AuditSection } from './finance.js';
import { centsToInput, formatBasisPoints, parseEurosToCents, ratioBasisPoints } from './money.js';

describe('montants en centimes entiers', () => {
  it('analyse la saisie française sans virgule flottante', () => {
    expect(parseEurosToCents('1 234,56')).toBe(123_456);
    expect(parseEurosToCents('-12.5')).toBe(-1_250);
    expect(parseEurosToCents('0,1')).toBe(10);
    expect(parseEurosToCents('3')).toBe(300);
    expect(parseEurosToCents('+7,05 €')).toBe(705);
    // 0,1 + 0,2 en flottant ne donne pas 0,3 ; ici chaque saisie reste exacte.
    expect((parseEurosToCents('0,1') ?? 0) + (parseEurosToCents('0,2') ?? 0)).toBe(30);
    expect(parseEurosToCents('1,005')).toBeUndefined();
    expect(parseEurosToCents('12,3a')).toBeUndefined();
    expect(parseEurosToCents('1e3')).toBeUndefined();
    expect(parseEurosToCents('')).toBeNull();
  });

  it('réaffiche un montant pour la saisie', () => {
    expect(centsToInput(123_456)).toBe('1234,56');
    expect(centsToInput(-5)).toBe('-0,05');
    expect(centsToInput(null)).toBe('');
  });

  it('arrondit un ratio au point de base le plus proche, la moitié vers le haut', () => {
    expect(ratioBasisPoints(2, 3)).toBe(6_667);
    expect(ratioBasisPoints(1, 3)).toBe(3_333);
    expect(ratioBasisPoints(1, 8)).toBe(1_250);
    expect(ratioBasisPoints(1, 16)).toBe(625);
    // 1/32 = 312,5 points de base → 313
    expect(ratioBasisPoints(1, 32)).toBe(313);
    expect(ratioBasisPoints(0, 0)).toBeNull();
    expect(formatBasisPoints(8_750)).toBe('87,5 %');
    expect(formatBasisPoints(9_000)).toBe('90 %');
    expect(formatBasisPoints(6_667)).toBe('66,67 %');
  });
});

const SECTIONS: AuditSection[] = [
  {
    key: 'caisse',
    title: 'Caisse',
    items: [
      {
        key: 'a',
        label: 'A',
        type: 'COMPLIANCE',
        critical: true,
        options: [],
        expected: null,
        expectedCents: null,
        toleranceCents: 0,
        help: null,
      },
      {
        key: 'b',
        label: 'B',
        type: 'YES_NO',
        critical: false,
        options: [],
        expected: 'YES',
        expectedCents: null,
        toleranceCents: 0,
        help: null,
      },
      {
        key: 'c',
        label: 'C',
        type: 'AMOUNT',
        critical: false,
        options: [],
        expected: null,
        expectedCents: 10_000,
        toleranceCents: 100,
        help: null,
      },
      {
        key: 'd',
        label: 'D',
        type: 'TEXT',
        critical: false,
        options: [],
        expected: null,
        expectedCents: null,
        toleranceCents: 0,
        help: null,
      },
      {
        key: 'e',
        label: 'E',
        type: 'COMPLIANCE',
        critical: false,
        options: [],
        expected: null,
        expectedCents: null,
        toleranceCents: 0,
        help: null,
      },
    ],
  },
];
const THRESHOLDS = { satisfactoryMinBp: 7_000, toImproveMinBp: 5_000 };
const answer = (value: string | null, amountCents: number | null = null) => ({
  value,
  amountCents,
  comment: null,
});

describe('score d’audit', () => {
  it('compte conformes / (conformes + non conformes), sans N/A ni texte', () => {
    const score = computeAuditScore(
      SECTIONS,
      {
        a: answer('COMPLIANT'),
        b: answer('YES'),
        c: answer(null, 10_050),
        d: answer('RAS'),
        e: answer('NA'),
      },
      THRESHOLDS,
    );
    expect(score).toMatchObject({
      compliant: 3,
      nonCompliant: 0,
      scoreBp: 10_000,
      level: 'SATISFACTORY',
      missing: 0,
    });
  });

  it('un item critique non conforme interdit « Satisfaisant », même à 80 %', () => {
    const score = computeAuditScore(
      SECTIONS,
      {
        a: answer('NON_COMPLIANT'),
        b: answer('YES'),
        c: answer(null, 10_000),
        d: answer(''),
        e: answer('COMPLIANT'),
      },
      THRESHOLDS,
    );
    expect(score.scoreBp).toBe(7_500);
    expect(score.criticalFailures).toEqual(['a']);
    expect(score.level).toBe('TO_IMPROVE');
  });

  it('montant hors tolérance non conforme ; réponses manquantes comptées', () => {
    const score = computeAuditScore(SECTIONS, { c: answer(null, 10_101) }, THRESHOLDS);
    expect(score).toMatchObject({
      compliant: 0,
      nonCompliant: 1,
      scoreBp: 0,
      level: 'UNSATISFACTORY',
      missing: 3,
    });
  });

  it('retard d’un plan d’action : échéance dépassée et action ouverte', () => {
    expect(isActionOverdue('2026-11-29', 'TODO', '2026-11-30')).toBe(true);
    expect(isActionOverdue('2026-11-30', 'IN_PROGRESS', '2026-11-30')).toBe(false);
    expect(isActionOverdue('2026-01-01', 'DONE', '2026-11-30')).toBe(false);
  });
});

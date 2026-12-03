import { describe, expect, it } from 'vitest';
import { cellsFor, letterName, noteName, parseNote, range, TABLES } from '../src';

describe('nomes de nota', () => {
  it('converte ida e volta', () => {
    expect(parseNote('Do4')).toBe(60);
    expect(parseNote('Sib3')).toBe(58);
    expect(parseNote('Do#4')).toBe(61);
    expect(noteName(61)).toBe('Reb4');
  });
  it('recusa nome inválido', () => expect(() => parseNote('H4')).toThrow());
  it('nome americano como na tabela impressa', () => {
    expect(letterName(70)).toBe('Bb4');
    expect(letterName(60)).toBe('C4');
  });
});

describe('tabelas', () => {
  it('trompete com 40 células (6 embocaduras), trombone com 34', () => {
    expect(TABLES.trompete).toHaveLength(40);
    expect(TABLES.trombone).toHaveLength(34);
  });

  it('trombone soa uma oitava abaixo da tabela', () => {
    // posição 2, embocadura 1 = La3 na tabela = La2 real (confirmado no áudio)
    const [c] = cellsFor(parseNote('La2'), 'trombone');
    expect(c).toMatchObject({ position: 2, embouchure: 1, alt: false });
  });

  it('trompete soa um tom abaixo da tabela', () => {
    const [c] = cellsFor(parseNote('Sib3'), 'trompete');
    expect(c).toMatchObject({ position: 1, embouchure: 1 });
  });

  it('mesma posição e embocadura soam com uma oitava de diferença', () => {
    for (const t of TABLES.trompete) {
      const b = TABLES.trombone.find((x) => x.position === t.position && x.embouchure === t.embouchure);
      if (b) expect(t.concert - b.concert).toBe(12);
    }
  });

  it('marca as células cinzas como alternativas', () => {
    const fa = cellsFor(parseNote('Fa3'), 'trombone');
    expect(fa.map((c) => [c.position, c.embouchure, c.alt])).toEqual([
      [1, 2, false],
      [6, 3, true],
    ]);
  });

  it('extensão do trombone vai de Mi2 a Fa4 (som real)', () => {
    const r = range('trombone');
    expect(noteName(r.low)).toBe('Mi2');
    expect(noteName(r.high)).toBe('Fa4');
  });
});

/**
 * Conferência com a tabela oficial da fanfarra ("Tablatura Bocas Malditas", CWB 2026,
 * última página do Caderno Bone/Tuba). Copiada em notação americana, como no papel.
 * Linha = embocadura (prateleira) 1–6; coluna = posição 1–7. "*" = célula cinza.
 */
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const us = (n: string) => {
  const m = /^([A-G])(b?)(\d)$/.exec(n)!;
  return (Number(m[3]) + 1) * 12 + LETTER[m[1]!]! - (m[2] ? 1 : 0);
};
const OFFICIAL = {
  trompete: [
    ['C4', 'B3', 'Bb3', 'A3', 'Ab3', 'G3', 'Gb3'],
    ['G4', 'Gb4', 'F4', 'E4', 'Eb4', 'D4', 'Db4'],
    ['C5', 'B4', 'Bb4', 'A4', 'Ab4', '*G4', '*Gb4'],
    ['E5', 'Eb5', 'D5', 'Db5', '*C5', '*B4', '*Bb4'],
    ['G5', 'Gb5', 'F5', '*E5', '*Eb5', '*D5', '*Db5'],
    ['*C6', '*B5', '*Bb5', '*A5', '*Ab5', null, null],
  ],
  trombone: [
    ['Bb3', 'A3', 'Ab3', 'G3', 'Gb3', 'F3', 'E3'],
    ['F4', 'E4', 'Eb4', 'D4', 'Db4', 'C4', 'B3'],
    ['Bb4', 'A4', 'Ab4', 'G4', 'Gb4', '*F4', '*E4'],
    ['D5', 'Db5', 'C5', 'B4', '*Bb4', '*A4', '*Ab4'],
    // 7ª posição na 5ª prateleira: o papel traz "Ab4" por engano; fica vazia (na 7ª só se usam as duas mais graves)
    ['F5', 'E5', 'Eb5', '*D5', '*Db5', '*C5', null],
  ],
} as const;

describe('tabela oficial da fanfarra', () => {
  for (const inst of ['trompete', 'trombone'] as const) {
    it(`${inst}: cada célula bate com o papel (nota escrita e cinza)`, () => {
      const expected = OFFICIAL[inst].flatMap((row, e) =>
        row.flatMap((n, p) => (n ? [{ position: p + 1, embouchure: e + 1, written: us(n.replace('*', '')), alt: n.startsWith('*') }] : [])),
      );
      const actual = TABLES[inst].map(({ position, embouchure, written, alt }) => ({ position, embouchure, written, alt }));
      const key = (c: { position: number; embouchure: number }) => c.embouchure * 10 + c.position;
      expect(actual.sort((a, b) => key(a) - key(b))).toEqual(expected.sort((a, b) => key(a) - key(b)));
    });
  }

  it('trompete: pistos de cada posição', async () => {
    const { VALVES, maxEmbouchure } = await import('../src');
    expect(Object.values(VALVES)).toEqual(['000', '020', '100', '120', '023', '103', '123']);
    expect(maxEmbouchure('trompete')).toBe(6);
    expect(maxEmbouchure('trombone')).toBe(5);
  });
});

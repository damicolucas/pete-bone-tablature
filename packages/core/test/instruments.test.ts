import { describe, expect, it } from 'vitest';
import { cellsFor, noteName, parseNote, range, TABLES } from '../src';

describe('nomes de nota', () => {
  it('converte ida e volta', () => {
    expect(parseNote('Do4')).toBe(60);
    expect(parseNote('Sib3')).toBe(58);
    expect(parseNote('Do#4')).toBe(61);
    expect(noteName(61)).toBe('Reb4');
  });
  it('recusa nome inválido', () => expect(() => parseNote('H4')).toThrow());
});

describe('tabelas', () => {
  it('têm 34 células cada (7×5 menos a vazia)', () => {
    expect(TABLES.trompete).toHaveLength(34);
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

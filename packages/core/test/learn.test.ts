import { describe, expect, it } from 'vitest';
import { cellAt, positionQuestion } from '../src';

/** Gerador previsível para o teste. */
const seq = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe('quiz de posições', () => {
  it('sempre traz a resposta certa entre 4 opções diferentes, sem notas repetidas', () => {
    for (const inst of ['trombone', 'trompete'] as const) {
      const rnd = seq(7);
      for (let i = 0; i < 200; i++) {
        const q = positionQuestion(inst, rnd);
        expect(q.choices).toHaveLength(4);
        expect(q.choices.some((c) => c.position === q.answer.position && c.embouchure === q.answer.embouchure)).toBe(true);
        expect(new Set(q.choices.map((c) => `${c.position}-${c.embouchure}`)).size).toBe(4);
        const sounds = q.choices.map((c) => cellAt(c, inst)!.concert);
        expect(new Set(sounds).size).toBe(4);
        expect(q.answer.alt).toBe(false);
      }
    }
  });

  it('dá para treinar só as embocaduras mais fáceis', () => {
    const rnd = seq(3);
    for (let i = 0; i < 50; i++) {
      const q = positionQuestion('trombone', rnd, 2);
      expect(q.answer.embouchure).toBeLessThanOrEqual(2);
      expect(q.choices.every((c) => c.embouchure <= 2)).toBe(true);
    }
  });
});

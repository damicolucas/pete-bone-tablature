import { describe, expect, it } from 'vitest';
import { splitBySections, validateBars, type Arrangement } from '../src';
import { tiny } from './helpers';

/** "Medley": seção 1 em 4/4 a 130, seção 2 em 6/8 a 120 (a fórmula e o andamento mudam no 1º compasso da 2ª). */
function medley(): Arrangement {
  const t = tiny({ tempoBpm: 130 });
  t.sections = [
    { id: 'g', name: 'Gulag Orkestar', bars: [{ id: 'g1' }, { id: 'g2' }] },
    { id: 'e', name: 'Elephant Gun', bars: [{ id: 'e1', meter: { beats: 6, unit: 8 }, tempoBpm: 120 }, { id: 'e2' }] },
  ];
  t.form = ['g', 'e', 'e'];
  t.voices[0]!.notes = [
    { id: 'a', bar: 'g1', start: 0, dur: 480, pitch: 64 },
    { id: 'b', bar: 'e2', start: 0, dur: 720, pitch: 70 },
  ];
  return t;
}

describe('dividir em músicas', () => {
  const [g, e] = splitBySections(medley());

  it('uma música por seção, com o nome da seção', () => {
    expect([g!.title, e!.title]).toEqual(['Gulag Orkestar', 'Elephant Gun']);
    expect(g!.id).not.toBe(e!.id);
  });

  it('cada uma começa com a fórmula e o andamento em vigor', () => {
    expect([g!.meter, g!.tempoBpm]).toEqual([{ beats: 4, unit: 4 }, 130]);
    expect([e!.meter, e!.tempoBpm]).toEqual([{ beats: 6, unit: 8 }, 120]);
  });

  it('leva só as notas da seção e as repetições dela', () => {
    expect(g!.voices[0]!.notes.map((n) => n.id)).toEqual(['a']);
    expect(e!.voices[0]!.notes.map((n) => n.id)).toEqual(['b']);
    expect(e!.form).toHaveLength(2);
  });

  it('as músicas novas são válidas', () => {
    expect(validateBars(g!)).toEqual([]);
    expect(validateBars(e!)).toEqual([]);
  });
});

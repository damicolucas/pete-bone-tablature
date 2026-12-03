import { describe, expect, it } from 'vitest';
import { entryPoint, parseCount, updateInfo } from '../src';
import { loadTurma, tiny } from './helpers';

describe('entrada e contagem', () => {
  it('lê a contagem escrita de vários jeitos', () => {
    expect(parseCount('1, 2, 3, 4')).toEqual(['1', '2', '3', '4']);
    expect(parseCount('3 4')).toEqual(['3', '4']);
    expect(parseCount('um dois  três')).toEqual(['um', 'dois', 'três']);
    expect(parseCount('')).toEqual([]);
  });

  it('sem anacruse: entra no 1, contagem padrão de um compasso', () => {
    const t = tiny({ meter: { beats: 3, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'a1' }];
    t.voices[0]!.notes = [{ id: 'n', bar: 'a1', start: 0, dur: 480, pitch: 60 }];
    const e = entryPoint(t);
    expect(e.count).toEqual(['1', '2', '3']);
    expect(e.lead).toBe(0);
    expect(e.text).toContain('no 1');
  });

  it('anacruse de colcheia: contratempo da última palavra da contagem', () => {
    const t = tiny({ meter: { beats: 4, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'p', pickup: true, length: 240 }, { id: 'a1' }];
    t.voices[0]!.notes = [{ id: 'n', bar: 'p', start: 0, dur: 240, pitch: 60 }];
    const e = entryPoint(updateInfo(t, { countIn: ['3', '4'] }));
    expect(e.lead).toBe(240);
    expect(e.onBeat).toBe(false);
    expect(e.text).toBe('Entra no contratempo do “4” da contagem.');
  });

  it('Turma do Funil: a anacruse da intro entra na cabeça do último tempo da contagem', () => {
    const e = entryPoint(loadTurma());
    expect(e.onBeat).toBe(true);
    expect(e.lead).toBe(480);
    expect(e.text).toBe(`Entra na cabeça do “${e.count.at(-1)}” da contagem.`);
  });

  it('a contagem é salva e removida pelo editor', () => {
    const t = tiny();
    expect(updateInfo(t, { countIn: ['1', '2'] }).countIn).toEqual(['1', '2']);
    expect(updateInfo(updateInfo(t, { countIn: ['1'] }), { countIn: [] }).countIn).toBeUndefined();
  });
});

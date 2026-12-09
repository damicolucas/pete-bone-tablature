import { describe, expect, it } from 'vitest';
import { createArrangement, expandForm, mainMeter, pulses, resolveBars, ticksPerBar, validateBars } from '../src';
import { tiny } from './helpers';

describe('fórmula de compasso', () => {
  it.each([
    [{ beats: 2, unit: 4 }, 960, 2, 480],
    [{ beats: 3, unit: 4 }, 1440, 3, 480],
    [{ beats: 4, unit: 4 }, 1920, 4, 480],
    [{ beats: 6, unit: 8 }, 1440, 2, 720],
  ] as const)('%o', (m, len, count, pulse) => {
    expect(ticksPerBar(m)).toBe(len);
    expect(pulses(m)).toEqual({ count, ticks: pulse });
  });

  it('cada compasso herda a fórmula do anterior até mudar', () => {
    const bars = resolveBars(tiny());
    expect([...bars.values()].map((b) => `${b.label} ${b.meter.beats}/${b.meter.unit} ${b.meterChanged ? '*' : ''}`.trim())).toEqual([
      'A1 4/4 *',
      'A2 4/4',
      'A3 3/4 *',
      'A4 3/4',
    ]);
  });

  it('a linha do tempo soma compassos de tamanhos diferentes', () => {
    const p = expandForm(tiny());
    expect(p.map((b) => b.start)).toEqual([0, 1920, 3840, 5280]);
  });

  it('ao trocar a fórmula, notas que não cabem são apontadas (não apagadas)', () => {
    // nota no 4º tempo de A3, que agora é 3/4
    const arr = tiny();
    arr.voices[0]!.notes.push({ id: 'x', bar: 'a3', start: 1440, dur: 480, pitch: 60 });
    const issues = validateBars(arr);
    expect(issues.map((i) => [i.code, i.label])).toEqual([['start-outside-bar', 'A3']]);
    expect(arr.voices[0]!.notes).toHaveLength(1);
  });

  it('acusa duas notas ao mesmo tempo, inclusive por ligadura', () => {
    const arr = tiny();
    arr.voices[0]!.notes.push({ id: 'a', bar: 'a1', start: 960, dur: 1920, pitch: 60 }, { id: 'b', bar: 'a2', start: 0, dur: 480, pitch: 62 });
    expect(validateBars(arr).map((i) => [i.code, i.noteId])).toEqual([['overlap', 'b']]);
  });
});

describe('fórmula da música para listas', () => {
  it('vale a dos compassos, não a do ponto de partida do arranjo', () => {
    const a = createArrangement({ title: 't', meter: { beats: 2, unit: 4 }, tempoBpm: 100, instrument: 'trombone', bars: 3 });
    const s = a.sections[0]!;
    s.bars[0]!.meter = { beats: 4, unit: 4 };
    s.bars[0]!.tempoBpm = 132;
    expect(mainMeter(a)).toEqual({ meter: { beats: 4, unit: 4 }, tempoBpm: 132 });
  });
});

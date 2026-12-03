import { describe, expect, it } from 'vitest';
import { resolveBars, splitDuration, staffKey, toStaff, type StaffToken } from '../src';
import { loadTurma, tiny } from './helpers';

const TICKS: Record<string, number> = { w: 1920, h: 960, q: 480, '8': 240, '16': 120, '32': 60 };
const len = (t: StaffToken) => (TICKS[t.duration]! * (t.dots ? 1.5 : 1) * (t.tuplet ? 2 : 3)) / 3;
const show = (ts: StaffToken[]) => ts.map((t) => `${t.rest ? 'r' : t.key}:${t.duration}${t.dots ? '.' : ''}${t.tie ? '~' : ''}${t.tuplet ? '³' : ''}`).join(' ');

describe('partitura', () => {
  it('nomes no formato do VexFlow, sempre com bemol', () => {
    expect(staffKey(46).key).toBe('bb/2');
    expect(staffKey(60).key).toBe('c/4');
    expect(staffKey(61).key).toBe('db/4');
  });

  it('quebra durações em figuras alinhadas ao tempo', () => {
    expect(splitDuration(0, 720).map((p) => p.duration + (p.dots ? '.' : ''))).toEqual(['q.']);
    // começando no contratempo: colcheia + semínima, para mostrar o tempo
    expect(splitDuration(240, 960).map((p) => p.duration + (p.dots ? '.' : ''))).toEqual(['8', 'q']);
    // 6/8: semínima pontuada no 2º tempo
    expect(splitDuration(720, 1440, 720).map((p) => p.duration + (p.dots ? '.' : ''))).toEqual(['q.']);
  });

  it('Turma do Funil: todo compasso fecha e o trombone fica em clave de fá', () => {
    const arr = loadTurma();
    const staff = toStaff(arr, 'trombone-1');
    expect(staff.clef).toBe('bass');
    const bars = [...resolveBars(arr).values()];
    expect(staff.bars).toHaveLength(bars.length);
    staff.bars.forEach((b, i) => expect(b.tokens.reduce((s, t) => s + len(t), 0), b.label).toBe(bars[i]!.length));
    expect(staff.bars[0]!.meter).toBe('6/4');
    expect(staff.bars.filter((b) => b.meter).map((b) => b.meter)).toEqual(['6/4', '2/4']);
    const notes = new Set(staff.bars.flatMap((b) => b.tokens.filter((t) => t.noteId).map((t) => t.noteId)));
    expect(notes.size).toBe(arr.voices[0]!.notes.length);
  });

  it('nota que passa do compasso vira ligadura no seguinte; acidente só uma vez por compasso', () => {
    const t = tiny({ meter: { beats: 2, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'a1' }, { id: 'a2' }];
    t.voices[0]!.notes = [
      { id: 'n1', bar: 'a1', start: 0, dur: 240, pitch: 58 },
      { id: 'n2', bar: 'a1', start: 240, dur: 240, pitch: 58 },
      { id: 'n3', bar: 'a1', start: 480, dur: 960, pitch: 60 },
    ];
    const s = toStaff(t, 'v');
    // trompete: escrito um tom acima (Sib3 soa → Do4 escrito)
    expect(show(s.bars[0]!.tokens)).toBe('c/4:8 c/4:8 d/4:q~');
    expect(show(s.bars[1]!.tokens)).toBe('d/4:q r:q');
    const u = tiny({ meter: { beats: 2, unit: 4 } });
    u.sections[0]!.bars = [{ id: 'a1' }];
    u.voices[0]!.notes = [
      { id: 'n1', bar: 'a1', start: 0, dur: 240, pitch: 61 },
      { id: 'n2', bar: 'a1', start: 240, dur: 240, pitch: 61 },
      { id: 'n3', bar: 'a1', start: 480, dur: 480, pitch: 62 },
    ];
    expect(toStaff(u, 'v').bars[0]!.tokens.map((x) => x.accidental ?? '-').join('')).toBe('b-n');
  });

  it('tercina de colcheias', () => {
    const t = tiny({ meter: { beats: 2, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'a1' }];
    t.voices[0]!.notes = [0, 160, 320].map((start, i) => ({ id: `n${i}`, bar: 'a1', start, dur: 160, pitch: 60 }));
    const s = toStaff(t, 'v').bars[0]!.tokens;
    expect(show(s)).toBe('d/4:8³ d/4:8³ d/4:8³ r:q');
    expect(new Set(s.slice(0, 3).map((x) => x.tuplet)).size).toBe(1);
  });
});

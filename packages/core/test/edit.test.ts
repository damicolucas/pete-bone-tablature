import { describe, expect, it } from 'vitest';
import {
  addEndings,
  addSection,
  allBars,
  clearLines,
  createArrangement,
  deleteBar,
  duplicateBar,
  expandForm,
  insertBars,
  layoutCard,
  noteName,
  parseNote,
  pitchFor,
  putNote,
  removeEndings,
  resolveBars,
  setLinePitch,
  setMeterFrom,
  validateBars,
  type CardLine,
} from '../src';

const song = () => createArrangement({ title: 'Marcha nova', meter: { beats: 2, unit: 4 }, tempoBpm: 120, instrument: 'trombone' });

describe('editor: música nova', () => {
  it('nasce com uma seção A de 4 compassos e uma voz', () => {
    const a = song();
    expect(a.sections.map((s) => [s.name, s.bars.length])).toEqual([['A', 4]]);
    expect(a.voices.map((v) => [v.name, v.instrument])).toEqual([['Trombone', 'trombone']]);
    expect(validateBars(a)).toEqual([]);
  });

  it('posição + embocadura viram a altura da tabela', () => {
    expect(noteName(pitchFor('trombone', { position: 4, embouchure: 2 })!)).toBe('Re3');
    expect(noteName(pitchFor('trompete', { position: 1, embouchure: 1 })!)).toBe('Sib3');
    expect(noteName(pitchFor('trompete', { position: 7, embouchure: 5 })!)).toBe('Si4'); // Ré♭5 escrito, cinza na tabela
    expect(pitchFor('trompete', { position: 6, embouchure: 6 })).toBeUndefined();
  });
});

describe('editor: notas', () => {
  it('escreve notas e substitui o que estava no mesmo tempo', () => {
    let a = song();
    const v = a.voices[0]!.id;
    const b1 = allBars(a)[0]!.id;
    a = putNote(a, { voiceId: v, barId: b1, start: 0, dur: 960, pitch: parseNote('Re3') }).arr; // mínima
    a = putNote(a, { voiceId: v, barId: b1, start: 480, dur: 480, pitch: parseNote('Fa3') }).arr; // semínima no 2º tempo
    expect(a.voices[0]!.notes.map((n) => [noteName(n.pitch), n.start, n.dur])).toEqual([
      ['Re3', 0, 480],
      ['Fa3', 480, 480],
    ]);
  });

  it('nota que passa do compasso apaga o que estava no começo do seguinte', () => {
    let a = song();
    const v = a.voices[0]!.id;
    const [b1, b2] = allBars(a);
    a = putNote(a, { voiceId: v, barId: b2!.id, start: 0, dur: 240, pitch: parseNote('Do3') }).arr;
    a = putNote(a, { voiceId: v, barId: b1!.id, start: 480, dur: 960, pitch: parseNote('Re3') }).arr;
    expect(a.voices[0]!.notes.map((n) => noteName(n.pitch))).toEqual(['Re3']);
    expect(validateBars(a)).toEqual([]);
  });

  it('linha a/b: a seção inteira ganha a 2ª linha ("2/2" onde é igual)', () => {
    let a = song();
    const v = a.voices[0]!.id;
    const b1 = allBars(a)[0]!.id;
    const r1 = putNote(a, { voiceId: v, barId: b1, start: 0, dur: 480, pitch: parseNote('La2') });
    a = putNote(r1.arr, { voiceId: v, barId: b1, start: 480, dur: 480, pitch: parseNote('Mi3') }).arr;
    a = setLinePitch(a, v, r1.id, 2, parseNote('Do3'));
    expect(a.voices[0]!.notes.map((n) => n.alternatives?.map(noteName))).toEqual([['Do3'], ['Mi3']]);
    const line = layoutCard(a, v).blocks.find((b): b is CardLine => b.kind === 'line')!;
    expect(line.items.filter((i) => i.kind === 'note').map((i) => i.kind === 'note' && i.options.length)).toEqual([2, 2]);
    expect(validateBars(a)).toEqual([]);
    a = clearLines(a, v, r1.id);
    expect(a.voices[0]!.notes.every((n) => !n.alternatives)).toBe(true);
  });
});

describe('editor: compassos', () => {
  it('insere, duplica (com notas) e apaga', () => {
    let a = song();
    const v = a.voices[0]!.id;
    const b1 = allBars(a)[0]!.id;
    a = putNote(a, { voiceId: v, barId: b1, start: 0, dur: 480, pitch: parseNote('Re3') }).arr;
    const d = duplicateBar(a, b1);
    a = d.arr;
    expect(allBars(a).map((b) => b.id).indexOf(d.id)).toBe(1);
    expect(a.voices[0]!.notes.filter((n) => n.bar === d.id)).toHaveLength(1);
    a = insertBars(a, b1, 2).arr;
    expect(allBars(a)).toHaveLength(7);
    a = deleteBar(a, b1);
    expect(allBars(a)).toHaveLength(6);
    expect(a.voices[0]!.notes.filter((n) => n.bar === b1)).toHaveLength(0);
  });

  it('muda a fórmula a partir de um compasso (3/4 no meio de 2/4)', () => {
    let a = song();
    const bars = allBars(a);
    a = setMeterFrom(a, bars[2]!.id, { beats: 3, unit: 4 });
    expect([...resolveBars(a).values()].map((r) => `${r.meter.beats}/${r.meter.unit}`)).toEqual(['2/4', '2/4', '3/4', '3/4']);
  });

  it('apagar o compasso que muda a fórmula passa a mudança para o seguinte', () => {
    let a = song();
    const bars = allBars(a);
    a = setMeterFrom(a, bars[2]!.id, { beats: 3, unit: 4 });
    a = deleteBar(a, bars[2]!.id);
    expect([...resolveBars(a).values()].map((r) => r.meter.beats)).toEqual([2, 2, 3]);
  });
});

describe('editor: seções, casas e forma', () => {
  it('casas: os últimos compassos viram 1ª casa, a 2ª é uma cópia; a seção toca 2×', () => {
    let a = song();
    const sid = a.sections[0]!.id;
    a = addEndings(a, sid, 1);
    expect(a.sections[0]!.bars).toHaveLength(3);
    expect(a.sections[0]!.endings!.map((e) => e.bars.length)).toEqual([1, 1]);
    expect(a.form).toEqual([sid, sid]);
    expect(expandForm(a).map((b) => b.ending ?? '-').join('')).toBe('---1---2');
    a = removeEndings(a, sid);
    expect(a.sections[0]!.bars).toHaveLength(4);
  });

  it('nova seção entra na forma', () => {
    const r = addSection(song(), 'B', 2);
    expect(r.arr.sections.map((s) => s.name)).toEqual(['A', 'B']);
    expect(r.arr.form.at(-1)).toBe(r.id);
  });
});

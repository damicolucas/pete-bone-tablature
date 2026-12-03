import { describe, expect, it } from 'vitest';
import { lineCount, noteName, notesInOrder, parseNote, validateBars, voiceOnLine, type Arrangement } from '../src';
import { tiny } from './helpers';

const P = parseNote;
/** Trecho com duas linhas: 1ª = Lá Lá Dó / 2ª = Dó Dó Fá; o compasso a2 não tem linhas. */
function twoLines(): Arrangement {
  const t = tiny();
  t.sections[0]!.bars = [{ id: 'a1' }, { id: 'a2' }];
  t.sections.push({ id: 'B', name: 'B', bars: [{ id: 'b1' }] });
  t.form = ['A', 'B'];
  t.voices[0] = {
    id: 'v',
    name: 'Trombone',
    instrument: 'trombone',
    notes: [
      { id: 'n1', bar: 'a1', start: 0, dur: 480, pitch: P('La2'), alternatives: [P('Do3')] },
      { id: 'n2', bar: 'a1', start: 480, dur: 480, pitch: P('La2'), alternatives: [P('Do3')] },
      { id: 'n3', bar: 'a2', start: 0, dur: 960, pitch: P('Do3'), alternatives: [P('Fa3')] },
      { id: 'n4', bar: 'b1', start: 0, dur: 480, pitch: P('Re3') },
    ],
  };
  return t;
}
const names = (arr: Arrangement, line: number) => notesInOrder(arr, voiceOnLine(arr.voices[0]!, line)).map((n) => noteName(n.pitch));

describe('linhas alternativas (a/b)', () => {
  it('conta as linhas da voz', () => {
    expect(lineCount(twoLines().voices[0]!)).toBe(2);
    expect(lineCount(tiny().voices[0]!)).toBe(1);
  });

  it('quem escolhe a 1ª linha segue nela até o fim do trecho', () => {
    expect(names(twoLines(), 1)).toEqual(['La2', 'La2', 'Do3', 'Re3']);
  });

  it('quem escolhe a 2ª linha segue nela; fora do trecho todos tocam igual', () => {
    expect(names(twoLines(), 2)).toEqual(['Do3', 'Do3', 'Fa3', 'Re3']);
  });

  it('é válido quando toda nota do trecho traz as duas linhas', () => {
    expect(validateBars(twoLines())).toEqual([]);
  });

  it('avisa quando uma nota de um trecho com linhas não traz todas', () => {
    const t = twoLines();
    delete t.voices[0]!.notes[2]!.alternatives;
    expect(validateBars(t).map((i) => [i.code, i.label])).toEqual([['alternative-lines', 'A2']]);
  });
});

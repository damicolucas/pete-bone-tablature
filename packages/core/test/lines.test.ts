import { describe, expect, it } from 'vitest';
import { lineCount, noteName, notesInOrder, validateBars, voiceOnLine } from '../src';
import { loadBocas } from './helpers';

const arr = loadBocas();
const voice = arr.voices[0]!;
const intro = (line: number) =>
  notesInOrder(arr, voiceOnLine(voice, line))
    .filter((n) => n.bar.startsWith('intro'))
    .map((n) => noteName(n.pitch));

describe('linhas alternativas (a/b)', () => {
  it('a intro de Bocas Malditas tem 2 linhas', () => expect(lineCount(voice)).toBe(2));

  it('quem escolhe a 1ª linha segue nela até o fim do trecho', () => {
    expect(intro(1)).toEqual(['Mi3', 'La2', 'La2', 'Do3', 'Do3', 'Si2']);
  });

  it('quem escolhe a 2ª linha segue nela; "2/2" começa igual nas duas', () => {
    expect(intro(2)).toEqual(['Mi3', 'Do3', 'Do3', 'Fa3', 'Fa3', 'Re3']);
  });

  it('fora da intro as duas linhas tocam igual', () => {
    const a = (l: number) => notesInOrder(arr, voiceOnLine(voice, l)).filter((n) => n.bar.startsWith('A-')).map((n) => n.pitch);
    expect(a(2)).toEqual(a(1));
  });

  it('avisa quando uma nota de um trecho com linhas não traz todas', () => {
    const copy = structuredClone(arr);
    delete copy.voices[0]!.notes.find((n) => n.bar === 'intro-0')!.alternatives;
    expect(validateBars(copy).map((i) => [i.code, i.label])).toEqual([['alternative-lines', 'Intro·anac']]);
  });
});

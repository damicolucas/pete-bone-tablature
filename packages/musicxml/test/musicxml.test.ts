import { expandForm, noteName, validateBars } from '@pbtab/core';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { importMusicXml } from '../src';
import { SMALL } from './fixtures';

const r = importMusicXml(SMALL);
const a = r.arrangement;
const [tpt, tbn] = a.voices;
const names = (v: typeof tpt) => v!.notes.map((n) => noteName(n.pitch));

describe('importar MusicXML', () => {
  it('lê título, compositor, arranjador e uma voz por parte', () => {
    expect(a).toMatchObject({ title: 'Marcha de Teste', artist: 'Fulano', arranger: 'Lila Pastore', tempoBpm: 120 });
    expect(a.voices.map((v) => [v.name, v.instrument])).toEqual([
      ['Trumpet in Bb', 'trompete'],
      ['Trombone', 'trombone'],
    ]);
  });

  it('trompete em Si♭ vira som real (um tom abaixo do escrito)', () => {
    expect(names(tpt)).toEqual(['Fa4', 'Sib4', 'Do5', 'Re5', 'Re5', 'Mib5', 'Re5', 'Mib5']);
  });

  it('repetição com casas vira seção A (anacruse + casas) tocada 2× e seção B', () => {
    expect(a.sections.map((s) => [s.name, s.bars.length, s.endings?.map((e) => e.bars.length)])).toEqual([
      ['A', 3, [1, 1]],
      ['B', 2, undefined],
    ]);
    expect(a.form).toEqual(['s1', 's1', 's2']);
    expect(a.sections[0]!.bars[0]).toMatchObject({ pickup: true, length: 240 });
    const labels = expandForm(a).map((b) => b.label);
    expect(labels).toEqual(['A·anac', 'A1', 'A2', 'A3', 'A1', 'A2', 'A3', 'B1', 'B2']); // as duas casas têm o mesmo número
  });

  it('troca de fórmula (2/4 → 3/4) fica no compasso certo', () => {
    expect(a.sections[1]!.bars[0]!.meter).toEqual({ beats: 3, unit: 4 });
  });

  it('ligadura vira uma nota longa, atravessando o compasso', () => {
    const longa = tpt!.notes.find((n) => n.bar === 'm6')!;
    expect(longa.dur).toBe(480 * 4);
  });

  it('acorde mantém a nota de cima e avisa', () => {
    expect(names(tbn).slice(0, 4)).toEqual(['Do3', 'Mi3', 'Mi3', 'Sol2']);
    expect(r.issues.map((i) => i.message).join(' ')).toMatch(/acordes; mantive a nota de cima/);
  });

  it('o arranjo importado é válido', () => {
    expect(validateBars(a)).toEqual([]);
  });

  it('abre .mxl (zip)', () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'),
      'score.xml': strToU8(SMALL),
    });
    expect(importMusicXml(zip).arrangement.title).toBe('Marcha de Teste');
  });

  it('recusa arquivo que não é MusicXML', () => {
    expect(() => importMusicXml('<html></html>')).toThrow(/não parece ser MusicXML/);
  });
});

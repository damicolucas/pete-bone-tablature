import { noteName, validateBars } from '@pbtab/core';
import { describe, expect, it } from 'vitest';
import { importMuseScore } from '../src';

const note = (dur: string, pitch: number, extra = '') => `<Chord><durationType>${dur}</durationType>${extra}<Note><pitch>${pitch}</pitch></Note></Chord>`;
const MSCX = `<?xml version="1.0"?><museScore version="4.70"><Score>
<metaTag name="workTitle">Marcha de Teste</metaTag><metaTag name="arranger">Fulana</metaTag>
<Part id="1"><Staff><StaffType group="pitched"/></Staff><trackName>Trumpet in B♭</trackName><Instrument id="bb-trumpet"><transposeChromatic>-2</transposeChromatic></Instrument></Part>
<Part id="2"><Staff/><trackName>Trombone</trackName><Instrument id="trombone"/></Part>
<Part id="3"><Staff/><trackName>Bombo</trackName><Instrument id="drums"><useDrumset>1</useDrumset></Instrument></Part>
<Staff id="1">
 <Measure len="1/4"><voice><TimeSig><sigN>2</sigN><sigD>4</sigD></TimeSig><Tempo><tempo>1.5</tempo></Tempo>${note('quarter', 70)}</voice></Measure>
 <Measure><startRepeat/><voice><RehearsalMark><text>A</text></RehearsalMark>${note('eighth', 72, '<dots>1</dots>')}${note('16th', 74)}<Tuplet><normalNotes>2</normalNotes><actualNotes>3</actualNotes></Tuplet>${note('eighth', 72)}${note('eighth', 70)}${note('eighth', 69)}<endTuplet/></voice></Measure>
 <Measure><voice><Spanner type="Volta"><Volta><endings>1</endings></Volta><next><location><measures>1</measures></location></next></Spanner><Chord><durationType>half</durationType><Note><pitch>70</pitch><Spanner type="Tie"><Tie/><next><location><measures>1</measures></location></next></Spanner></Note></Chord></voice><endRepeat>2</endRepeat></Measure>
 <Measure><voice><Spanner type="Volta"><Volta><endings>2</endings></Volta><next><location><measures>1</measures></location></next></Spanner>${note('half', 65)}</voice></Measure>
</Staff>
<Staff id="2">
 <Measure len="1/4"><voice><Rest><durationType>quarter</durationType></Rest></voice></Measure>
 <Measure><voice>${note('half', 58)}</voice></Measure>
 <Measure><voice><Rest><durationType>measure</durationType><duration>2/4</duration></Rest></voice></Measure>
 <Measure><voice><Chord><durationType>half</durationType><Note><pitch>53</pitch></Note><Note><pitch>46</pitch></Note></Chord></voice></Measure>
</Staff>
<Staff id="3"><Measure len="1/4"><voice>${note('quarter', 36)}</voice></Measure></Staff>
</Score></museScore>`;

describe('MuseScore (.mscx/.mscz)', () => {
  const r = importMuseScore(MSCX);
  const a = r.arrangement;
  it('lê título, arranjo, partes de metal (sem a percussão) e andamento', () => {
    expect([a.title, a.arranger, a.tempoBpm]).toEqual(['Marcha de Teste', 'Fulana', 90]);
    expect(a.voices.map((v) => `${v.name}:${v.instrument}`)).toEqual(['Trompete:trompete', 'Trombone:trombone']);
    expect(r.issues.some((i) => i.message.includes('Bombo'))).toBe(true);
  });
  it('alturas já em som real, pontos, tercinas e ligaduras', () => {
    const t = a.voices[0]!.notes;
    expect(noteName(t[0]!.pitch)).toBe('Sib4');
    expect(t.slice(1, 6).map((n) => n.dur)).toEqual([360, 120, 160, 160, 160]);
    // a mínima ligada na 1ª casa não emenda com a 2ª casa (outra nota)
    expect(validateBars(a).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('anacruse, repetição com casas e acorde (fica a nota de cima)', () => {
    expect(a.sections[0]!.bars[0]).toMatchObject({ pickup: true, length: 480 });
    const withEndings = a.sections.find((s) => s.endings?.length);
    expect(withEndings?.endings?.map((e) => e.number)).toEqual([1, 2]);
    expect(noteName(a.voices[1]!.notes.at(-1)!.pitch)).toBe('Fa3');
  });
});

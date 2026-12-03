import { describe, expect, it } from 'vitest';
import { adoptWithCadernoFingerings, alignPitches, applyRhythm, notesInOrder, rhythmFromSource, toFingering, type Arrangement, type Voice, draftArrangement, expandNotes, mergeDraftVoices, noteName, parseFormText, quantizeTaps, sameSectionName, validateBars, type DraftNote, type DraftSheet } from '../src';
import { loadTurma } from './helpers';

const f = (s: string): DraftNote[] =>
  s.split(' ').map((t) => {
    const [main, alt] = t.split('/');
    const parse = (x: string) => ({ position: Number(x[0]) as 1, embouchure: (x.includes('_') ? 1 : x.includes('b') ? 3 : x.includes('o') ? 4 : x.includes('h') ? 5 : 2) as 2 });
    return { fingering: parse(main!), ...(alt ? { alternatives: [parse(alt)] } : {}), ...(main!.includes('…') ? { holdBeats: 1 } : {}) };
  });

const turmaBone: DraftSheet = {
  title: 'Turma do Funil',
  instrument: 'trombone',
  voiceName: 'Trombone',
  arranger: 'Lila Pastore',
  entry: '3/4 - 5',
  formText: '|| Int | A | A | B | A | A | B ||',
  sections: [
    { name: 'Intr.', lines: [f('2 2… 2 1… 1 2')] },
    { name: 'A', lines: [f('2_ 4 1 2 4 2 4b 1'), f('1 1 2 4')], cue: 'Chegou a turma do funil...' },
    { name: 'B', lines: [f('1 5 5 5')] },
  ],
};

describe('cadernos sem ritmo', () => {
  it('nomes de seção do papel', () => {
    expect(sameSectionName('Intr.', 'Int')).toBe(true);
    expect(sameSectionName('Intro', 'Introdução')).toBe(true);
    expect(sameSectionName('A', 'B')).toBe(false);
  });

  it('lê a forma com repetições, letras juntas e gritos', () => {
    const names = ['Intr.', 'A', 'B', 'C', 'Solo', 'Verso'];
    expect(parseFormText('|| Int | A | A | B ||', names).form).toEqual(['Intr.', 'A', 'A', 'B']);
    expect(parseFormText('|| AA | BB | C | “Tequila!” | A ||', names).form).toEqual(['A', 'A', 'B', 'B', 'C', 'A']);
    expect(parseFormText('|| Int.x4 | S | V | Int.x2 ||', names)).toEqual({ form: ['Intr.', 'Intr.', 'Intr.', 'Intr.', 'Solo', 'Verso', 'Intr.', 'Intr.'], unknown: [] });
    expect(parseFormText('|| A | Cantar AeB | B ||', names).unknown).toEqual(['Cantar AeB']);
    expect(parseFormText('|| Int | A A | B ||', names).form).toEqual(['Intr.', 'A', 'A', 'B']);
    expect(sameSectionName('Harm. A', 'Harm. B')).toBe(false);
    // nomes com observação, dois nomes para a mesma música, A’ separado de A
    expect(parseFormText('|| Int | A A | B | F ||', ['Baixo', 'A(Resp.)', 'B(Resp.)', 'FIM'])).toEqual({ form: ['A(Resp.)', 'A(Resp.)', 'B(Resp.)', 'FIM'], unknown: ['Int'] });
    expect(parseFormText('|| Int.x2 | Harm. A ||', ['Intr. / Harm.A']).form).toEqual(['Intr. / Harm.A', 'Intr. / Harm.A', 'Intr. / Harm.A']);
    expect(sameSectionName('BL-A’', 'BL-A')).toBe(false);
    expect(parseFormText('2x +Fim', ['A', 'Fim']).form).toEqual(['A', 'A', 'Fim']);
    // medley com grupos
    const celly = ['BB-A', 'BB-B', 'P:BB»BL', 'BL-A', 'BL-A’', 'BL-B', 'EC-A', 'EC-B'];
    expect(parseFormText('|| BB: || A | B | A | B || P»BL || A | A | B | A’ || P»EC || A | B ||', celly)).toEqual({
      form: ['BB-A', 'BB-B', 'BB-A', 'BB-B', 'P:BB»BL', 'BL-A', 'BL-A', 'BL-B', 'BL-A’', 'EC-A', 'EC-B'],
      unknown: ['P»EC'],
    });
  });

  it('vira arranjo: notas da tabela, uma colcheia cada, linha nova = compasso novo', () => {
    const { arrangement: a, issues } = draftArrangement(turmaBone);
    expect(issues).toEqual([]);
    expect(a.form.map((id) => a.sections.find((s) => s.id === id)!.name)).toEqual(['Intr.', 'A', 'A', 'B', 'A', 'A', 'B']);
    const A = a.sections.find((s) => s.name === 'A')!;
    expect(A.bars).toHaveLength(3); // 8 colcheias (2 compassos de 2/4) + linha de 4
    expect(A.cue).toBe('Chegou a turma do funil...');
    const notes = a.voices[0]!.notes.filter((n) => A.bars.some((b) => b.id === n.bar));
    // tabela do trombone escrita = real + 12: 2 sublinhado = Lá3 escrito = Lá2 real
    expect(noteName(notes[0]!.pitch)).toBe('La2');
    expect(notes[0]!.fingering).toEqual({ position: 2, embouchure: 1 });
    expect(notes.map((n) => n.dur)).toEqual(Array(12).fill(240));
    // "..." segura um tempo a mais
    const intro = a.voices[0]!.notes.filter((n) => a.sections[0]!.bars.some((b) => b.id === n.bar));
    expect(intro.map((n) => n.dur)).toEqual([240, 720, 240, 720, 240, 240]);
    expect(a.rhythmPending).toHaveLength(3);
    expect(validateBars(a).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('a/b: "3/6" guarda a outra linha', () => {
    const { arrangement: a } = draftArrangement({ ...turmaBone, instrument: 'trompete', voiceName: 'Trompete', sections: [{ name: 'A', lines: [f('4b 3o/6')] }] });
    const n = a.voices[0]!.notes[1]!;
    expect(n.alternatives).toHaveLength(1);
    expect(n.pitch - n.alternatives![0]!).toBe(12);
  });

  it('avisa nota fora da tabela', () => {
    const { issues } = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: [f('7h')] }] });
    expect(issues.some((i) => i.message.includes('não existe'))).toBe(true);
  });

  it('voz provisória não cai na anacruse de um arranjo com ritmo; duas "A" de um medley ficam separadas', () => {
    const base = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: [f('1 2')] }, { name: 'A', lines: [f('4 4')] }] }).arrangement;
    base.sections[0]!.bars.unshift({ id: 'anac', pickup: true, length: 240 });
    const other = draftArrangement({ ...turmaBone, instrument: 'trompete', voiceName: 'Trompete', sections: [{ name: 'A', lines: [f('1')] }, { name: 'A', lines: [f('2')] }] }).arrangement;
    const m = mergeDraftVoices(base, other);
    const pete = m.voices[1]!.notes;
    expect(pete[0]!.bar).toBe(base.sections[0]!.bars[1]!.id);
    expect(pete[1]!.bar).toBe(base.sections[1]!.bars[0]!.id);
  });

  it('nota segurada no fim da linha não encavala com a linha seguinte', () => {
    const lines = [[...f('1 2 1'), { fingering: { position: 3, embouchure: 2 }, holdBeats: 2 } as DraftNote], f('1 2')];
    const { arrangement } = draftArrangement({ ...turmaBone, sections: [{ name: 'B', lines }] });
    expect(validateBars(arrangement).filter((i) => i.code === 'overlap')).toEqual([]);
    expect(arrangement.sections[0]!.bars).toHaveLength(3);
  });

  it('a/b numa nota: a seção inteira ganha as duas linhas ("2/2" onde é igual)', () => {
    const lines = [[...f('1 2'), { fingering: { position: 2, embouchure: 2 }, alternatives: [{ position: 6, embouchure: 2 }] } as DraftNote]];
    const { arrangement } = draftArrangement({ ...turmaBone, sections: [{ name: 'B', lines }] });
    expect(arrangement.voices[0]!.notes.map((n) => n.alternatives?.length)).toEqual([1, 1, 1]);
    expect(validateBars(arrangement).filter((i) => i.code === 'alternative-lines')).toEqual([]);
  });

  it('junta trombone e trompete na mesma música', () => {
    const bone = draftArrangement(turmaBone).arrangement;
    const pete = draftArrangement({ ...turmaBone, instrument: 'trompete', voiceName: 'Trompete', sections: [{ name: 'Int', lines: [f('1 1 1 1 1 1 1 1 1 1 1 1')] }, { name: 'A', lines: [f('1 2')] }] }).arrangement;
    const both = mergeDraftVoices(bone, pete);
    expect(both.voices.map((v) => v.name)).toEqual(['Trombone', 'Trompete']);
    expect(both.sections).toHaveLength(3);
    expect(both.sections[0]!.bars).toHaveLength(3); // a intro do trompete precisa de 3 compassos
    expect(both.rhythmPending).toHaveLength(5);
    const barIds = new Set(both.sections.flatMap((s) => s.bars.map((b) => b.id)));
    expect(both.voices[1]!.notes.every((n) => barIds.has(n.bar))).toBe(true);
  });
});

describe('ritmo por toque', () => {
  it('quantiza na grade e segura enquanto a tecla está apertada', () => {
    // 120 bpm: semínima = 0,5 s
    const taps = [
      { down: 10.0, up: 10.2 }, // colcheia
      { down: 10.26, up: 10.7 }, // ~semínima (levemente atrasada)
      { down: 10.75, up: 10.8 }, // solta logo, mas a próxima vem 1 tempo depois → pausa
      { down: 11.5, up: 12.4 },
    ];
    expect(quantizeTaps(taps, { bpm: 120, grid: 240 })).toEqual([
      { start: 0, dur: 240 },
      { start: 240, dur: 480 },
      { start: 720, dur: 240 },
      { start: 1440, dur: 960 },
    ]);
  });

  it('nunca põe duas notas no mesmo lugar', () => {
    const r = quantizeTaps([{ down: 0, up: 0.05 }, { down: 0.03, up: 0.1 }], { bpm: 100, grid: 240 });
    expect(r[1]!.start).toBe(240);
  });

  it('aplica numa seção, com anacruse, e tira o aviso de ritmo provisório', () => {
    const a = draftArrangement(turmaBone).arrangement;
    const A = a.sections.find((s) => s.name === 'A')!;
    const timings = Array.from({ length: 12 }, (_, i) => ({ start: i * 480, dur: 480 }));
    const b = applyRhythm(a, a.voices[0]!.id, A.id, timings, { pickup: 480, bpm: 120 });
    const A2 = b.sections.find((s) => s.id === A.id)!;
    expect(A2.bars[0]).toMatchObject({ pickup: true, length: 480, tempoBpm: 120 });
    expect(A2.bars).toHaveLength(7); // anacruse + 11 tempos em 2/4 → 6 compassos
    expect(b.rhythmPending!.some((p) => p.sectionId === A.id)).toBe(false);
    expect(validateBars(b).filter((i) => i.severity === 'error')).toEqual([]);
    const played = expandNotes(b, b.voices[0]!);
    expect(played.length).toBeGreaterThan(0);
  });

  it('marcação pela metade: o resto segue em fila e o trecho continua provisório', () => {
    const a = draftArrangement(turmaBone).arrangement;
    const A = a.sections.find((s) => s.name === 'A')!;
    const b = applyRhythm(a, a.voices[0]!.id, A.id, [{ start: 0, dur: 960 }]);
    const ns = b.voices[0]!.notes.filter((n) => b.sections.find((s) => s.id === A.id)!.bars.some((x) => x.id === n.bar));
    expect(ns.map((n) => n.start).slice(0, 3)).toEqual([0, 0, 240]); // 2º compasso começa com as que faltam
    expect(b.rhythmPending!.some((p) => p.sectionId === A.id)).toBe(true);
    expect(validateBars(b).filter((i) => i.code === 'overlap')).toEqual([]);
  });

  it('alinha alturas: igual, oitava e notas a mais', () => {
    expect(alignPitches([60, 62, 64, 65], [60, 62, 63, 64, 77])).toEqual([0, 1, 3, 4]);
  });

  it('ritmo da partitura nas notas do caderno, sem trocar posição nem prateleira', () => {
    const turma = loadTurma();
    const bone = turma.voices[0]!;
    const fing = toFingering(turma, bone);
    // caderno: as mesmas alturas, com ritmo provisório e com a posição do papel
    const sheet: DraftSheet = {
      ...turmaBone,
      sections: turma.sections.map((s) => ({
        name: s.name,
        lines: [notesInOrder(turma, bone).filter((n) => s.bars.some((b) => b.id === n.bar)).map((n) => ({ fingering: fing.get(n.id)!.cell! }))],
      })),
    };
    const d = draftArrangement(sheet).arrangement;
    const r = rhythmFromSource(d, d.voices[0]!.id, turma, bone.id);
    expect(r.sections.every((s) => s.applied && s.matched === s.total)).toBe(true);
    // mesma posição no compasso (número do compasso dentro da seção, início, duração)
    const shape = (a: Arrangement, v: Voice) =>
      a.sections.flatMap((s) => notesInOrder(a, v).filter((n) => s.bars.some((b) => b.id === n.bar)).map((n) => `${s.bars.findIndex((b) => b.id === n.bar)}:${n.start}:${n.dur}:${n.pitch}`));
    expect(shape(r.arrangement, r.arrangement.voices[0]!)).toEqual(shape(turma, bone));
    expect(r.arrangement.voices[0]!.notes.every((n) => n.fingering)).toBe(true);
    expect(r.arrangement.rhythmPending).toBeUndefined();
  });

  it('caderno com as mesmas notas: usa a versão com ritmo (casas, forma) e a posição do papel', () => {
    const turma = loadTurma();
    const bone = turma.voices[0]!;
    const fing = toFingering(turma, bone);
    const sheet: DraftSheet = {
      ...turmaBone,
      sections: turma.sections.map((s) => ({
        name: s.name,
        lines: [notesInOrder(turma, bone).filter((n) => s.bars.some((b) => b.id === n.bar) || s.endings?.some((e) => e.bars.some((b) => b.id === n.bar))).map((n, i) => ({ fingering: i === 0 && s.name === 'A' ? { position: 2, embouchure: 1 } : fing.get(n.id)!.cell! }))],
      })),
    };
    const d = draftArrangement(sheet).arrangement;
    const a = adoptWithCadernoFingerings(turma, bone.id, d, d.voices[0]!.id)!;
    expect(a.form).toEqual(turma.form);
    expect(validateBars(a).filter((i) => i.severity === 'error')).toEqual([]);
    expect(a.voices[0]!.notes.every((n) => n.fingering)).toBe(true);
    const other = structuredClone(d);
    other.voices[0]!.notes[0]!.pitch += 1;
    expect(adoptWithCadernoFingerings(turma, bone.id, other, other.voices[0]!.id)).toBeNull();
  });

  it('junta vozes já com ritmo sem deixar "ritmo provisório" vazio', () => {
    const a = draftArrangement(turmaBone).arrangement;
    const b = draftArrangement({ ...turmaBone, instrument: 'trompete', voiceName: 'Trompete' }).arrangement;
    delete a.rhythmPending;
    delete b.rhythmPending;
    expect(mergeDraftVoices(a, b).rhythmPending).toBeUndefined();
  });

  it('intro escrita duas vezes, uma oitava acima e outra abaixo, vira a/b (toca uma só)', () => {
    // trombone: 1 = Fá, 6_ (6ª posição, 1ª prateleira) = Fá uma oitava abaixo
    const hi = f('1 1 1 1');
    const lo: DraftNote[] = [1, 2, 3, 4].map(() => ({ fingering: { position: 6, embouchure: 1 } }));
    const { arrangement, issues } = draftArrangement({ ...turmaBone, sections: [{ name: 'Int', lines: [hi, lo] }] });
    const notes = arrangement.voices[0]!.notes;
    expect(notes).toHaveLength(4);
    expect(notes.every((n) => n.alternatives?.[0] === n.pitch - 12)).toBe(true);
    expect(notes[0]!.altFingerings).toEqual([{ position: 6, embouchure: 1 }]);
    expect(issues.some((i) => i.message.includes('oitava'))).toBe(true);
    // linhas diferentes continuam em sequência; numa seção maior, a oitava pode ser a frase repetida
    expect(draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: [f('1 2 1 2'), f('4 4 4 4')] }] }).arrangement.voices[0]!.notes).toHaveLength(8);
    expect(draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: [hi, lo, f('2 2')] }] }).arrangement.voices[0]!.notes).toHaveLength(10);
  });
});

import { describe, expect, it } from 'vitest';
import { adoptWithCadernoFingerings, alignPitches, bestShift, copyRhythm, applyRhythm, notesInOrder, rhythmFromSource, toFingering, type Arrangement, type Voice, draftArrangement, expandNotes, mergeDraftVoices, noteName, parseFormText, quantizeTaps, sameSectionName, sectionNotes, validateBars, type DraftNote, type DraftSheet } from '../src';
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

  it('forma: "Intro" para a seção "I", nome entre parênteses, prefixo com letras e letra solta', () => {
    expect(parseFormText('|| Intro | E | A ||', ['I', 'E', 'A']).form).toEqual(['I', 'E', 'A']);
    expect(parseFormText('|| Int (baixo 4x) | A A | B ||', ['Baixo', 'A', 'B'])).toEqual({ form: ['Baixo', 'Baixo', 'Baixo', 'Baixo', 'A', 'A', 'B'], unknown: [] });
    const prim = ['Intr. / Harm.A', 'Harm.B', 'Mel. A', 'Mel. B'];
    expect(parseFormText('|| Int.x2 | A | B | Harm. AAeBB ||', prim)).toEqual({
      form: ['Intr. / Harm.A', 'Intr. / Harm.A', 'Mel. A', 'Mel. B', 'Intr. / Harm.A', 'Intr. / Harm.A', 'Harm.B', 'Harm.B'],
      unknown: [],
    });
  });

  it('"2x" no rótulo e casas: cada vez na forma toca seguida; a forma que já repete não dobra', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    const { arrangement: a } = draftArrangement({
      ...turmaBone,
      formText: '|| A | B | CC | A ||',
      sections: [
        { name: 'A', lines: cells([1, 2]), times: 2 },
        { name: 'B', lines: cells([3]), endings: [{ number: 1, lines: cells([4]) }, { number: 2, lines: cells([5, 6]) }] },
        { name: 'C', lines: cells([1]), times: 2 },
      ],
    });
    expect(a.form.map((id) => a.sections.find((s) => s.id === id)!.name)).toEqual(['A', 'A', 'B', 'B', 'C', 'C', 'A', 'A']);
    const B = a.sections.find((s) => s.name === 'B')!;
    expect(B.endings!.map((e) => e.number)).toEqual([1, 2]);
    // tocando: corpo + 1ª casa, corpo + 2ª casa
    const v = a.voices[0]!;
    const played = expandNotes(a, v).filter((n) => n.bar.sectionId === B.id).map((n) => n.note.fingering!.position);
    expect(played).toEqual([3, 4, 3, 5, 6]);
    // marcar o ritmo: corpo, casa 1, casa 2 em fila; cada casa começa no seu compasso
    expect(sectionNotes(B, v).map((n) => n.fingering!.position)).toEqual([3, 4, 5, 6]);
    const r = applyRhythm(a, v.id, B.id, [
      { start: 0, dur: 960 },
      { start: 960, dur: 960 },
      { start: 1920, dur: 480 },
      { start: 2400, dur: 480 },
    ]);
    const rb = r.sections.find((s) => s.id === B.id)!;
    const at = (bars: { id: string }[]) => r.voices[0]!.notes.filter((n) => bars.some((b) => b.id === n.bar)).map((n) => [bars.findIndex((b) => b.id === n.bar), n.start, n.dur]);
    expect(at(rb.bars)).toEqual([[0, 0, 960]]);
    expect(at(rb.endings![0]!.bars)).toEqual([[0, 0, 960]]);
    expect(at(rb.endings![1]!.bars)).toEqual([
      [0, 0, 480],
      [0, 480, 480],
    ]);
    expect(r.rhythmPending?.some((p) => p.sectionId === B.id)).toBeFalsy();
  });

  it('juntar vozes: fica com a forma que entendeu mais seções', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    const bone = draftArrangement({ ...turmaBone, formText: '|| Int | A ||', sections: [{ name: 'A', lines: cells([1]) }] }).arrangement;
    const pete = draftArrangement({ ...turmaBone, voiceName: 'Trompete', instrument: 'trompete', formText: '|| Int | A ||', sections: [{ name: 'Intr.', lines: cells([2]) }, { name: 'A', lines: cells([1]) }] }).arrangement;
    const m = mergeDraftVoices(bone, pete);
    expect(m.form.map((id) => m.sections.find((s) => s.id === id)!.name)).toEqual(['Intr.', 'A']);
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
    // a ligadura do fim do A ia para a casa 1 (que o caderno não tem): ali ela termina antes da nota seguinte
    const got = shape(r.arrangement, r.arrangement.voices[0]!);
    const want = shape(turma, bone);
    expect(got.length).toBe(want.length);
    got.forEach((g, i) => {
      const [gb, gs, gd, gp] = g.split(':').map(Number);
      const [wb, ws, wd, wp] = want[i]!.split(':').map(Number);
      expect([gb, gs, gp]).toEqual([wb, ws, wp]);
      expect(gd).toBeLessThanOrEqual(wd!);
      if (gd !== wd) expect(i === got.length - 1 || want[i + 1]!.startsWith('0:')).toBe(true);
    });
    expect(validateBars(r.arrangement).filter((i) => i.code === 'overlap')).toEqual([]);
    expect(r.arrangement.voices[0]!.notes.every((n) => n.fingering)).toBe(true);
    expect(r.arrangement.rhythmPending).toBeUndefined();
  });

  it('partitura em outro tom (ex.: sax em Mi♭): acha a transposição e mantém as notas do caderno', () => {
    const turma = loadTurma();
    const bone = turma.voices[0]!;
    const fing = toFingering(turma, bone);
    const sheet: DraftSheet = {
      ...turmaBone,
      sections: turma.sections.map((s) => ({
        name: s.name,
        lines: [notesInOrder(turma, bone).filter((n) => s.bars.some((b) => b.id === n.bar)).map((n) => ({ fingering: fing.get(n.id)!.cell! }))],
      })),
    };
    const d = draftArrangement(sheet).arrangement;
    const before = notesInOrder(d, d.voices[0]!).map((n) => `${n.pitch}:${JSON.stringify(n.fingering)}`);
    // a mesma música 5 semitons acima
    const up: Arrangement = structuredClone(turma);
    up.voices[0]!.notes = up.voices[0]!.notes.map((n) => ({ ...n, pitch: n.pitch + 5 }));
    expect(bestShift(before.map((x) => Number(x.split(':')[0])), notesInOrder(up, up.voices[0]!).map((n) => n.pitch))).toBe(5);
    const r = rhythmFromSource(d, d.voices[0]!.id, up, bone.id);
    expect(r.shift).toBe(5);
    expect(r.sections.every((s) => s.applied && s.matched === s.total)).toBe(true);
    const v = r.arrangement.voices[0]!;
    expect(notesInOrder(r.arrangement, v).map((n) => `${n.pitch}:${JSON.stringify(n.fingering)}`)).toEqual(before);
    expect(r.arrangement.rhythmPending).toBeUndefined();
  });

  it('seção repetida ou fora de ordem no caderno: acha o trecho certo da partitura', () => {
    const turma = loadTurma();
    const bone = turma.voices[0]!;
    const fing = toFingering(turma, bone);
    const lines = (name: string) => {
      const s = turma.sections.find((x) => x.name === name)!;
      return [notesInOrder(turma, bone).filter((n) => s.bars.some((b) => b.id === n.bar)).map((n) => ({ fingering: fing.get(n.id)!.cell! }))];
    };
    // caderno: B antes de A, e A de novo no fim
    const sheet: DraftSheet = { ...turmaBone, sections: [{ name: 'B', lines: lines('B') }, { name: 'A', lines: lines('A') }, { name: 'A’', lines: lines('A') }] };
    const d = draftArrangement(sheet).arrangement;
    const r = rhythmFromSource(d, d.voices[0]!.id, turma, bone.id);
    expect(r.sections.map((s) => s.applied)).toEqual([true, true, true]);
    expect(r.sections.every((s) => s.matched === s.total)).toBe(true);
  });

  it('nota longa no fim de uma seção não invade a primeira nota da seção seguinte', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 2 as const } }))];
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 3]) }, { name: 'B', lines: cells([2, 4]) }] }).arrangement;
    const vid = d.voices[0]!.id;
    // fonte: a 2ª nota do A dura 4 tempos e o B começa no contratempo
    let src = applyRhythm(d, vid, d.sections[0]!.id, [
      { start: 0, dur: 480 },
      { start: 480, dur: 1920 },
    ]);
    src = applyRhythm(src, vid, src.sections[1]!.id, [
      { start: 240, dur: 240 },
      { start: 480, dur: 480 },
    ]);
    src.voices[0]!.notes = src.voices[0]!.notes.map((n) => ({ ...n }));
    // na fonte a ligadura passa de 2 tempos e chega no B: no caderno, corta antes da 1ª nota do B
    const r = rhythmFromSource(d, vid, src, vid);
    expect(validateBars(r.arrangement).filter((i) => i.code === 'overlap')).toEqual([]);
    const a = r.arrangement;
    const lastA = notesInOrder(a, a.voices[0]!).filter((n) => a.sections[0]!.bars.some((b) => b.id === n.bar)).at(-1)!;
    expect(lastA.dur).toBeLessThan(1920);
  });

  it('nota do caderno antes da 1ª nota da partitura vira anacruse', () => {
    const cells = (ps: [number, number][]) => [ps.map(([p, e]) => ({ fingering: { position: p as 1, embouchure: e as 2 } }))];
    // a 1ª nota (7ª posição, grave) não existe na fonte
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([[7, 1], [1, 3], [3, 3], [4, 3], [1, 3]]) }] }).arrangement;
    const vid = d.voices[0]!.id;
    const src = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([[1, 3], [3, 3], [4, 3], [1, 3]]) }] }).arrangement;
    const s2 = applyRhythm(src, src.voices[0]!.id, src.sections[0]!.id, [0, 480, 720, 960].map((start) => ({ start, dur: 240 })));
    const r = rhythmFromSource(d, vid, s2, s2.voices[0]!.id);
    expect(r.sections[0]!.applied).toBe(true);
    const a = r.arrangement;
    expect(a.sections[0]!.bars[0]!.pickup).toBe(true);
    expect(a.voices[0]!.notes.every((n) => n.start >= 0)).toBe(true);
    expect(validateBars(a).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('nota diferente da partitura no mesmo lugar: fica com o tempo da nota da partitura', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 2, 6, 4, 1]) }] }).arrangement;
    const src = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 2, 3, 4, 1]) }] }).arrangement;
    const vs = src.voices[0]!.id;
    // ritmo irregular: a 3ª nota (a que muda no caderno) cai no contratempo do 2º tempo
    const t = [0, 360, 720, 960, 1440].map((start, i, a) => ({ start, dur: (a[i + 1] ?? 1920) - start }));
    const s2 = applyRhythm(src, vs, src.sections[0]!.id, t);
    const r = rhythmFromSource(d, d.voices[0]!.id, s2, vs);
    const got = notesInOrder(r.arrangement, r.arrangement.voices[0]!);
    const bars = r.arrangement.sections[0]!.bars.map((b) => b.id);
    expect(got.map((n) => bars.indexOf(n.bar) * 960 + n.start)).toEqual([0, 360, 720, 960, 1440]);
    expect(got[2]!.dur).toBe(240);
  });

  it('ritmo mais curto que o rascunho: os compassos vazios do fim saem', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 2, 3, 4, 1, 2, 3, 4]) }] }).arrangement;
    expect(d.sections[0]!.bars.length).toBeGreaterThan(1);
    const r = applyRhythm(d, d.voices[0]!.id, d.sections[0]!.id, Array.from({ length: 8 }, (_, i) => ({ start: i * 120, dur: 120 })));
    expect(r.sections[0]!.bars.length).toBe(1);
  });

  it('medley: cada seção acha o seu tom na fonte; e dá para limitar as seções', () => {
    const turma = loadTurma();
    const bone = turma.voices[0]!;
    const fing = toFingering(turma, bone);
    const lines = (name: string) => {
      const s = turma.sections.find((x) => x.name === name)!;
      return [notesInOrder(turma, bone).filter((n) => s.bars.some((b) => b.id === n.bar)).map((n) => ({ fingering: fing.get(n.id)!.cell! }))];
    };
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: lines('A') }, { name: 'B', lines: lines('B') }] }).arrangement;
    // na fonte o B está 3 semitons acima e o A, 5 abaixo
    const src: Arrangement = structuredClone(turma);
    const bBars = new Set(src.sections.find((x) => x.name === 'B')!.bars.map((b) => b.id));
    src.voices[0]!.notes = src.voices[0]!.notes.map((n) => ({ ...n, pitch: n.pitch + (bBars.has(n.bar) ? 3 : -5) }));
    const r = rhythmFromSource(d, d.voices[0]!.id, src, bone.id);
    expect(r.sections.map((x) => [x.name, x.matched === x.total, x.applied])).toEqual([
      ['A', true, true],
      ['B', true, true],
    ]);
    const only = rhythmFromSource(d, d.voices[0]!.id, src, bone.id, { sections: ['B'] });
    expect(only.sections.map((x) => x.name)).toEqual(['B']);
    expect(only.arrangement.rhythmPending?.map((p) => only.arrangement.sections.find((x) => x.id === p.sectionId)!.name)).toEqual(['A']);
  });

  it('a fonte repete a nota e o caderno não: começa na primeira e dura as duas', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 2, 4]) }] }).arrangement;
    const src = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 2, 2, 4]) }] }).arrangement;
    const vs = src.voices[0]!.id;
    const s2 = applyRhythm(src, vs, src.sections[0]!.id, [
      { start: 0, dur: 480 },
      { start: 480, dur: 480 },
      { start: 960, dur: 1440 },
      { start: 2400, dur: 480 },
    ]);
    const r = rhythmFromSource(d, d.voices[0]!.id, s2, vs);
    const got = notesInOrder(r.arrangement, r.arrangement.voices[0]!);
    const bars = r.arrangement.sections[0]!.bars.map((b) => b.id);
    expect(got.map((n) => [bars.indexOf(n.bar) * 960 + n.start, n.dur])).toEqual([
      [0, 480],
      [480, 1920],
      [2400, 480],
    ]);
  });

  it('fonte com a nota repetida e uma nota diferente no caderno: a repetida se junta e a diferente fica no lugar certo', () => {
    const cells = (ps: number[]) => [ps.map((p) => ({ fingering: { position: p as 1, embouchure: 3 as const } }))];
    // caderno: 1 3 1 (a do meio não existe na fonte); fonte: 1 1 2 1
    const d = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 3, 1]) }] }).arrangement;
    const src = draftArrangement({ ...turmaBone, sections: [{ name: 'A', lines: cells([1, 1, 2, 1]) }] }).arrangement;
    const vs = src.voices[0]!.id;
    const s2 = applyRhythm(src, vs, src.sections[0]!.id, [0, 240, 480, 720].map((start) => ({ start, dur: 240 })));
    const r = rhythmFromSource(d, d.voices[0]!.id, s2, vs, { shift: 0, minMatch: 0.5 });
    const got = notesInOrder(r.arrangement, r.arrangement.voices[0]!);
    expect(got.map((n) => [n.start, n.dur])).toEqual([
      [0, 480],
      [480, 240],
      [720, 240],
    ]);
  });

  it('cartão de números para os dois instrumentos: o ritmo marcado numa voz vale na outra', () => {
    const sheet: DraftSheet = {
      ...turmaBone,
      voices: undefined,
      sections: [{ name: 'A', lines: [[1, 2, 3, 4].map((p) => ({ fingering: { position: p as 1, embouchure: 2 as const } }))] }],
    } as DraftSheet;
    const d = draftArrangement(sheet).arrangement;
    const second: Voice = { ...structuredClone(d.voices[0]!), id: 'v-tp', name: 'Trompete', instrument: 'trompete' };
    second.notes = second.notes.map((n, i) => ({ ...n, id: `tp${i}`, pitch: n.pitch + 7 }));
    let a: Arrangement = { ...d, voices: [...d.voices, second], rhythmPending: [...(d.rhythmPending ?? []), ...(d.rhythmPending ?? []).map((p) => ({ ...p, voiceId: 'v-tp' }))] };
    const sec = a.sections[0]!.id;
    const timings = [0, 360, 480, 960].map((start) => ({ start, dur: start === 0 ? 360 : 120 }));
    a = applyRhythm(a, a.voices[0]!.id, sec, timings);
    const b = copyRhythm(a, a.voices[0]!.id, 'v-tp');
    const tp = b.voices.find((v) => v.id === 'v-tp')!;
    const shape = (v: Voice) => notesInOrder(b, v).map((n) => `${n.bar}:${n.start}:${n.dur}`);
    expect(shape(tp)).toEqual(shape(b.voices[0]!));
    expect(notesInOrder(b, tp).map((n) => n.pitch)).toEqual(second.notes.map((n) => n.pitch));
    expect(b.rhythmPending).toBeUndefined();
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

import { describe, expect, it } from 'vitest';
import { applyRhythm, attachWritten, draftArrangement, layoutCard, notesInOrder, type DraftNote, type DraftSheet, type LineItem } from '../src';

// "2-4 1..." numa linha e "4 1" na outra
const line1: DraftNote[] = [
  { fingering: { position: 2, embouchure: 2 }, after: '-' },
  { fingering: { position: 4, embouchure: 2 }, after: ' ' },
  { fingering: { position: 1, embouchure: 2 }, after: '...', holdBeats: 1 },
];
const line2: DraftNote[] = [
  { fingering: { position: 4, embouchure: 2 }, after: ' ' },
  { fingering: { position: 1, embouchure: 2 } },
];
const sheet: DraftSheet = { title: 'Teste', instrument: 'trombone', voiceName: 'Trombone', sections: [{ name: 'A', lines: [line1, line2] }] };

describe('jeito do papel (written)', () => {
  it('o rascunho do caderno guarda o separador e o fim de cada linha', () => {
    const { arrangement } = draftArrangement(sheet);
    const v = arrangement.voices[0]!;
    expect(notesInOrder(arrangement, v).map((n) => n.written)).toEqual([
      { after: '-' },
      { after: ' ' },
      { after: '...', lineEnd: true },
      { after: ' ' },
      { lineEnd: true },
    ]);
  });

  it('marcar o ritmo não apaga o jeito do papel, e o cartão leva ele', () => {
    const { arrangement } = draftArrangement(sheet);
    const v = arrangement.voices[0]!;
    const a = applyRhythm(arrangement, v.id, 'a', [0, 480, 960, 1920, 2400].map((start) => ({ start, dur: 480 })));
    expect(notesInOrder(a, a.voices[0]!).map((n) => n.written?.after ?? null)).toEqual(['-', ' ', '...', ' ', null]);
    const card = layoutCard(a, v.id);
    const notes = card.blocks.flatMap((b) => (b.kind === 'line' ? b.items : [])).filter((i): i is Extract<LineItem, { kind: 'note' }> => i.kind === 'note');
    expect(notes.map((n) => n.written?.lineEnd ?? false)).toEqual([false, false, true, false, true]);
  });

  it('copia do caderno para a música com ritmo casando a sequência de alturas, mesmo com nota a mais', () => {
    const paper = draftArrangement(sheet).arrangement;
    // a música da biblioteca tem uma nota a mais no meio e nenhuma marca do papel
    const lib = draftArrangement({
      ...sheet,
      sections: [{ name: 'A', lines: [([...line1.slice(0, 2), { fingering: { position: 6, embouchure: 2 } }, line1[2]!, ...line2] as DraftNote[]).map(({ after: _a, ...n }) => n)] }],
    }).arrangement;
    for (const n of lib.voices[0]!.notes) delete n.written;
    const r = attachWritten(lib, lib.voices[0]!.id, paper, paper.voices[0]!.id);
    expect(r).toMatchObject({ matched: 5, total: 6, paperTotal: 5 });
    const ws = notesInOrder(r.arrangement, r.arrangement.voices[0]!).map((n) => n.written ?? null);
    expect(ws).toEqual([{ after: '-' }, { after: ' ' }, null, { after: '...', lineEnd: true }, { after: ' ' }, { lineEnd: true }]);
    // notas e tempos não mudam
    expect(r.arrangement.voices[0]!.notes.map(({ written: _w, ...n }) => n)).toEqual(lib.voices[0]!.notes);
  });
});

describe('ids de compasso', () => {
  it('marcar o ritmo não cria compasso com id que já existe (o contador recomeça ao abrir o app)', () => {
    const { arrangement } = draftArrangement(sheet);
    // simula uma música salva antes, que já usa os ids que o contador vai gerar agora
    const a = structuredClone(arrangement);
    const have = new Set(a.sections.flatMap((s) => s.bars.map((b) => b.id)));
    const top = Math.max(...[...have].map((x) => parseInt(x.slice(1), 36)));
    const next = Array.from({ length: 40 }, (_, i) => `b${(top + 1 + i).toString(36)}`);
    a.sections.push({ id: 'x', name: 'X', bars: next.map((id) => ({ id })) });
    const out = applyRhythm(a, a.voices[0]!.id, 'a', [0, 1920, 3840, 5760, 7680].map((start) => ({ start, dur: 480 })));
    const ids = out.sections.flatMap((s) => s.bars.map((b) => b.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('seção com duas vozes', () => {
  it('marcar uma voz com anacruse não deixa a outra (provisória) com nota fora do compasso', async () => {
    const { validateBars } = await import('../src');
    const { arrangement } = draftArrangement(sheet);
    const a = structuredClone(arrangement);
    const v1 = a.voices[0]!;
    // segunda voz igual, ainda provisória
    a.voices.push({ ...structuredClone(v1), id: 'v2', name: 'Trompete', instrument: 'trompete', notes: v1.notes.map((n) => ({ ...n, id: `${n.id}-2` })) });
    a.rhythmPending = [...(a.rhythmPending ?? []), { voiceId: 'v2', sectionId: 'a' }];
    // a 1ª voz começa com anacruse de 1 tempo
    const out = applyRhythm(a, v1.id, 'a', [0, 480, 960, 1440, 1920].map((start) => ({ start, dur: 480 })), { pickup: 480 });
    expect(validateBars(out).filter((p) => p.severity === 'error')).toEqual([]);
  });
});

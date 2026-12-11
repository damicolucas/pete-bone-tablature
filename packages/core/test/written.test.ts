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

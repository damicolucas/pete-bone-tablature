import { describe, expect, it } from 'vitest';
import { expandForm, expandNotes, notesInOrder, parseArrangement, stringifyArrangement, toFingering, validateBars } from '../src';
import { loadTurma } from './helpers';

const arr = loadTurma();
const voice = arr.voices[0]!;

describe('Turma do Funil – trombone (fixture de referência)', () => {
  it('é válida', () => {
    expect(validateBars(arr)).toEqual([]);
  });

  it('ida e volta pelo .pbtab.json não perde nada', () => {
    expect(parseArrangement(stringifyArrangement(arr))).toEqual(arr);
  });

  it('desdobra a forma com casas e anacruses', () => {
    const labels = expandForm(arr).map((b) => b.label);
    const A1 = [...Array(15)].map((_, i) => `A${i + 1}`);
    // Intro (anacruse + 3) · A com 1ª casa · A sem anacruse com 2ª casa · B ...
    expect(labels.slice(0, 4 + 1 + 15 + 1 + 15 + 1 + 15)).toEqual([
      'Intro·anac', 'Intro1', 'Intro2', 'Intro3',
      'A·anac', ...A1, 'A16',
      ...A1, 'A16',
      ...[...Array(15)].map((_, i) => `B${i + 1}`),
    ]);
    const passes = expandForm(arr).filter((b) => b.label === 'A16').map((b) => b.ending);
    expect(passes).toEqual([1, 2, 1, 2]);
  });

  it('a intro é lenta e o A entra a 120', () => {
    const p = expandForm(arr);
    const intro = p.filter((b) => b.sectionId === 'intro');
    expect(new Set(intro.map((b) => b.tempoBpm))).toEqual(new Set([52.5]));
    const a1 = p.find((b) => b.label === 'A1')!;
    expect(a1.tempoBpm).toBe(120);
    expect(a1.durSec).toBeCloseTo(1.0); // 2/4 a 120 = 1 s por compasso
  });

  it('o Fá da 2ª casa segura até o 1º tempo do B (ligadura entre seções)', () => {
    const seq = expandNotes(arr, voice);
    const fa = seq.find((n) => n.bar.bar.id === 'A-16b')!;
    const b1 = expandForm(arr).find((b) => b.label === 'B1')!;
    expect(fa.end).toBe(b1.start + 480);
  });

  it('reproduz os números do cartão HONK no B', () => {
    const f = toFingering(arr, voice);
    const bNotes = notesInOrder(arr, voice).filter((n) => n.bar.startsWith('B-'));
    const digits = bNotes.map((n) => f.get(n.id)!.cell!.position).join('');
    // HONK: "1 5 5 542 1 16 6-1̲-4 / 4.4.4.412414 42̲7-5-2-4" (sem o 1º "1", que é o Fá da 2ª casa)
    expect(digits).toBe('55542116614444412414427524');
  });

  it('reproduz posições e embocaduras do cartão HONK no A e na intro (e1 = sublinhado, e3 = negrito)', () => {
    const f = toFingering(arr, voice);
    const out = notesInOrder(arr, voice)
      .filter((n) => n.bar.startsWith('A-'))
      .map((n) => {
        const c = f.get(n.id)!.cell!;
        return c.position + (c.embouchure !== 2 ? `e${c.embouchure}` : '');
      })
      .join(' ');
    // HONK: 2̲4 124 24̳1 / 1124 66642 642 1~6 / 12 4664214 / 41412̳ 22̳ 4̳1224 (+ anacruses: 2̲ na volta, 1 para o B)
    expect(out).toBe('2e1 4 1 2 4 2 4e3 1 1 1 2 4 6 6 6 4 2 6 4 2 1 6 1 2 4 6 6 4 2 1 4 4 1 4 1 2e3 2 2e3 4e3 1 2 2 4 2e1 1');
    const intro = notesInOrder(arr, voice).filter((n) => n.bar.startsWith('intro')).map((n) => f.get(n.id)!.cell!.position).join('');
    expect(intro).toBe('222112'); // HONK: 2-2 … 2-1 … 1-2
  });

  it('B7 é Si♭ grave: 1 sublinhado (como na HONK)', () => {
    const n = voice.notes.find((x) => x.bar === 'B-7')!;
    expect(toFingering(arr, voice).get(n.id)!.cell).toMatchObject({ position: 1, embouchure: 1 });
  });

  it('nenhuma nota cai numa célula cinza', () => {
    const f = toFingering(arr, voice);
    expect([...f.values()].filter((r) => r.cell?.alt)).toEqual([]);
  });

  it('respeita a posição escolhida à mão', () => {
    const copy = structuredClone(arr);
    const fa = copy.voices[0]!.notes.find((n) => n.bar === 'A-3')!;
    fa.fingering = { position: 6, embouchure: 3 };
    const r = toFingering(copy, copy.voices[0]!).get(fa.id)!;
    expect(r).toMatchObject({ source: 'manual', cell: { position: 6, embouchure: 3, alt: true } });
  });
});

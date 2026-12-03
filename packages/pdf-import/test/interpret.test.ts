import { existsSync, readFileSync } from 'node:fs';
import { noteName, validateBars } from '@pbtab/core';
import { describe, expect, it } from 'vitest';
import { interpret, type Glyph, type PageContent, type Segment, type Shape } from '../src';

/** Partitura sintética: trompete em Si♭, Sol maior, 4/4, dois compassos. */
function page(): PageContent {
  const top = 100;
  const sp = 5;
  const bottom = top + 4 * sp;
  const yOf = (step: number) => bottom - (step * sp) / 2;
  const g = (ch: string, x: number, y: number, font = 'OpusStd', size = 20): Glyph => ({ ch, x, y, size, font, w: size * 0.3 });
  const text = (t: string, x: number, y: number) => [...t].map((ch, i) => g(ch, x + i * 6, y, 'PalatinoLinotype-Roman', 12)).map((x) => ({ ...x, w: 5 }));
  const segments: Segment[] = [];
  const shapes: Shape[] = [];
  for (let i = 0; i < 5; i++) segments.push({ x1: 50, y1: top + i * sp, x2: 550, y2: top + i * sp, width: 0.5 });
  for (const x of [300, 550]) segments.push({ x1: x, y1: top, x2: x, y2: bottom, width: 0.8 });
  const glyphs: Glyph[] = [...text('Trumpet in Bb', 40, 30), ...text('Teste', 280, 30), g('&', 55, yOf(2)), g('#', 70, yOf(8)), g('4', 82, yOf(6)), g('4', 82, yOf(2))];
  const stem = (x: number, step: number) => segments.push({ x1: x + 6, y1: yOf(step), x2: x + 6, y2: yOf(step) - 17.5, width: 0.6 });
  // compasso 1: Mi Fá(♯ pela armadura) Sol Lá, semínimas
  [0, 1, 2, 3].forEach((step, i) => {
    const x = 100 + i * 50;
    glyphs.push(g('œ', x, yOf(step)));
    stem(x, step);
  });
  // compasso 2: Si Dó colcheias com viga, Ré mínima, pausa de semínima
  for (const [x, step] of [[320, 4], [350, 5]] as const) {
    glyphs.push(g('œ', x, yOf(step)));
    stem(x, step);
  }
  const beam = [{ x: 326, y: yOf(4) - 17.5 }, { x: 356, y: yOf(5) - 17.5 }, { x: 356, y: yOf(5) - 15 }, { x: 326, y: yOf(4) - 15 }];
  shapes.push({ points: beam, hasCurves: false, filled: true, stroked: false, bbox: { x0: 326, y0: Math.min(...beam.map((p) => p.y)), x1: 356, y1: Math.max(...beam.map((p) => p.y)) } });
  glyphs.push(g('˙', 400, yOf(6)));
  stem(400, 6);
  glyphs.push(g('Œ', 480, yOf(4)));
  return { width: 600, height: 800, glyphs, segments, shapes };
}

describe('importar PDF de partitura', () => {
  const r = interpret([page()]);
  const v = r.arrangement.voices[0]!;

  it('reconhece trompete em Si♭ e o título', () => {
    expect(r.summary).toMatchObject({ bars: 2, instrument: 'trompete', writtenTransposition: 2 });
    expect(r.arrangement.title).toBe('Teste');
  });

  it('lê alturas com a armadura (Fá♯) e guarda em som real', () => {
    expect(v.notes.map((n) => noteName(n.pitch + 2))).toEqual(['Mi4', 'Solb4', 'Sol4', 'La4', 'Si4', 'Do5', 'Re5']);
  });

  it('lê o ritmo: semínimas, colcheias pela viga, mínima e pausa', () => {
    expect(v.notes.map((n) => `${n.bar}:${n.start}+${n.dur}`)).toEqual(['b1:0+480', 'b1:480+480', 'b1:960+480', 'b1:1440+480', 'b2:0+240', 'b2:240+240', 'b2:480+960']);
    expect(r.issues).toEqual([]);
    expect(validateBars(r.arrangement)).toEqual([]);
  });
});

// PDF real (não vai para o repositório): PBTAB_TEST_PDF=/caminho/arquivo.pdf pnpm test
const real = process.env.PBTAB_TEST_PDF;
describe.skipIf(!real || !existsSync(real))('PDF real', () => {
  it('importa sem compassos quebrados', async () => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { importPdf } = await import('../src');
    const doc = await getDocument({ data: new Uint8Array(readFileSync(real!)) }).promise;
    const r = await importPdf(doc as never);
    expect(r.issues.filter((i) => i.message.includes('somam'))).toEqual([]);
  });
});

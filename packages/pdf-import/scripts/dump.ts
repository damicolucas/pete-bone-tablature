// Uso: npx tsx scripts/dump.ts arquivo.pdf [página] — lista textos (agrupados por linha) e traços.
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPage } from '../src/extract';
const doc = await getDocument({ data: new Uint8Array(readFileSync(process.argv[2]!)), fontExtraProperties: true }).promise;
const pn = Number(process.argv[3] ?? 1);
const c = await extractPage((await doc.getPage(pn)) as never);
const rows = new Map<number, typeof c.glyphs>();
for (const g of c.glyphs) {
  const k = Math.round(g.y / 3) * 3;
  rows.set(k, [...(rows.get(k) ?? []), g]);
}
const flat = (process.argv[4] ?? '') === 'flat';
for (const [y, gs] of [...rows].sort((a, b) => a[0] - b[0])) {
  gs.sort((a, b) => a.x - b.x);
  if (flat) {
    // texto + marcas de estilo: B negrito, O contorno, _ sublinhado, ^ barra em cima, cinza ·
    const segs = c.segments.filter((s) => Math.abs(s.y1 - s.y2) < 0.6);
    const mark = (g: (typeof gs)[0]) => {
      const cx = g.x + g.w / 2;
      const under = segs.some((s) => Math.min(s.x1, s.x2) <= cx && Math.max(s.x1, s.x2) >= cx && s.y1 > g.y && s.y1 < g.y + g.size * 0.35);
      const over = segs.some((s) => Math.min(s.x1, s.x2) <= cx && Math.max(s.x1, s.x2) >= cx && s.y1 < g.y - g.size * 0.6 && s.y1 > g.y - g.size * 1.1);
      return `${/Shadow/.test(g.font) ? 'S' : /Bold|Black|Heavy/.test(g.font) ? 'B' : ''}${g.mode ? 'O' + g.mode : ''}${under ? '_' : ''}${over ? '^' : ''}${g.fill && g.fill !== '#0d0d0d' && g.fill !== '#000000' ? '{' + g.fill + '}' : ''}`;
    };
    console.log(y.toFixed(0).padStart(4), (gs.find((g) => /[0-9A-G]/.test(g.ch)) ?? gs[0]!).font.replace(/^.*\+/, '').slice(0, 10).padEnd(10), Math.round(gs[0]!.size), gs.map((g) => g.ch + (/[0-9]/.test(g.ch) ? mark(g) : '')).join(''));
    continue;
  }
  console.log(y.toFixed(0).padStart(4), gs.map((g) => `${g.ch}[${g.font.replace(/^.*\+/, '').slice(0, 14)} ${g.size.toFixed(0)} m${g.mode} ${g.fill} x${g.x.toFixed(0)}]`).join(' '));
}
console.log('segments', c.segments.length, 'shapes', c.shapes.length);
for (const s of c.segments.filter((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) < 60)) console.log('h', s.x1.toFixed(0), s.x2.toFixed(0), s.y1.toFixed(1), s.width);
for (const s of c.shapes.filter((s) => s.filled && s.bbox.y1 - s.bbox.y0 < 4 && s.bbox.x1 - s.bbox.x0 < 40)) console.log('fillbar', s.bbox.x0.toFixed(0), s.bbox.x1.toFixed(0), s.bbox.y0.toFixed(1), s.bbox.y1.toFixed(1));

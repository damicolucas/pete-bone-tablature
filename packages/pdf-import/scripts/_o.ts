import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPage } from '../src/extract';
const hist = new Map<string, number>();
for (const f of process.argv.slice(2)) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(f)), fontExtraProperties: true }).promise;
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await extractPage((await doc.getPage(p)) as never);
    const segs = c.segments.filter((s) => Math.abs(s.y1 - s.y2) < 0.6);
    for (const g of c.glyphs.filter((g) => /[0-9]/.test(g.ch) && /Aptly/.test(g.font) && g.size > 18)) {
      const cx = g.x + g.w / 2;
      for (const sh of c.shapes) {
        const b = sh.bbox;
        if (b.x0 <= cx && b.x1 >= cx && b.y1 - b.y0 < g.size * 0.2 && Math.abs((b.y0 + b.y1) / 2 - g.y) < g.size * 1.3) {
          const k = `SHAPE ${(((b.y0 + b.y1) / 2 - g.y) / g.size).toFixed(2)} h${(b.y1 - b.y0).toFixed(1)} len${((b.x1 - b.x0) / g.size).toFixed(2)} f${sh.filled ? 1 : 0}s${sh.stroked ? 1 : 0} ${g.font.replace(/.*\+/, '')}`;
          hist.set(k, (hist.get(k) ?? 0) + 1);
        }
      }
      for (const s of segs) if (Math.min(s.x1, s.x2) <= cx && Math.max(s.x1, s.x2) >= cx && Math.abs(s.y1 - g.y) < g.size * 1.3) {
        const k = `${((s.y1 - g.y) / g.size).toFixed(2)} w${s.width.toFixed(1)} len${(Math.abs(s.x2 - s.x1) / g.size).toFixed(2)}`;
        hist.set(k, (hist.get(k) ?? 0) + 1);
      }
    }
  }
}
console.log([...hist].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${v}\t${k}`).join('\n'));

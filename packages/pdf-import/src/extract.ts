/**
 * Lê uma página de PDF com pdf.js e devolve o que está desenhado nela:
 * cada caractere (com fonte e posição), cada traço e cada forma preenchida.
 * Coordenadas em pontos, com y crescendo para BAIXO (como na tela).
 *
 * Funciona para PDFs gerados por programas de partitura (Sibelius, MuseScore,
 * Finale, Dorico), que desenham as notas com uma fonte musical. Não serve
 * para partitura escaneada ou foto (isso exige reconhecimento óptico).
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import { OPS } from 'pdfjs-dist';

export interface Glyph {
  ch: string;
  font: string;
  /** Ponto de referência do caractere (linha de base, à esquerda). */
  x: number;
  y: number;
  size: number;
  /** Largura do caractere (avanço), em pontos. */
  w: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

export interface Shape {
  /** Contorno (pontos do caminho, sem curvas). */
  points: { x: number; y: number }[];
  hasCurves: boolean;
  filled: boolean;
  stroked: boolean;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface PageContent {
  width: number;
  height: number;
  glyphs: Glyph[];
  /** Segmentos retos de caminhos com traço (linhas de pauta, hastes, barras). */
  segments: Segment[];
  /** Todos os caminhos, com o que foi preenchido (vigas de colcheia, ligaduras). */
  shapes: Shape[];
}

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m: M, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });

export async function extractPage(page: PDFPageProxy): Promise<PageContent> {
  const [, , width, height] = page.view as [number, number, number, number];
  const ol = await page.getOperatorList();
  const glyphs: Glyph[] = [];
  const segments: Segment[] = [];
  const shapes: Shape[] = [];

  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: { ctm: M; lw: number }[] = [];
  let lineWidth = 1;
  let tm: M = [1, 0, 0, 1, 0, 0];
  let tlm: M = [1, 0, 0, 1, 0, 0];
  let fontName = '';
  let fontSize = 1;
  type Pending = { pts: { x: number; y: number }[]; subpaths: { x: number; y: number }[][]; curves: boolean };
  let pending = null as Pending | null;

  const fontNames = new Map<string, string>();
  const realFont = (ref: string) => {
    if (!fontNames.has(ref)) {
      let name = ref;
      try {
        const f = page.commonObjs.get(ref) as { name?: string } | undefined;
        if (f?.name) name = f.name;
      } catch {
        /* fonte ainda não carregada */
      }
      fontNames.set(ref, name.replace(/^[A-Z]{6}\+/, ''));
    }
    return fontNames.get(ref)!;
  };

  const flip = (p: { x: number; y: number }) => ({ x: p.x, y: height - p.y });

  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    const args = ol.argsArray[i] as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, lw: lineWidth });
        break;
      case OPS.restore: {
        const s = stack.pop();
        if (s) {
          ctm = s.ctm;
          lineWidth = s.lw;
        }
        break;
      }
      case OPS.transform:
        ctm = mul(args as M, ctm);
        break;
      case OPS.setLineWidth:
        lineWidth = args[0] as number;
        break;
      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setFont:
        fontName = realFont(args[0] as string);
        fontSize = args[1] as number;
        break;
      case OPS.setTextMatrix:
        tm = tlm = args as M;
        break;
      case OPS.moveText:
        tlm = mul([1, 0, 0, 1, args[0] as number, args[1] as number], tlm);
        tm = tlm;
        break;
      case OPS.showText: {
        const trm = mul(tm, ctm);
        const scale = Math.hypot(trm[2], trm[3]) * fontSize;
        let adv = 0;
        for (const g of args[0] as ({ unicode: string; width: number } | number)[]) {
          if (typeof g === 'number') {
            adv -= (g / 1000) * fontSize;
            continue;
          }
          const p = flip(apply(trm, adv, 0));
          if (g.unicode.trim()) glyphs.push({ ch: g.unicode, font: fontName, x: p.x, y: p.y, size: scale, w: (g.width / 1000) * scale });
          adv += (g.width / 1000) * fontSize;
        }
        break;
      }
      case OPS.constructPath: {
        const [ops, coords] = args as [number[], number[]];
        let k = 0;
        const prev = pending as Pending | null;
        const subpaths: { x: number; y: number }[][] = prev?.subpaths ?? [];
        let cur: { x: number; y: number }[] = subpaths.at(-1) ?? [];
        let curves: boolean = prev?.curves ?? false;
        const pt = (x: number, y: number) => flip(apply(ctm, x, y));
        for (const op of ops) {
          if (op === OPS.moveTo) {
            cur = [pt(coords[k]!, coords[k + 1]!)];
            subpaths.push(cur);
            k += 2;
          } else if (op === OPS.lineTo) {
            cur.push(pt(coords[k]!, coords[k + 1]!));
            k += 2;
          } else if (op === OPS.curveTo) {
            curves = true;
            cur.push(pt(coords[k + 4]!, coords[k + 5]!));
            k += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            curves = true;
            cur.push(pt(coords[k + 2]!, coords[k + 3]!));
            k += 4;
          } else if (op === OPS.rectangle) {
            const [x, y, w, h] = [coords[k]!, coords[k + 1]!, coords[k + 2]!, coords[k + 3]!];
            cur = [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h), pt(x, y)];
            subpaths.push(cur);
            k += 4;
          } else if (op === OPS.closePath) {
            if (cur.length) cur.push(cur[0]!);
          }
        }
        pending = { pts: subpaths.flat(), subpaths, curves };
        break;
      }
      case OPS.stroke:
      case OPS.closeStroke:
      case OPS.fill:
      case OPS.eoFill:
      case OPS.fillStroke:
      case OPS.eoFillStroke:
      case OPS.closeFillStroke:
      case OPS.closeEOFillStroke:
      case OPS.endPath: {
        if (pending && fn !== OPS.endPath) {
          const stroked = fn !== OPS.fill && fn !== OPS.eoFill;
          const filled = fn !== OPS.stroke && fn !== OPS.closeStroke;
          const w = lineWidth * Math.hypot(ctm[0], ctm[1]);
          const xs = pending.pts.map((p) => p.x);
          const ys = pending.pts.map((p) => p.y);
          shapes.push({
            points: pending.pts,
            hasCurves: pending.curves,
            filled,
            stroked,
            bbox: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
          });
          if (stroked && !pending.curves) {
            for (const sp of pending.subpaths)
              for (let j = 1; j < sp.length; j++) segments.push({ x1: sp[j - 1]!.x, y1: sp[j - 1]!.y, x2: sp[j]!.x, y2: sp[j]!.y, width: w });
          }
        }
        pending = null;
        break;
      }
    }
  }
  return { width, height, glyphs, segments, shapes };
}

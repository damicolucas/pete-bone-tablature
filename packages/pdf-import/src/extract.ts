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
  /** Modo de desenho do texto (0 preenchido, 1 só contorno, 2 preenchido + contorno…). */
  mode?: number;
  /** Cor do preenchimento (#rrggbb), quando o PDF informa. */
  fill?: string;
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
  let textMode = 0;
  let fill = '#000000';
  let charSpacing = 0;
  let wordSpacing = 0;
  let hScale = 1;
  let leading = 0;
  const gstack: { textMode: number; fill: string }[] = [];
  type Pending = { pts: { x: number; y: number }[]; subpaths: { x: number; y: number }[][]; curves: boolean };
  let pending = null as Pending | null;

  const fontNames = new Map<string, string>();
  // nomes de glifo da /Differences (ex.: "two.tab") quando a fonte não traz Unicode
  const glyphNames = new Map<string, (string | null)[]>();
  let names: (string | null)[] = [];
  const realFont = (ref: string) => {
    if (!fontNames.has(ref)) {
      let name = ref;
      try {
        const f = page.commonObjs.get(ref) as { name?: string; differences?: (string | null)[] } | undefined;
        if (f?.name) name = f.name;
        if (f?.differences?.length) glyphNames.set(ref, f.differences);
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
        gstack.push({ textMode, fill });
        break;
      case OPS.restore: {
        const g = gstack.pop();
        if (g) ({ textMode, fill } = g);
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
        names = glyphNames.get(args[0] as string) ?? [];
        fontSize = args[1] as number;
        break;
      case OPS.setTextRenderingMode:
        textMode = args[0] as number;
        break;
      case OPS.setFillRGBColor:
        fill = typeof args[0] === 'string' ? (args[0] as string) : rgbHex(args as number[]);
        break;
      case OPS.setFillGray:
        fill = rgbHex([args[0] as number, args[0] as number, args[0] as number]);
        break;
      case OPS.setFillCMYKColor: {
        const [c, m, y, k] = args as number[];
        fill = rgbHex([(1 - c!) * (1 - k!), (1 - m!) * (1 - k!), (1 - y!) * (1 - k!)]);
        break;
      }
      case OPS.setCharSpacing:
        charSpacing = args[0] as number;
        break;
      case OPS.setWordSpacing:
        wordSpacing = args[0] as number;
        break;
      case OPS.setHScale:
        hScale = (args[0] as number) / 100;
        break;
      case OPS.setLeading:
        leading = args[0] as number;
        break;
      case OPS.setLeadingMoveText:
        leading = -(args[1] as number);
        tlm = mul([1, 0, 0, 1, args[0] as number, args[1] as number], tlm);
        tm = tlm;
        break;
      case OPS.nextLine:
        tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
        tm = tlm;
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
        for (const g of args[0] as ({ unicode: string; width: number; originalCharCode?: number; fontChar?: string } | number)[]) {
          if (typeof g === 'number') {
            adv -= (g / 1000) * fontSize * hScale;
            continue;
          }
          const p = flip(apply(trm, adv, 0));
          // fontes sem tabela Unicode (comum no Illustrator): usa o código do caractere
          const code = g.originalCharCode ?? 0;
          const ch = g.unicode.trim() && g.unicode.charCodeAt(0) >= 32 ? g.unicode : charFromName(names[code]) ?? (code > 32 ? String.fromCharCode(code) : '');
          if (ch) glyphs.push({ ch, font: fontName, x: p.x, y: p.y, size: scale, w: (g.width / 1000) * scale * hScale, mode: textMode, fill });
          adv += ((g.width / 1000) * fontSize + charSpacing + (g.unicode === ' ' ? wordSpacing : 0)) * hScale;
        }
        // o próximo texto continua de onde este parou (Illustrator escreve em pedaços)
        tm = mul([1, 0, 0, 1, adv, 0], tm);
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

function rgbHex(c: number[]): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(1, v > 1 ? v / 255 : v)) * 255).toString(16).padStart(2, '0');
  return `#${h(c[0] ?? 0)}${h(c[1] ?? 0)}${h(c[2] ?? 0)}`;
}

const NAMED: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  hyphen: '-', period: '.', comma: ',', asciitilde: '~', slash: '/', bar: '|', parenleft: '(', parenright: ')',
  quotedblleft: '“', quotedblright: '”', ellipsis: '…', colon: ':', numbersign: '#', flat: '♭', sharp: '♯', endash: '–', emdash: '—',
};
/** "two.tab" → "2"; "A.sc" → "A". */
function charFromName(name: string | null | undefined): string | undefined {
  if (!name) return undefined;
  const base = name.split('.')[0]!;
  if (NAMED[base]) return NAMED[base];
  if (/^[A-Za-z]$/.test(base)) return base;
  if (/^uni[0-9A-F]{4}$/.test(base)) return String.fromCharCode(parseInt(base.slice(3), 16));
  return undefined;
}

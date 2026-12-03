/**
 * Interpreta o conteúdo extraído de um PDF de partitura (fonte musical Opus/
 * Sibelius e compatíveis) e monta um Arrangement.
 *
 * Passos: pautas → barras de compasso → cabeças de nota, pausas, pontos,
 * acidentes, armaduras, fórmulas, andamentos → hastes, vigas e bandeirolas
 * (duração) → ligaduras de prolongamento → compassos com tempo de início.
 * Tudo o que não fecha vira um aviso, para revisar no app.
 */
import { PPQ, slugify, ticksPerBar, type Arrangement, type Bar, type ImportIssue, type ImportResult, type Instrument, type Meter, type NoteEvent, type Section } from '@pbtab/core';
import type { Glyph, PageContent, Shape } from './extract';

export type { ImportIssue, ImportResult };

/* ---------- vocabulário da fonte musical (Opus, usada pelo Sibelius) ---------- */
const HEAD_BLACK = new Set(['œ']);
const HEAD_HALF = new Set(['˙']);
const HEAD_WHOLE = new Set(['w']);
const RESTS: Record<string, number> = { '∑': -1, '—': -1, Ó: 2, Œ: 1, '‰': 0.5, '≈': 0.25, '®': 0.125 };
const FLAGS: Record<string, number> = { J: 1, j: 1, R: 2, r: 2 };
const DOTS = new Set(['™', 'k']);
const ACC: Record<string, number> = { '#': 1, b: -1, n: 0 };
const CLEF_TREBLE = '&';
const CLEF_BASS = '?';
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B (índices C=0..B=6)
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F
const SEMI = [0, 2, 4, 5, 7, 9, 11];

const isMusicFont = (f: string) => /opus|maestro|bravura|leland|emmentaler|petrucci|jazz|reprise/i.test(f) && !/text/i.test(f);
const isMusicTextFont = (f: string) => /opus.*text|text.*opus|maestro.*text|leland\s*text|bravura\s*text|petaluma\s*text/i.test(f);

/**
 * Fontes SMuFL (MuseScore 4: Leland; Dorico: Bravura) usam códigos da área privada.
 * Traduz para os caracteres das fontes Opus/Sibelius, que o leitor já entende.
 */
const SMUFL: Record<number, string> = {
  0xe050: '&', 0xe062: '?',
  0xe0a2: 'w', 0xe0a3: '˙', 0xe0a4: 'œ',
  0xe4e3: '∑', 0xe4e4: 'Ó', 0xe4e5: 'Œ', 0xe4e6: '‰', 0xe4e7: '≈', 0xe4e8: '®',
  0xe240: 'J', 0xe241: 'j', 0xe242: 'R', 0xe243: 'r',
  0xe1e7: '™',
  0xe260: 'b', 0xe261: 'n', 0xe262: '#',
  0xe080: '0', 0xe081: '1', 0xe082: '2', 0xe083: '3', 0xe084: '4', 0xe085: '5', 0xe086: '6', 0xe087: '7', 0xe088: '8', 0xe089: '9',
  0xe883: '3',
  0xeca5: 'q', 0xeca7: 'e', 0xeca3: 'h', 0xe1d5: 'q', 0xe1d7: 'e', 0xe1d3: 'h',
};
function normalizeSmufl(pages: PageContent[]): PageContent[] {
  return pages.map((p) => ({
    ...p,
    glyphs: p.glyphs.map((g) => {
      const code = g.ch.codePointAt(0) ?? 0;
      const ch = code >= 0xe000 && code <= 0xf8ff ? SMUFL[code] : undefined;
      if (!ch) return g;
      // texto musical (andamento, tercina) vira a fonte de texto; o resto, fonte de notas no padrão Opus
      const text = /text/i.test(g.font) || code === 0xe883;
      return { ...g, ch, font: text ? 'Opus Text (SMuFL)' : 'Opus (SMuFL)' };
    }),
  }));
}

interface Staff {
  top: number;
  bottom: number;
  sp: number;
  x0: number;
  x1: number;
  clef: 'treble' | 'bass';
  barlines: number[];
  /** Linha começa com barra dupla etc.: não usado por enquanto. */
}

interface Head {
  x: number;
  y: number;
  step: number;
  kind: 'black' | 'half' | 'whole';
  staff: Staff;
  acc?: number;
  stemX?: number;
  stemEnd?: number;
  beams: number;
  flags: number;
  dots: number;
  tuplet?: number;
  tieNext?: boolean;
}

interface Rest {
  x: number;
  y: number;
  beats: number;
  dots: number;
  staff: Staff;
  tuplet?: number;
}

export function interpret(input: PageContent[]): ImportResult {
  const pages = normalizeSmufl(input);
  const issues: ImportIssue[] = [];
  const staves: { staff: Staff; page: PageContent }[] = [];
  for (const page of pages) for (const staff of findStaves(page)) staves.push({ staff, page });
  if (!staves.length) throw new Error('Não encontrei pautas neste PDF. Ele foi gerado por um programa de partitura? Partitura escaneada ou foto ainda não é suportada.');

  const meta = headerText(pages[0]!, staves[0]!.staff);
  const instrument: Instrument = /trombone|bone|tbn/i.test(meta.instrument) ? 'trombone' : 'trompete';
  // Trompete em Si♭: a partitura está escrita um tom acima do som real.
  const writtenTransposition = /\bin\s*b|b♭|bb\b|si\s*b/i.test(meta.instrument) ? 2 : instrument === 'trompete' ? 2 : 0;

  // Estado que atravessa as pautas
  let key = 0; // >0 sustenidos, <0 bemóis
  let meter: Meter | null = null;
  let barNo = 0;
  const bars: BarDraft[] = [];
  let pendingMeter: Meter | null = null;
  let pendingKey: number | null = null;

  for (const { staff, page } of staves) {
    const g = page.glyphs.filter((x) => x.y > staff.top - 9 * staff.sp && x.y < staff.bottom + 9 * staff.sp);
    const music = g.filter((x) => isMusicFont(x.font));
    const heads = music.filter((x) => (HEAD_BLACK.has(x.ch) || HEAD_HALF.has(x.ch) || HEAD_WHOLE.has(x.ch)) && near(x, staff));
    const headX = heads.map((h) => h.x);

    // clave
    const clef = music.find((x) => x.ch === CLEF_BASS && x.x < staff.x0 + 6 * staff.sp) ? 'bass' : 'treble';
    staff.clef = clef;

    // fórmulas de compasso: dois algarismos empilhados na mesma coluna
    const digits = music.filter((x) => /^\d$/.test(x.ch) && x.y >= staff.top - staff.sp && x.y <= staff.bottom + staff.sp);
    const meters: { x: number; m: Meter }[] = [];
    for (const d of digits) {
      const below = digits.find((o) => o !== d && Math.abs(o.x - d.x) < staff.sp * 0.8 && o.y - d.y > staff.sp * 1.5 && o.y - d.y < staff.sp * 2.5);
      if (below) meters.push({ x: d.x, m: { beats: Number(d.ch), unit: Number(below.ch) as 2 | 4 | 8 } });
    }

    // acidentes: grudados numa nota (mesma altura, logo à esquerda) ou parte de armadura
    const accs = music.filter((x) => x.ch in ACC && x.y > staff.top - 3 * staff.sp && x.y < staff.bottom + 3 * staff.sp);
    const keyGroups: { x: number; count: number }[] = [];
    for (const a of accs) {
      const step = stepOf(a, staff);
      const target = heads.find((h) => h.x > a.x && h.x - a.x < 2.6 * staff.sp && stepOf(h, staff) === step);
      if (target) continue;
      const grp = keyGroups.find((k) => Math.abs(k.x - a.x) < 3 * staff.sp);
      const signed = a.ch === '#' ? 1 : a.ch === 'b' ? -1 : 0;
      if (grp) {
        grp.count += signed;
        grp.x = Math.max(grp.x, a.x);
      } else keyGroups.push({ x: a.x, count: signed });
    }

    // barras de compasso desta pauta (inclui o início e o fim da pauta)
    const lines = [...staff.barlines].sort((a, b) => a - b);
    const firstContent = Math.min(...[...headX, ...music.filter((x) => x.ch in RESTS).map((x) => x.x), staff.x1]);
    // armadura/fórmula do começo da linha
    for (const k of keyGroups) if (k.x < firstContent) pendingKey = k.count;
    for (const m of meters) if (m.x < firstContent) pendingMeter = m.m;
    const bounds = [staff.x0, ...lines.filter((x) => x > firstContent - staff.sp && x < staff.x1 - 0.5 * staff.sp)];
    const lastLine = lines.at(-1) ?? staff.x1;
    bounds.push(Math.max(lastLine, staff.x1));

    // elementos com tempo
    const H: Head[] = heads.map((h) => ({
      x: h.x,
      y: h.y,
      step: stepOf(h, staff),
      kind: HEAD_BLACK.has(h.ch) ? 'black' : HEAD_HALF.has(h.ch) ? 'half' : 'whole',
      staff,
      beams: 0,
      flags: 0,
      dots: 0,
    }));
    for (const a of accs) {
      const step = stepOf(a, staff);
      const t = H.filter((h) => h.x > a.x && h.x - a.x < 2.6 * staff.sp && h.step === step).sort((p, q) => p.x - q.x)[0];
      if (t) t.acc = ACC[a.ch];
    }
    const R: Rest[] = music
      .filter((x) => x.ch in RESTS && x.y > staff.top - staff.sp && x.y < staff.bottom + staff.sp)
      .map((x) => ({ x: x.x, y: x.y, beats: RESTS[x.ch]!, dots: 0, staff }));

    attachStems(H, page, staff);
    attachBeams(H, page.shapes, staff);
    for (const f of music.filter((x) => x.ch in FLAGS)) {
      const h = H.filter((k) => k.stemX !== undefined && Math.abs(f.x - k.stemX!) < 1.2 * staff.sp).sort((p, q) => Math.abs(f.x - p.stemX!) - Math.abs(f.x - q.stemX!))[0];
      if (h) h.flags = Math.max(h.flags, FLAGS[f.ch]!);
    }
    for (const d of g.filter((x) => DOTS.has(x.ch) && /opus/i.test(x.font) && x.y > staff.top - staff.sp && x.y < staff.bottom + staff.sp)) {
      const cands = [...H.map((h) => ({ o: h as Head | Rest, x: h.x })), ...R.map((r) => ({ o: r as Head | Rest, x: r.x }))]
        .filter((c) => c.x < d.x && d.x - c.x < 3.5 * staff.sp)
        .sort((p, q) => q.x - p.x);
      if (cands[0]) cands[0].o.dots = Math.max(cands[0].o.dots, 1);
    }
    // quiálteras: "3" isolado (fonte de texto musical) aplica-se às 3 figuras mais próximas
    for (const t of page.glyphs.filter((x) => x.ch === '3' && isMusicTextFont(x.font) && x.y > staff.top - 8 * staff.sp && x.y < staff.bottom + 8 * staff.sp)) {
      const pool = [...H.map((h) => h as Head | Rest), ...R].sort((p, q) => Math.abs(p.x - t.x) - Math.abs(q.x - t.x));
      const xs = [...new Set(pool.map((p) => Math.round(p.x)))].slice(0, 3);
      for (const p of pool) if (xs.includes(Math.round(p.x))) p.tuplet = 2 / 3;
    }
    attachTies(H, page.shapes, staff);

    // tempo e nomes de seção (texto acima da pauta)
    const tempos = tempoMarks(page, staff);
    const names = sectionNames(page, staff);

    for (let b = 0; b + 1 < bounds.length; b++) {
      const x0 = bounds[b]!;
      const x1 = bounds[b + 1]!;
      const inBar = <T extends { x: number }>(arr: T[]) => arr.filter((e) => e.x >= x0 && e.x < x1);
      const evH = inBar(H);
      const evR = inBar(R);
      if (!evH.length && !evR.length) continue;
      // mudanças que valem a partir deste compasso
      for (const m of meters) if (m.x < x0 + 2 * staff.sp && m.x >= (bounds[b - 1] ?? -Infinity)) pendingMeter = m.m;
      for (const k of keyGroups) if (k.x < x0 + 2 * staff.sp && k.x >= (bounds[b - 1] ?? -Infinity) - staff.sp) pendingKey = k.count;
      if (pendingMeter) meter = pendingMeter;
      if (pendingKey !== null) key = pendingKey;
      pendingMeter = null;
      pendingKey = null;
      if (!meter) {
        meter = { beats: 4, unit: 4 };
        issues.push({ bar: barNo + 1, message: 'Não achei a fórmula de compasso no começo; usei 4/4.' });
      }
      barNo++;
      const events = buildEvents(evH, evR, key, staff);
      const tempo = tempos.find((t) => t.x >= x0 - 3 * staff.sp && t.x < x1)?.bpm;
      const name = names.find((t) => t.x >= x0 - 3 * staff.sp && t.x < x1)?.text;
      bars.push({ no: barNo, meter, tempo, name, events });
    }
    // fórmulas/armaduras de cortesia no fim da linha valem para a próxima
    for (const m of meters) if (m.x > (bounds.at(-2) ?? 0) && m.x > lastLine - 3 * staff.sp) pendingMeter = m.m;
    for (const k of keyGroups) if (k.x > lastLine - 6 * staff.sp && k.x > firstContent) pendingKey = k.count;
  }

  return assemble(bars, meta, instrument, writtenTransposition, issues);
}

/* ---------------- pautas ---------------- */

function findStaves(page: PageContent): Staff[] {
  const hs = page.segments.filter((s) => Math.abs(s.y1 - s.y2) < 0.05 && Math.abs(s.x2 - s.x1) > page.width * 0.15);
  const rows = new Map<number, { y: number; x0: number; x1: number }>();
  for (const s of hs) {
    const y = Math.round(s.y1 * 10) / 10;
    const r = rows.get(y) ?? { y, x0: Infinity, x1: -Infinity };
    r.x0 = Math.min(r.x0, s.x1, s.x2);
    r.x1 = Math.max(r.x1, s.x1, s.x2);
    rows.set(y, r);
  }
  const ys = [...rows.values()].sort((a, b) => a.y - b.y);
  const out: Staff[] = [];
  for (let i = 0; i + 4 < ys.length; ) {
    const five = ys.slice(i, i + 5);
    const gaps = five.slice(1).map((r, k) => r.y - five[k]!.y);
    const sp = gaps.reduce((a, b) => a + b, 0) / 4;
    if (gaps.every((gp) => Math.abs(gp - sp) < sp * 0.12)) {
      const top = five[0]!.y;
      const bottom = five[4]!.y;
      const x0 = Math.min(...five.map((r) => r.x0));
      const x1 = Math.max(...five.map((r) => r.x1));
      const barlines = page.segments
        // barra de compasso toca exatamente a 1ª e a 5ª linha; haste comprida chega perto, mas não exata
        .filter((s) => Math.abs(s.x1 - s.x2) < 0.05 && Math.abs(Math.min(s.y1, s.y2) - top) < sp * 0.1 && Math.abs(Math.max(s.y1, s.y2) - bottom) < sp * 0.1)
        .filter((s) => !touchesHead(page, s.x1, top, bottom, sp))
        .map((s) => s.x1);
      // barras grossas (final, dupla) desenhadas como retângulo preenchido
      for (const sh of page.shapes)
        if (sh.filled && !sh.hasCurves && Math.abs(sh.bbox.y0 - top) < sp * 0.2 && Math.abs(sh.bbox.y1 - bottom) < sp * 0.2 && sh.bbox.x1 - sh.bbox.x0 < sp) barlines.push((sh.bbox.x0 + sh.bbox.x1) / 2);
      out.push({ top, bottom, sp, x0, x1, clef: 'treble', barlines: dedupe(barlines, sp * 0.3) });
      i += 5;
    } else i++;
  }
  return out;
}

/** Um traço vertical encostado numa cabeça de nota é haste, não barra. */
function touchesHead(page: PageContent, x: number, top: number, bottom: number, sp: number): boolean {
  return page.glyphs.some(
    (g) => isMusicFont(g.font) && (HEAD_BLACK.has(g.ch) || HEAD_HALF.has(g.ch)) && x > g.x - 0.6 && x < g.x + 1.6 * sp && g.y > top - sp && g.y < bottom + sp && (Math.abs(g.y - top) < sp * 0.9 || Math.abs(g.y - bottom) < sp * 0.9),
  );
}

const dedupe = (xs: number[], tol: number) =>
  xs
    .sort((a, b) => a - b)
    .filter((x, i, arr) => i === 0 || x - arr[i - 1]! > tol);

const near = (g: Glyph, s: Staff) => g.y > s.top - 6 * s.sp && g.y < s.bottom + 6 * s.sp;
/** Posição vertical em meios-espaços acima da linha de baixo da pauta. */
const stepOf = (g: { y: number }, s: Staff) => Math.round((s.bottom - g.y) / (s.sp / 2));

/* ---------------- hastes, vigas, bandeirolas, ligaduras ---------------- */

function attachStems(H: Head[], page: PageContent, s: Staff) {
  const verts = page.segments.filter((v) => Math.abs(v.x1 - v.x2) < 0.05 && Math.abs(v.y1 - v.y2) > s.sp * 1.5 && !s.barlines.some((b) => Math.abs(b - v.x1) < 0.1));
  for (const h of H) {
    if (h.kind === 'whole') continue;
    const cand = verts.filter((v) => v.x1 > h.x - 0.5 && v.x1 < h.x + 1.6 * s.sp && (Math.abs(v.y1 - h.y) < s.sp * 0.8 || Math.abs(v.y2 - h.y) < s.sp * 0.8));
    const best = cand.sort((a, b) => Math.abs(a.y1 - a.y2) - Math.abs(b.y1 - b.y2)).at(-1);
    if (best) {
      h.stemX = best.x1;
      h.stemEnd = Math.abs(best.y1 - h.y) < Math.abs(best.y2 - h.y) ? best.y2 : best.y1;
    }
  }
}

/** y de uma viga (polígono inclinado) na posição x. */
function beamYAt(sh: Shape, x: number): number {
  const pts = sh.points;
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const left = pts.filter((p) => Math.abs(p.x - minX) < 0.5);
  const right = pts.filter((p) => Math.abs(p.x - maxX) < 0.5);
  const yl = left.reduce((a, p) => a + p.y, 0) / left.length;
  const yr = right.reduce((a, p) => a + p.y, 0) / right.length;
  if (maxX - minX < 0.01) return yl;
  return yl + ((x - minX) / (maxX - minX)) * (yr - yl);
}

function attachBeams(H: Head[], shapes: Shape[], s: Staff) {
  const beams = shapes.filter(
    (sh) =>
      sh.filled &&
      !sh.hasCurves &&
      sh.bbox.x1 - sh.bbox.x0 > s.sp * 0.6 &&
      sh.bbox.y1 - sh.bbox.y0 < s.sp * 2.5 &&
      sh.bbox.y0 > s.top - 8 * s.sp &&
      sh.bbox.y1 < s.bottom + 8 * s.sp &&
      !(Math.abs(sh.bbox.y0 - s.top) < s.sp * 0.2 && Math.abs(sh.bbox.y1 - s.bottom) < s.sp * 0.2),
  );
  for (const h of H) {
    if (h.stemX === undefined || h.stemEnd === undefined) continue;
    const ys = beams
      .filter((b) => h.stemX! >= b.bbox.x0 - 0.8 && h.stemX! <= b.bbox.x1 + 0.8)
      .map((b) => beamYAt(b, h.stemX!))
      .filter((y) => Math.abs(y - h.stemEnd!) < s.sp * 2.2);
    h.beams = dedupe(ys, s.sp * 0.35).length;
  }
}

function attachTies(H: Head[], shapes: Shape[], s: Staff) {
  const curves = shapes.filter((sh) => sh.filled && sh.hasCurves && sh.bbox.y0 > s.top - 6 * s.sp && sh.bbox.y1 < s.bottom + 6 * s.sp);
  const sorted = [...H].sort((a, b) => a.x - b.x);
  for (const c of curves) {
    const midY = (c.bbox.y0 + c.bbox.y1) / 2;
    const left = sorted.filter((h) => Math.abs(h.x - c.bbox.x0) < 1.6 * s.sp && Math.abs(h.y - midY) < 1.8 * s.sp);
    for (const a of left) {
      const b = sorted.find((h) => h.x > a.x + s.sp && h.step === a.step && Math.abs(h.x - c.bbox.x1) < 2 * s.sp);
      const between = sorted.filter((h) => h.x > a.x + 0.5 && b && h.x < b.x - 0.5 && h.step !== a.step);
      if (b && between.length === 0) a.tieNext = true;
      else if (!b && c.bbox.x1 > s.x1 - 3 * s.sp) a.tieNext = true; // continua na próxima linha
    }
  }
}

/* ---------------- eventos do compasso ---------------- */

interface BarDraft {
  no: number;
  meter: Meter;
  tempo?: number;
  name?: string;
  events: Ev[];
}

interface Ev {
  x: number;
  beats: number;
  pitches: number[]; // vazio = pausa
  /** Começou ligada à nota anterior. */
  tieNext: boolean;
  wholeBarRest?: boolean;
}

function buildEvents(H: Head[], R: Rest[], key: number, s: Staff): Ev[] {
  const accState = new Map<number, number>();
  const keyAcc = (letter: number) => (key > 0 && SHARP_ORDER.slice(0, key).includes(letter) ? 1 : key < 0 && FLAT_ORDER.slice(0, -key).includes(letter) ? -1 : 0);
  const base = s.clef === 'treble' ? 4 * 7 + 2 : 2 * 7 + 4; // E4 / G2 na linha de baixo
  const pitchOf = (h: Head) => {
    const d = base + h.step;
    const letter = ((d % 7) + 7) % 7;
    const oct = Math.floor(d / 7);
    if (h.acc !== undefined) accState.set(d, h.acc);
    const a = accState.has(d) ? accState.get(d)! : keyAcc(letter);
    return (oct + 1) * 12 + SEMI[letter]! + a;
  };
  const durOf = (h: Head) => {
    let b = h.kind === 'whole' ? 4 : h.kind === 'half' ? 2 : 1 / 2 ** Math.max(h.beams, h.flags);
    if (h.dots) b *= 1.5;
    if (h.tuplet) b *= h.tuplet;
    return b;
  };

  // agrupa cabeças da mesma coluna (acorde)
  const cols: Head[][] = [];
  for (const h of [...H].sort((a, b) => a.x - b.x)) {
    const c = cols.find((col) => Math.abs(col[0]!.x - h.x) < s.sp * 0.6 || (col[0]!.stemX !== undefined && col[0]!.stemX === h.stemX));
    if (c) c.push(h);
    else cols.push([h]);
  }
  const ev: Ev[] = cols.map((col) => {
    const sorted = col.sort((a, b) => b.step - a.step); // de cima para baixo
    const main = sorted.find((h) => h.dots || h.beams || h.flags) ?? sorted[0]!;
    return { x: Math.min(...col.map((h) => h.x)), beats: durOf(main), pitches: sorted.map(pitchOf), tieNext: sorted.some((h) => h.tieNext) };
  });
  for (const r of R) {
    let b = r.beats;
    if (b > 0) {
      if (r.dots) b *= 1.5;
      if (r.tuplet) b *= r.tuplet;
    }
    ev.push({ x: r.x, beats: b, pitches: [], tieNext: false, wholeBarRest: r.beats < 0 });
  }
  return ev.sort((a, b) => a.x - b.x);
}

/* ---------------- texto: cabeçalho, andamento, seções ---------------- */

function words(glyphs: Glyph[]): { text: string; x: number; y: number; size: number }[] {
  // 1) faixas de mesma linha de base
  const bands: Glyph[][] = [];
  for (const g of [...glyphs].sort((a, b) => a.y - b.y)) {
    const band = bands.find((b) => Math.abs(b[0]!.y - g.y) < g.size * 0.3);
    if (band) band.push(g);
    else bands.push([g]);
  }
  // 2) em cada faixa, da esquerda para a direita; quebra em palavras/frases pelo espaço
  const out: { text: string; x: number; y: number; size: number }[] = [];
  for (const band of bands) {
    band.sort((a, b) => a.x - b.x);
    let cur: { text: string; x: number; y: number; size: number; lastX: number } | null = null;
    for (const g of band) {
      // lastX = onde termina o caractere anterior; um vão maior que ~1/6 do corpo é espaço
      if (cur && g.x - cur.lastX < g.size * 1.2) {
        if (g.x - cur.lastX > g.size * 0.15) cur.text += ' ';
        cur.text += g.ch;
        cur.lastX = g.x + g.w;
      } else {
        if (cur) out.push(cur);
        cur = { text: g.ch, x: g.x, y: g.y, size: g.size, lastX: g.x + g.w };
      }
    }
    if (cur) out.push(cur);
  }
  return out.map(({ text, x, y, size }) => ({ text: text.replace(/\s+/g, ' ').trim(), x, y, size }));
}

function headerText(page: PageContent, first: Staff) {
  const above = page.glyphs.filter((g) => !isMusicFont(g.font) && !isMusicTextFont(g.font) && g.y < first.top - 10 * first.sp);
  const ws = words(above);
  const left = ws.filter((w) => w.x < page.width * 0.3).sort((a, b) => a.y - b.y)[0];
  const center = ws.filter((w) => w.x >= page.width * 0.3 && w.x < page.width * 0.7).sort((a, b) => b.size - a.size || a.y - b.y)[0];
  return { instrument: left?.text ?? '', title: center?.text ?? left?.text ?? 'Partitura importada' };
}

function tempoMarks(page: PageContent, s: Staff): { x: number; bpm: number }[] {
  const out: { x: number; bpm: number }[] = [];
  const qs = page.glyphs.filter((g) => isMusicTextFont(g.font) && /[qhe]/.test(g.ch) && g.y < s.top && g.y > s.top - 9 * s.sp);
  for (const q of qs) {
    const right = page.glyphs.filter((g) => Math.abs(g.y - q.y) < q.size * 0.4 && g.x > q.x && g.x < q.x + q.size * 3).sort((a, b) => a.x - b.x);
    const txt = right.map((g) => g.ch).join('');
    const m = /^([.™]?)\s*=\s*(\d+)/.exec(txt);
    if (!m) continue;
    const unit = q.ch === 'h' ? 2 : q.ch === 'e' ? 0.5 : 1;
    const dotted = m[1] ? 1.5 : 1;
    out.push({ x: q.x, bpm: Number(m[2]) * unit * dotted });
  }
  return out;
}

function sectionNames(page: PageContent, s: Staff): { x: number; text: string }[] {
  const txt = page.glyphs.filter((g) => !isMusicFont(g.font) && !isMusicTextFont(g.font) && g.y < s.top - s.sp && g.y > s.top - 9 * s.sp);
  return words(txt)
    .filter((w) => /[A-Za-zÀ-ú]{3,}/.test(w.text) && !/^=?\d+$/.test(w.text))
    .map((w) => ({ x: w.x, text: w.text.replace(/^[=\d\s.]+/, '').trim() }))
    .filter((w) => w.text.length > 1);
}

/* ---------------- montagem do arranjo ---------------- */

function assemble(
  bars: BarDraft[],
  meta: { title: string; instrument: string },
  instrument: Instrument,
  transposition: number,
  issues: ImportIssue[],
): ImportResult {
  const { sections, notes } = rebuild(bars, transposition, issues);
  const arrangement: Arrangement = {
    schemaVersion: 1,
    id: slug(meta.title),
    title: meta.title,
    version: 1,
    meter: bars[0]?.meter ?? { beats: 4, unit: 4 },
    tempoBpm: bars.find((b) => b.tempo)?.tempo ?? 120,
    sections,
    form: sections.map((x) => x.id),
    voices: [{ id: 'v1', name: instrument === 'trombone' ? 'Trombone' : 'Trompete', instrument, notes }],
  };
  return {
    arrangement,
    issues,
    summary: { bars: bars.length, notes: notes.length, sections: sections.map((x) => x.name), instrument, writtenTransposition: transposition },
  };
}

/** Monta seções, compassos e notas com início exato; ligaduras viram notas longas. */
function rebuild(bars: BarDraft[], transposition: number, issues: ImportIssue[]) {
  const sections: Section[] = [];
  const notes: NoteEvent[] = [];
  let section: Section | null = null;
  let prevMeter: Meter | null = null;
  let prevTempo = 0;
  let seq = 0;
  let open: NoteEvent | null = null;
  const chordWarned = new Set<number>();

  for (const b of bars) {
    if (b.name || !section) {
      section = { id: `s${sections.length + 1}`, name: b.name ?? 'A', bars: [] };
      sections.push(section);
    }
    const bar: Bar = { id: `b${b.no}` };
    if (!prevMeter || prevMeter.beats !== b.meter.beats || prevMeter.unit !== b.meter.unit) bar.meter = b.meter;
    if (b.tempo && b.tempo !== prevTempo) bar.tempoBpm = b.tempo;
    prevMeter = b.meter;
    if (b.tempo) prevTempo = b.tempo;
    section.bars.push(bar);

    const len = ticksPerBar(b.meter);
    const whole = b.events.some((e) => e.wholeBarRest);
    const total = whole ? len : Math.round(b.events.reduce((a, e) => a + e.beats * PPQ, 0));
    if (total !== len) issues.push({ bar: b.no, message: `Compasso ${b.no}: as figuras somam ${fmt(total)} e o compasso pede ${fmt(len)}. Confira esse compasso.` });
    let t = 0;
    for (const e of b.events) {
      const dur = e.wholeBarRest ? len : Math.round(e.beats * PPQ);
      if (e.pitches.length) {
        const pitch = e.pitches[0]! - transposition;
        if (open && open.pitch === pitch) {
          open.dur += dur;
        } else {
          open = { id: `n${++seq}`, bar: bar.id, start: t, dur, pitch };
          notes.push(open);
        }
        if (e.pitches.length > 1 && !chordWarned.has(b.no)) {
          chordWarned.add(b.no);
          issues.push({ bar: b.no, message: `Compasso ${b.no}: acorde de ${e.pitches.length} notas; mantive a de cima.` });
        }
        if (!e.tieNext) open = null;
      } else open = null;
      t += dur;
    }
  }
  return { sections, notes };
}

const fmt = (ticks: number) => {
  const q = ticks / PPQ;
  return Number.isInteger(q) ? `${q} tempo${q === 1 ? '' : 's'}` : `${q.toFixed(2).replace('.', ',')} tempos`;
};

const slug = slugify;

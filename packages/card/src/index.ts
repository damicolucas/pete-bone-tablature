import type { BarlineStyle, CardCue, CardLayout, CardLine, CardSectionHeader, Fingering, LineItem } from '@pbtab/core';

/** Cartão de lira: A4 em pé reduzido a 10 cm de altura. */
export const LYRE_CARD = { widthMm: 210 * (100 / 297), heightMm: 100 } as const;
export const A4 = { widthMm: 210, heightMm: 297 } as const;

export interface CardSize {
  widthMm: number;
  heightMm: number;
}

export interface RenderResult {
  /** SVG pronto, com unidades em mm (width/height em "mm"). */
  svg: string;
  /** Corpo do número, em mm. Abaixo de MIN_NOTE_MM o cartão fica difícil de ler. */
  noteMm: number;
  fits: boolean;
}

/** Menor corpo de número legível no instrumento (~7,5 pt). */
export const MIN_NOTE_MM = 2.6;

const INK = '#141414';
const SOFT = '#8d918c';
const FONT = "'Barlow Condensed','Arial Narrow','Roboto Condensed',sans-serif";
const UI = "'Barlow','Arial',sans-serif";

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Desenha um cartão. Tudo em mm: o mesmo SVG serve para tela, impressão e PDF.
 * A altura de linha é calculada para o conteúdo caber; `fits` avisa se o
 * número ficou pequeno demais para ler no instrumento.
 */
/** Opções de desenho. `names`: nome da nota acima de cada número (modo aprender). */
export interface RenderOptions {
  names?: boolean;
  /**
   * `full` (padrão): régua de tempos, compassos no tamanho certo.
   * `compact`: como nos cadernos — os números em fila, juntos dentro do mesmo tempo,
   * um traço curto nas notas longas e um ponto nos tempos de pausa.
   */
  style?: 'full' | 'compact';
  /** Rodapé com a legenda (tempo, contratempo, segura, prateleiras). Padrão: sem. */
  legend?: boolean;
  /**
   * Para a tela: a largura é a do cartão e a altura cresce com o conteúdo (sem encolher a letra
   * para caber numa folha). O SVG sai com a altura usada.
   */
  fitHeight?: boolean;
}

export function renderCardSvg(card: CardLayout, size: CardSize = LYRE_CARD, opts: RenderOptions = {}): RenderResult {
  const { body, noteMm, height } = renderCardBody(card, size, opts);
  const h = opts.fitHeight ? r2(height) : size.heightMm;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(size.widthMm)}mm" height="${h}mm" ` +
    `viewBox="0 0 ${r2(size.widthMm)} ${h}">${body}</svg>`;
  return { svg, noteMm, fits: noteMm >= MIN_NOTE_MM };
}

/** Folha A4 com até 4 cartões de lira (2 × 2) e marcas de corte. */
/** Quantos cartões de lira por folha A4: 4 em pé (2×2), 6 ou 8 com a folha deitada (3×2, 4×2). */
export type SheetLayout = 4 | 6 | 8;

export const SHEET_LAYOUTS: Record<SheetLayout, { cols: number; rows: number; landscape: boolean }> = {
  4: { cols: 2, rows: 2, landscape: false },
  6: { cols: 3, rows: 2, landscape: true },
  8: { cols: 4, rows: 2, landscape: true },
};

export function renderSheetSvg(cards: CardLayout[], size: CardSize = LYRE_CARD, opts: RenderOptions & { perSheet?: SheetLayout } = {}): { svg: string; pages: number; smallest: number; landscape: boolean } {
  const fixed = opts.perSheet ? SHEET_LAYOUTS[opts.perSheet] : null;
  const landscape = fixed?.landscape ?? false;
  const W = landscape ? A4.heightMm : A4.widthMm;
  const H = landscape ? A4.widthMm : A4.heightMm;
  const cols = fixed?.cols ?? Math.max(1, Math.floor((W - 10) / size.widthMm));
  const rows = fixed?.rows ?? Math.max(1, Math.floor((H - 10) / size.heightMm));
  const per = cols * rows;
  const gx = (W - cols * size.widthMm) / (cols + 1);
  const gy = (H - rows * size.heightMm) / (rows + 1);
  if (gx < 2 || gy < 2) throw new Error(`${per} cartões de ${size.widthMm.toFixed(1)} × ${size.heightMm} mm não cabem numa folha A4.`);
  // marca de corte não invade o cartão vizinho quando o espaço entre eles é pequeno
  const mark = Math.max(1, Math.min(3, Math.min(gx, gy) - 1.4));
  const pages: string[] = [];
  let smallest = Infinity;
  for (let p = 0; p < cards.length; p += per) {
    let out = '';
    cards.slice(p, p + per).forEach((card, i) => {
      const x = gx + (i % cols) * (size.widthMm + gx);
      const y = gy + Math.floor(i / cols) * (size.heightMm + gy);
      const { body, noteMm } = renderCardBody(card, size, opts);
      smallest = Math.min(smallest, noteMm);
      out += `<g transform="translate(${r2(x)} ${r2(y)})">${body}</g>${cropMarks(x, y, size, mark)}`;
    });
    pages.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>${out}</svg>`);
  }
  return { svg: pages.join('\n'), pages: pages.length, smallest, landscape };
}

function cropMarks(x: number, y: number, s: CardSize, m = 3): string {
  const l = (x1: number, y1: number, x2: number, y2: number) =>
    `<line x1="${r2(x1)}" y1="${r2(y1)}" x2="${r2(x2)}" y2="${r2(y2)}" stroke="${SOFT}" stroke-width="0.15"/>`;
  const X = [x, x + s.widthMm];
  const Y = [y, y + s.heightMm];
  let out = '';
  for (const cx of X) for (const cy of Y) {
    const dx = cx === x ? -1 : 1;
    const dy = cy === y ? -1 : 1;
    out += l(cx + dx * 0.7, cy, cx + dx * (0.7 + m), cy) + l(cx, cy + dy * 0.7, cx, cy + dy * (0.7 + m));
  }
  return out;
}

/* ---------------------------------------------------------------- */

interface Frame {
  pad: number;
  w: number;
  lineH: number;
  secH: number;
  note: number;
  names: boolean;
}

function renderCardBody(card: CardLayout, size: CardSize, opts: RenderOptions): { body: string; noteMm: number; height: number } {
  if (opts.style === 'compact') return cadernoCard(card, size, opts);
  const pad = size.widthMm * 0.04;
  const w = size.widthMm - 2 * pad;
  // proporções pela folha em pé; na tela (fitHeight) o cartão cresce para baixo sem mudar o cabeçalho
  const hb = Math.min(size.heightMm, size.widthMm * (297 / 210));
  const metaH = hb * 0.03;
  const bandH = hb * 0.075;
  const formH = hb * 0.04;
  const legendH = opts.legend ? hb * 0.045 : 0;
  const top = pad * 0.6 + metaH + bandH + formH;
  const avail = opts.fitHeight ? Infinity : size.heightMm - top - legendH - pad * 0.8;
  const nLines = card.blocks.filter((b) => b.kind === 'line').length;
  const nSecs = card.blocks.filter((b) => b.kind === 'section').length;
  const nCues = card.blocks.filter((b) => b.kind === 'cue').length;
  // linha = 1, cabeçalho de seção = 0,45 linha, frase da letra = 0,3 linha
  const lineH = Math.min(hb * 0.11, avail / (nLines + 0.45 * nSecs + 0.3 * nCues));
  const height = opts.fitHeight ? top + lineH * (nLines + 0.45 * nSecs + 0.3 * nCues) + legendH + pad * 0.8 : size.heightMm;
  // o número não pode ser mais largo que a casa de uma colcheia na linha mais apertada
  const eighthMm = Math.min(...card.blocks.filter((b): b is CardLine => b.kind === 'line').map((l) => (240 * w) / l.width), Infinity);
  const f: Frame = { pad, w, lineH, secH: lineH * 0.45, note: Math.min(lineH * 0.5, eighthMm * 1.6), names: !!opts.names };

  let out = `<rect x="0" y="0" width="${r2(size.widthMm)}" height="${r2(height)}" fill="#fff" stroke="#9b9b9b" stroke-width="0.2"/>`;

  // cabeçalho: ficha técnica, faixa com música + voz, forma
  // ficha técnica: fanfarra · arranjador · versão (como nos cartões do grupo)
  const meta = [card.ensemble, card.artist, card.arranger && `Arranjo: ${card.arranger}`, `v${card.version}`].filter(Boolean).join(' – ');
  let y = pad * 0.6;
  out += text(size.widthMm / 2, y + metaH * 0.75, meta, metaH * 0.7, { anchor: 'middle', family: FONT, fill: '#333' });
  y += metaH;
  out += `<rect x="0" y="${r2(y)}" width="${r2(size.widthMm)}" height="${r2(bandH)}" fill="#d4d4d2" stroke="#9b9b9b" stroke-width="0.2"/>`;
  out += text(size.widthMm / 2, y + bandH * 0.74, `${card.title.toUpperCase()} – ${card.voiceName}`, bandH * 0.68, {
    anchor: 'middle',
    family: FONT,
    weight: 800,
    fit: size.widthMm - 2 * pad,
  });
  y += bandH;
  if (card.entry) {
    out += text(pad, y + formH * 0.7, `Forma: ${card.formLabel}`, formH * 0.5, { family: UI, weight: 700, fit: size.widthMm * 0.68 });
    out += text(size.widthMm - pad, y + formH * 0.7, `Ent: ${card.entry}`, formH * 0.5, { anchor: 'end', family: UI, weight: 700 });
  } else out += text(size.widthMm / 2, y + formH * 0.7, `Forma: ${card.formLabel}`, formH * 0.55, { anchor: 'middle', family: UI, weight: 700 });
  y += formH;
  out += `<line x1="0" y1="${r2(y)}" x2="${r2(size.widthMm)}" y2="${r2(y)}" stroke="#9b9b9b" stroke-width="0.2"/>`;

  for (const b of card.blocks) {
    if (b.kind === 'section') {
      out += sectionHeader(b, pad, y, f);
      y += f.secH;
    } else if (b.kind === 'cue') {
      out += cue(b, size.widthMm - pad, y, f);
      y += f.lineH * 0.3;
    } else {
      out += line(b, pad, y, f);
      y += f.lineH;
    }
  }

  if (opts.legend) out += legend(size, height - legendH, legendH, pad, card.instrument === 'trompete' ? 6 : 5);
  return { body: out, noteMm: f.note, height };
}

/** Frase da letra no fim da seção, em itálico, alinhada à direita (como na HONK). */
function cue(c: CardCue, right: number, y: number, f: Frame): string {
  const fs = f.lineH * 0.17;
  return `<text x="${r2(right)}" y="${r2(y + f.lineH * 0.2)}" font-family="${esc(UI)}" font-size="${r2(fs)}" font-style="italic" fill="#333" text-anchor="end">“${esc(c.text)}”</text>`;
}

function sectionHeader(s: CardSectionHeader, x: number, y: number, f: Frame): string {
  const h = f.secH;
  const box = h * 0.8;
  const fs = box * 0.78;
  const by = y + (h - box) / 2 + h * 0.08;
  const name = s.name.length > 2 ? s.name : s.name;
  const bw = Math.max(box, name.length * fs * 0.55 + box * 0.35);
  const tempo = Math.round(s.tempoBpm);
  return (
    `<rect x="${r2(x)}" y="${r2(by)}" width="${r2(bw)}" height="${r2(box)}" fill="none" stroke="${INK}" stroke-width="${r2(box * 0.08)}"/>` +
    text(x + bw / 2, by + box * 0.8, name, fs, { anchor: 'middle', family: UI, weight: 800 }) +
    text(x + bw + box * 0.4, by + box * 0.72, `${s.times > 1 ? `x${s.times} · ` : ''}${s.meter} · ${tempo} bpm`, fs * 0.62, { family: UI, weight: 600, fill: '#555' }) +
    `<line x1="${r2(x + bw + box * 0.4 + fs * 0.62 * (s.times > 1 ? 9.6 : 7.2))}" y1="${r2(by + box / 2)}" x2="${r2(x + f.w)}" y2="${r2(by + box / 2)}" stroke="${INK}" stroke-width="${r2(box * 0.07)}"/>`
  );
}

function line(l: CardLine, x0: number, y: number, f: Frame): string {
  const sx = f.w / l.width;
  const X = (t: number) => x0 + t * sx;
  const L = f.lineH;
  const dotY = y + L * 0.25;
  const numY = y + L * 0.78;
  const holdY = y + L * 0.62;
  const top = y + L * 0.1;
  const bot = y + L * 0.94;
  const sw = L * 0.018;
  let out = '';
  const glyphW = f.note * 0.5;
  // números e pontos ficam no meio da casa de colcheia; barras ficam na borda
  const half = 120 * sx;

  for (const it of l.items) {
    switch (it.kind) {
      case 'dot': {
        const r = it.big ? L * 0.035 : L * 0.02;
        out += `<circle cx="${r2(X(it.x) + half)}" cy="${r2(dotY)}" r="${r2(r)}" fill="${it.big ? INK : SOFT}"/>`;
        break;
      }
      case 'barline':
        out += barline(X(it.x), top, bot, it.style, sw, L);
        break;
      case 'barNumber':
        out += text(X(it.x) + L * 0.05, y + L * 0.13, it.label, L * 0.12, { family: UI, fill: '#777' });
        break;
      case 'meter':
        out += text(X(it.x) + L * 0.05, y + L * 0.3, it.label, L * 0.16, { family: UI, weight: 700 });
        break;
      case 'bracket':
        out +=
          `<polyline points="${r2(X(it.x0))},${r2(top + L * 0.16)} ${r2(X(it.x0))},${r2(top - L * 0.02)} ${r2(X(it.x1) - L * 0.04)},${r2(top - L * 0.02)}" fill="none" stroke="${INK}" stroke-width="${r2(sw)}"/>` +
          text(X(it.x0) + L * 0.3, top + L * 0.1, it.label, L * 0.13, { family: UI, weight: 700 });
        break;
      case 'hold': {
        const start = isContinuation(l, it) ? X(it.x0) + L * 0.04 : holdStart(l, it, X(it.x0), half, glyphW);
        // termina antes do número seguinte, que fica no meio da casa dele
        const nextNote = l.items.find((i): i is Extract<LineItem, { kind: 'note' }> => i.kind === 'note' && i.x === it.x1);
        const nextHalf = nextNote ? (nextNote.slot * sx) / 2 : half;
        const end = Math.min(X(it.x1) + nextHalf - glyphW * 0.75, X(l.width) - L * 0.05);
        if (end > start) out += `<line x1="${r2(start)}" y1="${r2(holdY)}" x2="${r2(end)}" y2="${r2(holdY)}" stroke="${INK}" stroke-width="${r2(L * 0.035)}"/>`;
        break;
      }
      case 'note':
        // data-note permite ao app destacar a nota que está tocando
        {
          // número centrado na casa; casa estreita (semicolcheia, quiáltera) diminui o número até 65%
          const slotW = it.slot * sx;
          const need = (it.options.length + (it.options.length - 1) * 0.56) * (it.options.length > 1 ? ALT_SCALE : 1) * glyphW;
          const k = Math.max(0.65, Math.min(1, (slotW * 1.15) / need));
          const label = f.names ? (new Set(it.names).size === 1 ? it.names[0]! : it.names.join('/')) : '';
          const nameSvg = label ? text(X(it.x) + slotW / 2, y + L * 0.41, label, Math.min(L * 0.13, (slotW * 1.5) / Math.max(2, label.length * 0.55)), { anchor: 'middle', family: UI, weight: 600, fill: '#1f5fbf' }) : '';
          out += `<g data-note="${esc(it.noteId)}">` + nameSvg + noteGlyphs(X(it.x), X(it.x) + slotW / 2, numY, it.options, f.note * k, slotW) + '</g>';
        }
        break;
    }
  }
  return out;
}

/* ---- resumida: igual ao caderno da fanfarra ---------------------- */

const INSTR_TAG: Record<string, string> = { trombone: 'trBone', trompete: 'trPete' };

type PTok =
  | { kind: 'note'; noteId: string; options: (Fingering | null)[]; names: string[]; w: number }
  | { kind: 'sep'; text: string; w: number }
  | { kind: 'mark'; text: string; w: number };

/** Largura (em corpos) do texto entre os números, na fonte condensada. */
function sepWidth(t: string): number {
  if (t === ' ') return 0.5;
  let w = 0;
  for (const ch of t) w += ch === ' ' ? 0.3 : ch === '.' ? 0.2 : ch === '-' ? 0.34 : ch === '~' ? 0.46 : ch === '/' ? 0.3 : 0.48;
  return w;
}
const DIGIT_W = 0.5;
const noteW = (n: number) => (n > 1 ? (n * DIGIT_W + (n - 1) * 0.28) * ALT_SCALE : DIGIT_W);

type PSection = { head: CardSectionHeader; rows: PTok[][]; cue?: string };

/**
 * As linhas da seção como no papel. Com o jeito do caderno guardado (`written`), cada linha e
 * cada separador saem iguais ao caderno; sem ele (música feita no app), uma linha do cartão vira
 * uma linha, os números do mesmo tempo ficam juntos e a nota longa ganha "...".
 */
function paperSections(card: CardLayout): PSection[] {
  const secs: PSection[] = [];
  let lines: CardLine[] = [];
  const flush = () => {
    const sec = secs.at(-1);
    if (!sec || !lines.length) return;
    const notes = lines.flatMap((l) => l.items.filter((i) => i.kind === 'note'));
    const paper = notes.some((n) => n.kind === 'note' && n.written?.lineEnd);
    const rows: PTok[][] = [[]];
    const push = (t: PTok) => rows.at(-1)!.push(t);
    for (const l of lines) {
      if (!paper && rows.at(-1)!.length) rows.push([]);
      const beats = l.items.filter((i): i is Extract<LineItem, { kind: 'dot' }> => i.kind === 'dot' && i.big).map((i) => i.x);
      const beatLen = beats.length > 1 ? beats[1]! - beats[0]! : 480;
      const beatOf = (x: number) => beats.filter((b) => b <= x).length;
      type NB = Extract<LineItem, { kind: 'note' } | { kind: 'bracket' }>;
      const pos = (i: NB) => (i.kind === 'note' ? i.x : i.x0);
      const items = l.items.filter((i): i is NB => i.kind === 'note' || i.kind === 'bracket').sort((a, b) => pos(a) - pos(b));
      items.forEach((it, k) => {
        if (it.kind === 'bracket') {
          push({ kind: 'mark', text: it.label, w: sepWidth(it.label) * 0.7 + 0.15 });
          return;
        }
        if (it.kind !== 'note') return;
        if (paper && it.written?.before) push({ kind: 'sep', text: it.written.before, w: sepWidth(it.written.before) + 0.04 });
        push({ kind: 'note', noteId: it.noteId, options: it.options, names: it.names, w: noteW(it.options.length) });
        let after: string;
        if (paper) {
          if (it.written?.lineEnd) {
            rows.push([]);
            return;
          }
          after = it.written?.after ?? '';
          // a distância do papel manda: junto = mesmo tempo, longe = outro tempo
          const gap = it.written?.gap;
          if (gap !== undefined) {
            push({ kind: 'sep', text: after, w: Math.max(gap, after.trim() ? sepWidth(after.trim()) + 0.06 : 0.02) });
            return;
          }
        } else {
          const next = items.slice(k + 1).find((x) => x.kind === 'note');
          if (!next || next.kind !== 'note') return;
          after = (it.dur >= beatLen * 1.5 ? '...' : '') + (beatOf(next.x) !== beatOf(it.x) || it.dur >= beatLen * 1.5 ? ' ' : '');
        }
        if (after) push({ kind: 'sep', text: after, w: sepWidth(after) });
      });
    }
    // linhas a/b: cada linha do papel com opções vira duas (ou mais), uma embaixo da outra,
    // cada uma com a sua opção — cada músico segue a dele até o fim do trecho
    const split: PTok[][] = [];
    for (const r of rows) {
      const k = Math.max(1, ...r.map((t) => (t.kind === 'note' ? t.options.length : 1)));
      if (k === 1) split.push(r);
      else
        for (let o = 0; o < k; o++)
          split.push(r.map((t) => (t.kind === 'note' ? { ...t, options: [t.options[o] ?? t.options[0]!], names: [t.names[o] ?? t.names[0]!], w: DIGIT_W } : t)));
    }
    rows.splice(0, rows.length, ...split);
    // separador sobrando no fim da linha não ocupa espaço
    sec.rows = rows
      .map((r) => {
        while (r.length && r.at(-1)!.kind === 'sep') r.pop();
        return r;
      })
      .filter((r) => r.length);
    lines = [];
  };
  for (const b of card.blocks) {
    if (b.kind === 'section') {
      flush();
      secs.push({ head: b, rows: [] });
    } else if (b.kind === 'cue') {
      flush();
      if (secs.at(-1)) secs.at(-1)!.cue = b.text;
    } else lines.push(b);
  }
  flush();
  return secs;
}

/** Cartão inteiro no formato do caderno da gerência (cabeçalho cinza, linhas do papel, caixa da seção à direita). */
function cadernoCard(card: CardLayout, size: CardSize, opts: RenderOptions): { body: string; noteMm: number; height: number } {
  const W = size.widthMm;
  // proporções do cabeçalho pela folha (A4 em pé), mesmo quando o cartão cresce para baixo na tela
  const hb = Math.min(size.heightMm, W * (297 / 210));
  const m = W * 0.045;
  const metaH = hb * 0.032;
  const bandH = hb * 0.072;
  const formH = hb * 0.036;
  const bw = W - 2 * m;
  let out = `<rect x="0" y="0" width="${r2(W)}" height="${r2(size.heightMm)}" fill="#fff"/>`;
  const credit = [card.ensemble ?? 'Bocas Malditas', card.arranger && `Arranjo: ${card.arranger}`].filter(Boolean).join(' - ');
  let y = m * 0.5;
  out += text(W / 2, y + metaH * 0.72, credit, metaH * 0.62, { anchor: 'middle', family: UI, fill: '#222' });
  y += metaH;
  const boxTop = y;
  // faixa cinza: logo, título, instrumento
  out += `<rect x="${r2(m)}" y="${r2(y)}" width="${r2(bw)}" height="${r2(bandH)}" fill="#c9c9c9"/>`;
  const logo = bandH * 0.34;
  out += text(m + bw * 0.03, y + bandH * 0.44, 'BOCAS', logo, { family: FONT, weight: 800, fill: '#a3a3a3' });
  out += text(m + bw * 0.03, y + bandH * 0.44 + logo * 0.92, 'MALDITAS', logo * 0.66, { family: FONT, weight: 800, fill: '#a3a3a3' });
  const tag = /^(trombone|trompete)( \d+)?$/i.test(card.voiceName) ? `(${INSTR_TAG[card.instrument]}${card.voiceName.replace(/^\D+/, '')})` : `(${card.voiceName})`;
  out += text(m + bw * 0.97, y + bandH * 0.42, tag, bandH * 0.24, { anchor: 'end', family: FONT, weight: 700 });
  out += text(m + bw * 0.5, y + bandH * 0.74, card.title.toUpperCase(), bandH * 0.6, { anchor: 'middle', family: FONT, weight: 800, fit: bw * 0.56 });
  y += bandH;
  const form = card.formLabel.startsWith('||') ? card.formLabel : `|| ${card.formLabel}`;
  out += text(m + bw * 0.025, y + formH * 0.68, `Forma: ${form}`, formH * 0.5, { family: UI, weight: 700, fit: bw * (card.entry ? 0.7 : 0.95) });
  if (card.entry) out += text(m + bw * 0.975, y + formH * 0.68, `Ent: ${card.entry}`, formH * 0.5, { anchor: 'end', family: UI, weight: 700 });
  y += formH;
  out += `<line x1="${r2(m)}" y1="${r2(y)}" x2="${r2(m + bw)}" y2="${r2(y)}" stroke="#777" stroke-width="0.2"/>`;
  const bodyTop = y;
  const footH = metaH * 1.1;

  // corpo: linhas do papel; caixa da seção à direita
  const secs = paperSections(card);
  const px = m + bw * 0.025;
  const innerW = bw * 0.95;
  const label = Math.max(1.3, ...secs.map((s) => s.head.name.length * 0.42 + 0.5));
  const widest = Math.max(4, ...secs.flatMap((s) => s.rows.map((r) => r.reduce((a, t) => a + t.w, 0))));
  const ROW = 1.3;
  const em = (s: PSection) => Math.max(s.rows.length, s.head.times > 1 ? 1.5 : 1) * ROW + (s.cue ? 0.42 : 0) + 0.32;
  const totalEm = secs.reduce((a, s) => a + em(s), 0.15);
  const maxFs = hb * 0.058;
  const fsW = innerW / (widest + label + 0.4);
  const availH = opts.fitHeight ? Infinity : size.heightMm - bodyTop - footH - m * 0.5;
  const fs = Math.max(0.5, Math.min(maxFs, fsW, availH / totalEm));
  y = bodyTop + fs * 0.12;
  for (const s of secs) {
    const top = y;
    // caixa com o nome da seção e "x2" embaixo, em cinza
    const boxH = Math.max(fs * 0.62, hb * 0.03);
    const boxW = Math.max(boxH, s.head.name.length * boxH * 0.5 + boxH * 0.4);
    const bx = px + innerW - boxW;
    const by = top + fs * 0.32;
    out += `<rect x="${r2(bx)}" y="${r2(by)}" width="${r2(boxW)}" height="${r2(boxH)}" fill="none" stroke="${INK}" stroke-width="${r2(fs * 0.035)}"/>`;
    out += text(bx + boxW / 2, by + boxH * 0.78, s.head.name, boxH * 0.72, { anchor: 'middle', family: UI, weight: 800 });
    if (s.head.times > 1) out += text(bx + boxW / 2, by + boxH * 1.75, `x${s.head.times}`, boxH * 0.62, { anchor: 'middle', family: UI, fill: '#666' });
    for (const r of s.rows) {
      const base = y + fs * 1.02;
      let x = px;
      for (const t of r) {
        if (t.kind === 'note') {
          const lab = opts.names ? (new Set(t.names).size === 1 ? t.names[0]! : t.names.join('/')) : '';
          const nameSvg = lab ? text(x + (t.w * fs) / 2, base - fs * 0.86, lab, fs * 0.26, { anchor: 'middle', family: UI, weight: 600, fill: '#1f5fbf' }) : '';
          out += `<g data-note="${esc(t.noteId)}">${nameSvg}${noteGlyphs(x, x + (t.w * fs) / 2, base, t.options, fs)}</g>`;
        } else if (t.kind === 'sep') {
          if (t.text.trim()) out += text(x + (t.w * fs) / 2, base, t.text.trim(), fs * 0.92, { anchor: 'middle', family: FONT, weight: 500 });
        } else out += text(x, base - fs * 0.62, t.text, fs * 0.34, { family: UI, weight: 700 });
        x += t.w * fs;
      }
      y += fs * ROW;
    }
    if (s.rows.length < (s.head.times > 1 ? 1.5 : 1)) y = top + fs * ROW * (s.head.times > 1 ? 1.5 : 1);
    if (s.cue) {
      out += text(px + innerW, y + fs * 0.22, `“${s.cue}”`, fs * 0.3, { anchor: 'end', family: UI, fill: '#333' });
      y += fs * 0.42;
    }
    y += fs * 0.12;
    out += `<line x1="${r2(px)}" y1="${r2(y)}" x2="${r2(px + innerW)}" y2="${r2(y)}" stroke="#555" stroke-width="${r2(Math.max(0.15, fs * 0.025))}"/>`;
    y += fs * 0.2;
  }
  const boxBottom = opts.fitHeight ? y + m * 0.4 : size.heightMm - footH - m * 0.5;
  out += `<rect x="${r2(m)}" y="${r2(boxTop)}" width="${r2(bw)}" height="${r2(boxBottom - boxTop)}" fill="none" stroke="#555" stroke-width="0.25"/>`;
  out += text(W / 2, boxBottom + footH * 0.78, credit, metaH * 0.62, { anchor: 'middle', family: UI, fill: '#222' });
  const height = boxBottom + footH + m * 0.3;
  if (opts.fitHeight) out = out.replace(`height="${r2(size.heightMm)}" fill="#fff"`, `height="${r2(height)}" fill="#fff"`);
  return { body: out, noteMm: fs, height };
}

/** Traço começa logo depois do número (ou do grupo a/b). */
function holdStart(l: CardLine, h: Extract<LineItem, { kind: 'hold' }>, slotLeft: number, half: number, glyphW: number): number {
  const n = l.items.find((i): i is Extract<LineItem, { kind: 'note' }> => i.kind === 'note' && i.noteId === h.noteId && i.x === h.x0);
  if (!n || n.options.length === 1) return slotLeft + Math.min(half, (n?.slot ?? 240) * (half / 120) / 2) + glyphW * 0.95;
  const width = (n.options.length + (n.options.length - 1) * 0.56) * ALT_SCALE * glyphW; // largura do grupo
  return slotLeft + glyphW * 0.16 + width + glyphW * 0.45;
}
function isContinuation(l: CardLine, h: Extract<LineItem, { kind: 'hold' }>): boolean {
  return !l.items.some((i) => i.kind === 'note' && i.noteId === h.noteId && i.x === h.x0);
}

function barline(x: number, y1: number, y2: number, style: BarlineStyle, sw: number, L: number): string {
  const v = (xx: number, w: number) => `<line x1="${r2(xx)}" y1="${r2(y1)}" x2="${r2(xx)}" y2="${r2(y2)}" stroke="${INK}" stroke-width="${r2(w)}"/>`;
  const dots = (xx: number) =>
    `<circle cx="${r2(xx)}" cy="${r2(y1 + (y2 - y1) * 0.55)}" r="${r2(L * 0.03)}" fill="${INK}"/><circle cx="${r2(xx)}" cy="${r2(y1 + (y2 - y1) * 0.78)}" r="${r2(L * 0.03)}" fill="${INK}"/>`;
  switch (style) {
    case 'single':
      return v(x, sw);
    case 'final':
      return v(x - L * 0.06, sw) + v(x, sw * 3.5);
    case 'repeat-start':
      return v(x, sw * 3) + dots(x + L * 0.08);
    case 'repeat-end':
      return v(x, sw * 3) + dots(x - L * 0.08);
  }
}

/**
 * Número(s) da nota com a embocadura na formatação:
 * 1 sublinhado · 2 normal · 3 negrito · 4 contorno · 5 contorno + barra em cima.
 * Alternativas a/b saem lado a lado com "/" entre elas.
 */
const ALT_SCALE = 0.78;

function noteGlyphs(slotLeft: number, cx: number, baseY: number, options: (Fingering | null)[], full: number, slotW = Infinity): string {
  const size = options.length > 1 ? full * ALT_SCALE : full;
  const gw = size * 0.5;
  const slash = size * 0.28;
  const total = options.length * gw + (options.length - 1) * slash;
  // a/b sem espaço lado a lado (notas curtas): uma linha em cima da outra, como no caderno
  if (options.length > 1 && total > slotW * 1.05) {
    const small = full * Math.min(0.62, 1.1 / options.length);
    return options.map((o, i) => digit(cx, baseY - (options.length - 1 - i) * small * 0.92, o, small)).join('');
  }
  // número sozinho: centrado no ponto; grupo a/b: começa na borda da casa, para não invadir a barra
  let x = options.length > 1 ? slotLeft + full * 0.08 : cx - total / 2;
  let out = '';
  options.forEach((o, i) => {
    if (i > 0) {
      out += text(x + slash / 2, baseY, '/', size * 0.85, { anchor: 'middle', family: FONT });
      x += slash;
    }
    out += digit(x + gw / 2, baseY, o, size);
    x += gw;
  });
  return out;
}

function digit(cx: number, baseY: number, f: Fingering | null, size: number): string {
  if (!f) return text(cx, baseY, '?', size, { anchor: 'middle', family: FONT, fill: '#c2362b', weight: 700 });
  const ch = String(f.position);
  const e = f.embouchure;
  const half = size * 0.22;
  const stroke = r2(size * 0.055);
  let out = '';
  if (e >= 4) {
    out += `<text x="${r2(cx)}" y="${r2(baseY)}" font-family="${FONT}" font-size="${r2(size)}" font-weight="700" text-anchor="middle" fill="none" stroke="${INK}" stroke-width="${stroke}">${ch}</text>`;
  } else {
    out += text(cx, baseY, ch, size, { anchor: 'middle', family: FONT, weight: e === 3 ? 800 : 500 });
  }
  if (e === 1) out += `<line x1="${r2(cx - half)}" y1="${r2(baseY + size * 0.12)}" x2="${r2(cx + half)}" y2="${r2(baseY + size * 0.12)}" stroke="${INK}" stroke-width="${r2(size * 0.07)}"/>`;
  if (e >= 5) out += `<line x1="${r2(cx - half)}" y1="${r2(baseY - size * 0.8)}" x2="${r2(cx + half)}" y2="${r2(baseY - size * 0.8)}" stroke="${INK}" stroke-width="${r2(size * 0.07)}"/>`;
  // 6ª embocadura (só trompete): contorno + barra + apóstrofo, como na tabela da fanfarra
  if (e === 6) out += text(cx + size * 0.3, baseY - size * 0.5, '’', size * 0.6, { anchor: 'start', family: FONT, weight: 700 });
  return out;
}

function legend(size: CardSize, y: number, h: number, pad: number, maxEmb: 5 | 6): string {
  const fs = h * 0.42;
  const cy = y + h * 0.6;
  let x = pad;
  let out = `<line x1="0" y1="${r2(y)}" x2="${r2(size.widthMm)}" y2="${r2(y)}" stroke="#9b9b9b" stroke-width="0.2"/>`;
  out += `<circle cx="${r2(x + fs * 0.25)}" cy="${r2(cy - fs * 0.3)}" r="${r2(fs * 0.22)}" fill="${INK}"/>`;
  out += text(x + fs * 0.65, cy, 'tempo', fs, { family: UI });
  x += fs * 3.6;
  out += `<circle cx="${r2(x + fs * 0.2)}" cy="${r2(cy - fs * 0.3)}" r="${r2(fs * 0.14)}" fill="${SOFT}"/>`;
  out += text(x + fs * 0.55, cy, 'contratempo', fs, { family: UI });
  x += fs * 6.9;
  out += `<line x1="${r2(x)}" y1="${r2(cy - fs * 0.3)}" x2="${r2(x + fs * 1.4)}" y2="${r2(cy - fs * 0.3)}" stroke="${INK}" stroke-width="${r2(fs * 0.16)}"/>`;
  out += text(x + fs * 1.7, cy, 'segura', fs, { family: UI });
  x += fs * 5.4;
  const ds = fs * 1.6;
  for (let e = 1; e <= maxEmb; e++) {
    out += digit(x + ds * 0.3, cy + fs * 0.15, { position: 1, embouchure: e as 1 }, ds);
    x += ds * (e === 6 ? 0.8 : 0.62);
  }
  out += text(x + fs * 0.2, cy, `prat. 1→${maxEmb}`, fs, { family: UI, fill: '#555' });
  return out;
}

function text(
  x: number,
  y: number,
  s: string,
  size: number,
  o: { anchor?: 'start' | 'middle' | 'end'; family: string; weight?: number; fill?: string; fit?: number },
): string {
  const len = o.fit ? ` textLength="${r2(o.fit)}" lengthAdjust="spacingAndGlyphs"` : '';
  // título longo (ou fonte de reserva mais larga): comprime para caber na faixa
  // (estimativa larga: no celular a fonte de reserva em negrito ocupa ~0,62 do corpo por letra)
  const fitAttr = o.fit && s.length * size * ((o.weight ?? 400) >= 700 ? 0.62 : 0.5) > o.fit ? len : '';
  return `<text x="${r2(x)}" y="${r2(y)}" font-family="${esc(o.family)}" font-size="${r2(size)}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? INK}" text-anchor="${o.anchor ?? 'start'}"${fitAttr}>${esc(s)}</text>`;
}

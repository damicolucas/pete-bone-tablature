import { toFingering } from './fingering';
import { cellAt, cellsFor, TRANSPOSE, type Cell } from './instruments';
import { pitchClassName } from './pitch';
import { meterLabel, pulses, resolveBars, type ResolvedBar } from './meter';
import type { Arrangement, Bar, Fingering, Instrument, NoteEvent, Ticks, Voice, Written } from './types';

/** Subdivisão desenhada na régua (colcheia). */
const SUB: Ticks = 240;

export type BarlineStyle = 'single' | 'repeat-start' | 'repeat-end' | 'final';

/** Primitivas de uma linha do cartão. `x` é medido em ticks a partir do início da linha. */
export type LineItem =
  | { kind: 'dot'; x: Ticks; big: boolean }
  | { kind: 'barline'; x: Ticks; style: BarlineStyle }
  | { kind: 'barNumber'; x: Ticks; label: string }
  | { kind: 'meter'; x: Ticks; label: string }
  /** `options[0]` é a principal; as demais são alternativas `a/b`. null = fora da extensão. */
  /**
   * `slot` = espaço da casa da nota (até a próxima nota ou o fim do compasso, no máximo uma colcheia).
   * O desenho centraliza o número na casa e o diminui quando a casa é estreita (semicolcheias, quiálteras).
   */
  | {
      kind: 'note';
      x: Ticks;
      slot: Ticks;
      noteId: string;
      options: (Fingering | null)[];
      /** Nome da nota escrita de cada opção ("Sib"), para quem está aprendendo. */
      names: string[];
      /** Como está no caderno (separador depois, fim de linha), quando a música veio de um. */
      written?: Written;
      /** Duração (para a versão resumida marcar nota longa quando não há caderno). */
      dur: Ticks;
    }
  | { kind: 'hold'; x0: Ticks; x1: Ticks; noteId: string }
  | { kind: 'bracket'; x0: Ticks; x1: Ticks; label: string };

export interface CardLine {
  kind: 'line';
  /** Largura nominal da linha (coluna de anacruse + compassos). Todas as linhas de uma seção têm a mesma. */
  width: Ticks;
  /** Coluna reservada à esquerda para anacruse. */
  pickupWidth: Ticks;
  items: LineItem[];
}

export interface CardSectionHeader {
  kind: 'section';
  sectionId: string;
  name: string;
  meter: string;
  tempoBpm: number;
  /** Quantas vezes seguidas a seção toca na forma ("x2" no cartão, como na HONK). */
  times: number;
}

/** Frase da letra que fecha a seção, alinhada à direita no fim dela. */
export interface CardCue {
  kind: 'cue';
  sectionId: string;
  text: string;
}

export type CardBlock = CardSectionHeader | CardLine | CardCue;

export interface CardLayout {
  title: string;
  artist?: string;
  ensemble?: string;
  arranger?: string;
  version: number;
  voiceName: string;
  instrument: Instrument;
  /** "Intro | A | A | B ||" */
  formLabel: string;
  /** Entrada/contagem ("Ent: …") no cabeçalho. */
  entry?: string;
  blocks: CardBlock[];
}

export interface CardOptions {
  /** Compassos por linha, por id de seção. Padrão: pela fórmula (ver `defaultBarsPerLine`). */
  barsPerLine?: Record<string, number>;
}

/**
 * Compassos por linha para ler na tela: no máximo `maxTicks` por linha (contando a anacruse),
 * nunca mais que no cartão impresso e nunca menos que 1. Tela estreita → menos compassos por linha.
 */
export function screenBarsPerLine(arr: Arrangement, maxTicks: Ticks): Record<string, number> {
  const resolved = resolveBars(arr);
  const out: Record<string, number> = {};
  for (const s of arr.sections) {
    let i = 0;
    let pickup = 0;
    while (s.bars[i]?.pickup) pickup += resolved.get(s.bars[i++]!.id)?.length ?? 0;
    const first = resolved.get(s.bars[i]?.id ?? s.bars[0]?.id ?? '');
    if (!first) continue;
    const pulse = pulses(first.meter).ticks;
    const room = maxTicks - (pickup ? Math.max(pulse, pickup) : 0);
    out[s.id] = Math.max(1, Math.min(defaultBarsPerLine(first), Math.floor(room / first.length)));
  }
  return out;
}

/**
 * Compassos por linha pela fórmula, mantendo a largura de cada tempo parecida:
 * 2/4 → 4 · 3/4 → 3 · 4/4 → 2 · 6/8 → 3 · 6/4 → 2 · demais → o que couber em ~18 colcheias.
 */
export function defaultBarsPerLine(r: ResolvedBar): number {
  const key = meterLabel(r.meter);
  const table: Record<string, number> = { '2/4': 4, '3/4': 3, '4/4': 2, '6/8': 3, '2/2': 2, '6/4': 2 };
  return table[key] ?? Math.max(1, Math.floor((18 * SUB) / r.length));
}

/** Escolhe a célula de uma alternativa a/b: a mais perto da principal, evitando células cinzas. */
function altCell(pitch: number, instrument: Instrument, main: Cell | undefined): Cell | undefined {
  const cells = cellsFor(pitch, instrument);
  return cells.sort((a, b) => Number(a.alt) - Number(b.alt) || dist(a, main) - dist(b, main))[0];
}
const dist = (a: Cell, m: Cell | undefined) => (m ? Math.abs(a.position - m.position) : 0);
const fing = (c: Cell | undefined): Fingering | null => (c ? { position: c.position, embouchure: c.embouchure } : null);

interface Placed {
  bar: Bar;
  r: ResolvedBar;
  x0: Ticks;
}

/**
 * Do modelo ao cartão: quebra cada seção em linhas e posiciona régua,
 * números, traços de nota segura, barras, casas e numeração.
 * O resultado é independente de tamanho de papel; o desenho escala.
 */
export function layoutCard(arr: Arrangement, voiceId: string, opts: CardOptions = {}): CardLayout {
  const voice = arr.voices.find((v) => v.id === voiceId);
  if (!voice) throw new Error(`Voz não encontrada: "${voiceId}"`);
  const resolved = resolveBars(arr);
  const fingerings = toFingering(arr, voice);
  const notesByBar = groupNotes(voice);
  const blocks: CardBlock[] = [];
  const lastSectionId = arr.sections.at(-1)?.id;

  // ligadura que passa do fim de uma linha para o começo da próxima
  let carry: { noteId: string; remaining: Ticks } | null = null;

  for (const s of arr.sections) {
    const first = resolved.get(s.bars[0]?.id ?? '')!;
    if (!first) continue;
    blocks.push({ kind: 'section', sectionId: s.id, name: s.name, meter: meterLabel(first.meter), tempoBpm: first.tempoBpm, times: maxRun(arr.form, s.id) });

    const pickups: Bar[] = [];
    let i = 0;
    while (s.bars[i]?.pickup) pickups.push(s.bars[i++]!);
    const body = s.bars.slice(i);
    const firstBody = resolved.get(body[0]?.id ?? '') ?? first;
    const n = opts.barsPerLine?.[s.id] ?? defaultBarsPerLine(firstBody);
    const pulse = pulses(firstBody.meter).ticks;
    const pickupLen = pickups.reduce((t, b) => t + resolved.get(b.id)!.length, 0);
    const pickupWidth = Math.max(pulse, pickupLen);
    const width = pickupWidth + n * firstBody.length;

    // Monta as linhas como listas de compassos (null = coluna vazia, para alinhar a 2ª casa).
    const rows: (Bar | null)[][] = [];
    for (let k = 0; k < body.length; k += n) rows.push(body.slice(k, k + n));
    if (!rows.length) rows.push([]);
    const e1 = s.endings?.find((e) => e.number === 1);
    const e2 = s.endings?.find((e) => e.number === 2);
    let e1Col = 0;
    if (e1) {
      const last = rows.at(-1)!;
      if (last.length + e1.bars.length <= n) {
        e1Col = last.length;
        last.push(...e1.bars);
      } else {
        e1Col = 0;
        rows.push([...e1.bars]);
      }
    }
    if (e2) rows.push([...Array<null>(e1 ? e1Col : 0).fill(null), ...e2.bars]);

    rows.forEach((row, rowIndex) => {
      const items: LineItem[] = [];
      const placed: Placed[] = [];
      let x = pickupWidth;
      for (const bar of row) {
        if (!bar) {
          x += firstBody.length;
          continue;
        }
        const r = resolved.get(bar.id)!;
        placed.push({ bar, r, x0: x });
        x += r.length;
      }
      const lineWidth = Math.max(width, x);

      // anacruse no começo da seção, alinhada à direita da coluna reservada
      if (rowIndex === 0 && pickups.length) {
        pickupDots(items, resolved.get(pickups[0]!.id)!, pickupWidth);
        let px = pickupWidth - pickupLen;
        for (const bar of pickups) {
          const r = resolved.get(bar.id)!;
          placeNotes(items, notesByBar.get(bar.id), px, r.length, lineWidth, fingerings, voice.instrument, (c) => (carry = c));
          px += r.length;
        }
      }

      // nota do último compasso do corpo que segura para dentro de uma casa desenhada em outra linha
      const lastBody = body.at(-1);
      for (const e of [e1, e2]) {
        const firstEnding = e?.bars[0];
        const p = placed.find((x) => x.bar === firstEnding);
        if (!e || !p || !lastBody || (e === e1 && rows.at(-1 - (e2 ? 1 : 0)) === row && row.includes(lastBody))) continue;
        const bodyLen = resolved.get(lastBody.id)!.length;
        for (const n of notesByBar.get(lastBody.id) ?? []) {
          const over = n.start + n.dur - bodyLen;
          if (over > 0) items.push({ kind: 'hold', x0: p.x0, x1: Math.min(p.x0 + over, lineWidth), noteId: n.id });
        }
      }

      if (carry) {
        const end = Math.min(pickupWidth + carry.remaining, lineWidth);
        items.push({ kind: 'hold', x0: pickupWidth, x1: end, noteId: carry.noteId });
        carry = carry.remaining > end - pickupWidth ? { ...carry, remaining: carry.remaining - (end - pickupWidth) } : null;
      }

      for (const p of placed) {
        barDots(items, p);
        const isFirstBody = p.bar === body[0];
        items.push({ kind: 'barline', x: p.x0, style: isFirstBody && s.endings?.length ? 'repeat-start' : 'single' });
        items.push({ kind: 'barNumber', x: p.x0, label: String(p.r.number) });
        if (p.r.meterChanged && !isFirstBody) items.push({ kind: 'meter', x: p.x0, label: meterLabel(p.r.meter) });
        placeNotes(items, notesByBar.get(p.bar.id), p.x0, p.r.length, lineWidth, fingerings, voice.instrument, (c) => (carry = c));
      }

      const lastPlaced = placed.at(-1);
      if (lastPlaced) {
        const end = lastPlaced.x0 + lastPlaced.r.length;
        let style: BarlineStyle = 'single';
        if (e1 && lastPlaced.bar === e1.bars.at(-1)) style = 'repeat-end';
        if (s.id === lastSectionId && rowIndex === rows.length - 1) style = 'final';
        items.push({ kind: 'barline', x: end, style });
      }

      for (const [e, label] of [
        [e1, '1ª'],
        [e2, '2ª'],
      ] as const) {
        if (!e) continue;
        const ps = placed.filter((p) => e.bars.includes(p.bar));
        if (ps.length) items.push({ kind: 'bracket', x0: ps[0]!.x0, x1: ps.at(-1)!.x0 + ps.at(-1)!.r.length, label });
      }

      blocks.push({ kind: 'line', width: lineWidth, pickupWidth, items: dedupeBarlines(items) });
    });
    if (s.cue) blocks.push({ kind: 'cue', sectionId: s.id, text: s.cue });
  }

  const names = new Map(arr.sections.map((s) => [s.id, s.name]));
  return {
    title: arr.title,
    artist: arr.artist,
    ensemble: arr.ensemble,
    arranger: arr.arranger,
    version: arr.version,
    voiceName: voice.name,
    instrument: voice.instrument,
    formLabel: formLabel(arr, names),
    ...(arr.entry ? { entry: arr.entry } : {}),
    blocks,
  };
}

function groupNotes(voice: Voice): Map<string, NoteEvent[]> {
  const m = new Map<string, NoteEvent[]>();
  for (const n of voice.notes) m.set(n.bar, [...(m.get(n.bar) ?? []), n]);
  for (const list of m.values()) list.sort((a, b) => a.start - b.start);
  return m;
}

function barDots(items: LineItem[], p: Placed) {
  const { count, ticks } = pulses(p.r.meter);
  for (let t = 0; t < p.r.length; t += SUB) {
    items.push({ kind: 'dot', x: p.x0 + t, big: t % ticks === 0 && t / ticks < count });
  }
}

/** Régua da anacruse: conta de trás para frente a partir do próximo tempo forte. */
function pickupDots(items: LineItem[], r: ResolvedBar, columnEnd: Ticks) {
  const full = pulses(r.meter);
  const barLen = full.count * full.ticks;
  for (let x = 0; x < columnEnd; x += SUB) {
    const posInBar = barLen - (columnEnd - x);
    items.push({ kind: 'dot', x, big: posInBar % full.ticks === 0 });
  }
}

function placeNotes(
  items: LineItem[],
  notes: NoteEvent[] | undefined,
  x0: Ticks,
  barLength: Ticks,
  lineWidth: Ticks,
  fingerings: ReturnType<typeof toFingering>,
  instrument: Instrument,
  setCarry: (c: { noteId: string; remaining: Ticks } | null) => void,
) {
  const list = notes ?? [];
  list.forEach((n, i) => {
    const main = fingerings.get(n.id)?.cell;
    const cells = [
      main,
      ...(n.alternatives ?? []).map((p, k) => {
        // a posição escrita no caderno vale; a mesma nota da linha 1 repete a posição dela ("2/2")
        const f = n.altFingerings?.[k];
        const written = f ? cellAt(f, instrument) : undefined;
        if (written && written.concert === p) return written;
        if (main && main.concert === p) return main;
        return altCell(p, instrument, main);
      }),
    ];
    const options = cells.map(fing);
    const pitches = [n.pitch, ...(n.alternatives ?? [])];
    const names = pitches.map((p) => pitchClassName(p + TRANSPOSE[instrument]));
    const x = x0 + n.start;
    const next = list[i + 1]?.start ?? barLength;
    const slot = Math.max(1, Math.min(SUB, next - n.start, barLength - n.start));
    items.push({ kind: 'note', x, slot, noteId: n.id, options, names, dur: n.dur, ...(n.written ? { written: n.written } : {}) });
    if (n.dur > SUB) {
      const end = x + n.dur;
      items.push({ kind: 'hold', x0: x, x1: Math.min(end, lineWidth), noteId: n.id });
      if (end > lineWidth) setCarry({ noteId: n.id, remaining: end - lineWidth });
    }
  });
}

const RANK: Record<BarlineStyle, number> = { single: 0, 'repeat-start': 1, 'repeat-end': 2, final: 3 };

/** Duas barras no mesmo ponto viram uma só, a mais forte. */
function dedupeBarlines(items: LineItem[]): LineItem[] {
  const best = new Map<number, BarlineStyle>();
  for (const it of items) if (it.kind === 'barline' && RANK[it.style] >= RANK[best.get(it.x) ?? 'single']) best.set(it.x, it.style);
  const seen = new Set<number>();
  return items.filter((it) => {
    if (it.kind !== 'barline') return true;
    if (seen.has(it.x) || best.get(it.x) !== it.style) return false;
    seen.add(it.x);
    return true;
  });
}

/** Maior sequência seguida de `id` na forma (A A B A A B → A: 2). */
function maxRun(form: string[], id: string): number {
  let best = 0;
  let run = 0;
  for (const f of form) {
    run = f === id ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return Math.max(1, best);
}

/**
 * "A | B | A | B | C ||": repetições seguidas viram uma só, porque o cabeçalho da seção
 * já diz "x2". Quando aquela vez repete diferente do cabeçalho, o número vai junto ("A 1x").
 */
function formLabel(arr: Arrangement, names: Map<string, string>): string {
  const out: string[] = [];
  for (let i = 0; i < arr.form.length; ) {
    const id = arr.form[i]!;
    let run = 1;
    while (arr.form[i + run] === id) run++;
    const name = names.get(id) ?? id;
    out.push(run === maxRun(arr.form, id) ? name : `${name} ${run}x`);
    i += run;
  }
  return `${out.join(' | ')} ||`;
}

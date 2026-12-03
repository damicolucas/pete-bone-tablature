import { TRANSPOSE } from './instruments';
import { meterLabel, resolveBars, type ResolvedBar } from './meter';
import type { Arrangement, Instrument, NoteEvent, Pitch, Ticks } from './types';

/**
 * Partitura tradicional, para quem quer aprender a ler junto com a tablatura.
 * Converte os compassos em figuras (semínima, colcheia…), pausas e ligaduras,
 * sem depender de nenhuma biblioteca de desenho.
 */

export type StaffDuration = 'w' | 'h' | 'q' | '8' | '16' | '32';
export type Clef = 'treble' | 'bass';

export interface StaffToken {
  rest: boolean;
  /** "bb/3" (letra, acidente, oitava) — formato aceito pelo VexFlow. */
  key?: string;
  /** Acidente a desenhar (só quando muda dentro do compasso). */
  accidental?: 'b' | 'n';
  duration: StaffDuration;
  dots: 0 | 1;
  /** Liga com o próximo símbolo (nota que atravessa tempo ou compasso). */
  tie: boolean;
  noteId?: string;
  /** Tercina: tokens com o mesmo número formam um grupo de 3. */
  tuplet?: number;
  /** Início em ticks dentro do compasso. */
  start: Ticks;
}

export interface StaffBar {
  barId: string;
  label: string;
  sectionId: string;
  ending?: 1 | 2;
  /** Fórmula a mostrar ("2/4") quando muda ou no 1º compasso. */
  meter?: string;
  beats: number;
  unit: number;
  pickup: boolean;
  tokens: StaffToken[];
}

export interface Staff {
  clef: Clef;
  instrument: Instrument;
  bars: StaffBar[];
}

/** Trombone lê em clave de fá, som real; trompete em clave de sol, escrito (um tom acima). */
export function staffClef(instrument: Instrument): { clef: Clef; shift: number } {
  return instrument === 'trombone' ? { clef: 'bass', shift: 0 } : { clef: 'treble', shift: TRANSPOSE.trompete };
}

const LETTERS = ['c', 'd', 'd', 'e', 'e', 'f', 'g', 'g', 'a', 'a', 'b', 'b'] as const;
const FLAT = [false, true, false, true, false, false, true, false, true, false, true, false];

/** MIDI → "bb/3" (sempre com bemóis, como as tabelas do método). */
export function staffKey(p: Pitch): { key: string; letter: string; octave: number; flat: boolean } {
  const pc = ((p % 12) + 12) % 12;
  const octave = Math.floor(p / 12) - 1;
  const letter = LETTERS[pc]!;
  const flat = FLAT[pc]!;
  return { key: `${letter}${flat ? 'b' : ''}/${octave}`, letter, octave, flat };
}

/** Valores que dá para escrever com uma figura só (com ou sem ponto), do maior ao menor. */
const VALUES: { ticks: Ticks; duration: StaffDuration; dots: 0 | 1; base: Ticks }[] = [
  { ticks: 1920, duration: 'w', dots: 0, base: 1920 },
  { ticks: 1440, duration: 'h', dots: 1, base: 960 },
  { ticks: 960, duration: 'h', dots: 0, base: 960 },
  { ticks: 720, duration: 'q', dots: 1, base: 480 },
  { ticks: 480, duration: 'q', dots: 0, base: 480 },
  { ticks: 360, duration: '8', dots: 1, base: 240 },
  { ticks: 240, duration: '8', dots: 0, base: 240 },
  { ticks: 180, duration: '16', dots: 1, base: 120 },
  { ticks: 120, duration: '16', dots: 0, base: 120 },
  { ticks: 60, duration: '32', dots: 0, base: 60 },
];

/**
 * Quebra [start, end) em figuras. Uma figura só começa alinhada ao próprio valor
 * (até o tempo), para a partitura mostrar onde cai cada tempo.
 */
export function splitDuration(start: Ticks, end: Ticks, beat: Ticks = 480): { start: Ticks; ticks: Ticks; duration: StaffDuration; dots: 0 | 1 }[] {
  const out: { start: Ticks; ticks: Ticks; duration: StaffDuration; dots: 0 | 1 }[] = [];
  let s = start;
  while (end - s >= 60) {
    const v =
      VALUES.find(
        (x) =>
          s + x.ticks <= end &&
          s % (x.ticks === beat ? beat : Math.min(x.base, beat)) === 0 &&
          // fora do tempo, a figura não atravessa o tempo seguinte
          (s % beat === 0 || Math.floor(s / beat) === Math.floor((s + x.ticks - 1) / beat)),
      ) ?? VALUES.at(-1)!;
    out.push({ start: s, ticks: v.ticks, duration: v.duration, dots: v.dots });
    s += v.ticks;
  }
  return out;
}

interface Seg {
  start: Ticks;
  end: Ticks;
  note?: NoteEvent;
  /** Continua de outro compasso (liga com o anterior). */
  cont?: boolean;
  /** Continua no próximo compasso. */
  tieOut?: boolean;
}

/** Converte uma voz inteira em compassos de partitura, na ordem do documento (como o cartão). */
export function toStaff(arr: Arrangement, voiceId: string): Staff {
  const voice = arr.voices.find((v) => v.id === voiceId) ?? arr.voices[0]!;
  const { clef, shift } = staffClef(voice.instrument);
  const bars = [...resolveBars(arr).values()];
  const byBar = new Map<string, NoteEvent[]>();
  for (const n of voice.notes) byBar.set(n.bar, [...(byBar.get(n.bar) ?? []), n]);

  const out: StaffBar[] = [];
  let carry: { note: NoteEvent; remaining: Ticks } | null = null;
  let lastMeter = '';
  let tupletId = 0;

  bars.forEach((r, i) => {
    const notes = (byBar.get(r.bar.id) ?? []).sort((a, b) => a.start - b.start);
    const segs: Seg[] = [];
    let cursor = 0;
    if (carry && !(r.ending === 2 && bars[i - 1]?.ending === 1)) {
      const end = Math.min(carry.remaining, r.length, notes[0]?.start ?? r.length);
      segs.push({ start: 0, end, note: carry.note, cont: true, tieOut: carry.remaining > r.length });
      cursor = end;
      carry = carry.remaining > r.length ? { note: carry.note, remaining: carry.remaining - r.length } : null;
    } else carry = null;
    // a 2ª casa começa do mesmo ponto que a 1ª: herda a nota que entrou na 1ª casa
    if (r.ending === 2 && bars[i - 1]?.ending === 1) {
      const before = [...out].reverse().find((b) => b.ending !== 1 && b.ending !== 2 && b.sectionId === r.sectionId);
      const from = before ? bars.find((x) => x.bar.id === before.barId) : undefined;
      const last = from ? (byBar.get(from.bar.id) ?? []).at(-1) : undefined;
      if (from && last && last.start + last.dur > from.length) {
        const end = Math.min(last.start + last.dur - from.length, r.length, notes[0]?.start ?? r.length);
        segs.push({ start: 0, end, note: last, cont: true });
        cursor = end;
      }
    }
    for (const n of notes) {
      if (n.start > cursor) segs.push({ start: cursor, end: n.start });
      const next = notes.find((x) => x.start > n.start)?.start ?? Infinity;
      const end = Math.min(n.start + n.dur, next, r.length);
      segs.push({ start: n.start, end, note: n, tieOut: n.start + n.dur > r.length && next === Infinity });
      cursor = Math.max(cursor, end);
      if (n.start + n.dur > r.length && next === Infinity) carry = { note: n, remaining: n.start + n.dur - r.length };
    }
    if (cursor < r.length) segs.push({ start: cursor, end: r.length });

    const meter = meterLabel(r.meter);
    const bar: StaffBar = {
      barId: r.bar.id,
      label: r.label,
      sectionId: r.sectionId,
      ending: r.ending,
      meter: meter !== lastMeter ? meter : undefined,
      beats: r.meter.beats,
      unit: r.meter.unit,
      pickup: !!r.bar.pickup,
      tokens: tokensFor(segs, r, shift, () => ++tupletId),
    };
    lastMeter = meter;
    out.push(bar);
  });
  return { clef, instrument: voice.instrument, bars: out };
}

function tokensFor(segs: Seg[], r: ResolvedBar, shift: number, nextTuplet: () => number): StaffToken[] {
  const beat = r.meter.unit === 8 ? 720 : r.meter.unit === 2 ? 960 : 480;
  const tokens: StaffToken[] = [];
  const state = new Map<string, boolean>(); // letra+oitava → está com bemol?
  const triplet = tripletBeats(segs, r.length);
  const groups = new Map<number, number>();
  for (const seg of segs) {
    const pieces = splitTimed(seg.start, seg.end, beat, triplet);
    pieces.forEach((p, k) => {
      const last = k === pieces.length - 1;
      const t: StaffToken = { rest: !seg.note, duration: p.duration, dots: p.dots, tie: seg.note ? !last || !!seg.tieOut : false, start: p.start };
      if (p.tuplet !== undefined) {
        if (!groups.has(p.tuplet)) groups.set(p.tuplet, nextTuplet());
        t.tuplet = groups.get(p.tuplet);
      }
      if (seg.note) {
        const sk = staffKey(seg.note.pitch + shift);
        t.key = sk.key;
        t.noteId = seg.note.id;
        const id = `${sk.letter}${sk.octave}`;
        const prev = state.get(id) ?? false;
        // nota ligada não repete acidente
        if (!(k > 0 || seg.cont)) {
          if (sk.flat && !prev) t.accidental = 'b';
          if (!sk.flat && prev) t.accidental = 'n';
        }
        state.set(id, sk.flat);
      }
      tokens.push(t);
    });
  }
  return tokens;
}

/** Tempos (início em ticks) que usam tercina: algum limite cai em múltiplo de 160 e não de 120. */
function tripletBeats(segs: Seg[], length: Ticks): Set<number> {
  const out = new Set<number>();
  for (const s of segs)
    for (const x of [s.start, s.end])
      if (x % 120 !== 0 && x % 80 === 0 && x < length) out.add(Math.floor(x / 480) * 480);
  return out;
}

function splitTimed(start: Ticks, end: Ticks, beat: Ticks, triplet: Set<number>) {
  const out: { start: Ticks; duration: StaffDuration; dots: 0 | 1; tuplet?: number }[] = [];
  let s = start;
  while (s < end) {
    const b = Math.floor(s / 480) * 480;
    if (triplet.has(b)) {
      // dentro do tempo de tercina: valores ×1,5 (160 → colcheia, 320 → semínima, 80 → semicolcheia)
      const stop = Math.min(end, b + 480);
      for (const p of splitDuration(((s - b) * 3) / 2, ((stop - b) * 3) / 2, 720)) out.push({ start: b + (p.start * 2) / 3, duration: p.duration, dots: p.dots, tuplet: b });
      s = stop;
    } else {
      const stop = Math.min(end, ...[...triplet].filter((t) => t > s).map((t) => t), end);
      for (const p of splitDuration(s, stop, beat)) out.push({ start: p.start, duration: p.duration, dots: p.dots });
      s = stop;
    }
  }
  return out;
}

import { resolveBars, type ResolvedBar } from './meter';
import { PPQ, type Arrangement, type NoteEvent, type Ticks, type Voice } from './types';

export interface PlayedBar extends ResolvedBar {
  /** Índice do item da forma que tocou este compasso. */
  formIndex: number;
  /** Início absoluto na execução. */
  start: Ticks;
  startSec: number;
  durSec: number;
}

const secs = (ticks: Ticks, bpm: number) => (ticks / PPQ) * (60 / bpm);

/**
 * Desdobra a forma numa linha do tempo linear.
 * - Casas: se o próximo item da forma é a mesma seção, toca a 1ª casa; senão a 2ª.
 * - Anacruses no início de uma seção não tocam quando ela vem logo após ela mesma
 *   (a volta já vem pela 1ª casa).
 */
export function expandForm(arr: Arrangement): PlayedBar[] {
  const resolved = resolveBars(arr);
  const byId = new Map(arr.sections.map((s) => [s.id, s]));
  const out: PlayedBar[] = [];
  let t = 0;
  let sec = 0;

  arr.form.forEach((sid, formIndex) => {
    const s = byId.get(sid);
    if (!s) throw new Error(`Forma cita uma seção que não existe: "${sid}"`);
    const prev = arr.form[formIndex - 1];
    const next = arr.form[formIndex + 1];
    const bars = [...s.bars];
    if (prev === sid) while (bars[0]?.pickup) bars.shift();
    if (s.endings?.length) {
      const want = next === sid ? 1 : 2;
      const e = s.endings.find((x) => x.number === want) ?? s.endings[0]!;
      bars.push(...e.bars);
    }
    for (const b of bars) {
      const r = resolved.get(b.id)!;
      const durSec = secs(r.length, r.tempoBpm);
      out.push({ ...r, formIndex, start: t, startSec: sec, durSec });
      t += r.length;
      sec += durSec;
    }
  });
  return out;
}

/** Converte um instante absoluto em segundos, respeitando o andamento de cada compasso. */
export function ticksToSeconds(played: PlayedBar[], abs: Ticks): number {
  for (const p of played) {
    if (abs < p.start + p.length) return p.startSec + secs(Math.max(0, abs - p.start), p.tempoBpm);
  }
  const last = played.at(-1);
  if (!last) return 0;
  return last.startSec + last.durSec + secs(abs - (last.start + last.length), last.tempoBpm);
}

export interface PlayedNote {
  note: NoteEvent;
  bar: PlayedBar;
  start: Ticks;
  end: Ticks;
  startSec: number;
  endSec: number;
}

/** Notas de uma voz na ordem em que são tocadas (uma entrada por vez que soam). */
export function expandNotes(arr: Arrangement, voice: Voice, played = expandForm(arr)): PlayedNote[] {
  const byBar = new Map<string, NoteEvent[]>();
  for (const n of voice.notes) {
    const list = byBar.get(n.bar) ?? [];
    list.push(n);
    byBar.set(n.bar, list);
  }
  const out: PlayedNote[] = [];
  for (const p of played) {
    for (const note of (byBar.get(p.bar.id) ?? []).slice().sort((a, b) => a.start - b.start)) {
      const start = p.start + note.start;
      const end = start + note.dur;
      out.push({ note, bar: p, start, end, startSec: ticksToSeconds(played, start), endSec: ticksToSeconds(played, end) });
    }
  }
  return out;
}

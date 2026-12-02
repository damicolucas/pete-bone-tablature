import { cellAt, cellsFor, type Cell } from './instruments';
import { resolveBars } from './meter';
import type { Arrangement, Fingering, Instrument, NoteEvent, Voice } from './types';

export interface FingeringResult {
  /** Ausente quando a nota está fora da extensão. */
  cell?: Cell;
  source: 'manual' | 'auto' | 'none';
}

const WEIGHTS: Record<Instrument, { position: number; embouchure: number; alt: number }> = {
  // Na vara, a distância entre posições pesa mais que no pisto.
  trombone: { position: 1, embouchure: 0.5, alt: 3 },
  trompete: { position: 0.3, embouchure: 0.5, alt: 3 },
};

/** Notas da voz em ordem de documento (ordem dos compassos, depois início). */
export function notesInOrder(arr: Arrangement, voice: Voice): NoteEvent[] {
  const order = new Map<string, number>();
  let i = 0;
  for (const id of resolveBars(arr).keys()) order.set(id, i++);
  return voice.notes
    .filter((n) => order.has(n.bar))
    .slice()
    .sort((a, b) => order.get(a.bar)! - order.get(b.bar)! || a.start - b.start);
}

/**
 * Escolhe posição + embocadura para cada nota da voz.
 * Quando há mais de uma célula possível, usa Viterbi na voz inteira para
 * minimizar o movimento entre notas seguidas, penalizando células cinzas.
 * Um `fingering` manual vira restrição fixa.
 */
export function toFingering(arr: Arrangement, voice: Voice): Map<string, FingeringResult> {
  const w = WEIGHTS[voice.instrument];
  const notes = notesInOrder(arr, voice);
  const result = new Map<string, FingeringResult>();

  // Trechos separados por notas fora da extensão são otimizados independentemente.
  let run: { note: NoteEvent; options: Cell[]; manual: boolean }[] = [];
  const flush = () => {
    if (run.length) solve(run, w).forEach((cell, i) => result.set(run[i]!.note.id, { cell, source: run[i]!.manual ? 'manual' : 'auto' }));
    run = [];
  };

  for (const note of notes) {
    const manual = note.fingering ? cellAt(note.fingering, voice.instrument) : undefined;
    const options = manual ? [manual] : cellsFor(note.pitch, voice.instrument);
    if (!options.length) {
      flush();
      result.set(note.id, { source: 'none' });
      continue;
    }
    run.push({ note, options, manual: !!manual });
  }
  flush();
  return result;
}

function solve(run: { options: Cell[] }[], w: (typeof WEIGHTS)[Instrument]): Cell[] {
  const unary = (c: Cell) => (c.alt ? w.alt : 0);
  const move = (a: Cell, b: Cell) => w.position * Math.abs(a.position - b.position) + w.embouchure * Math.abs(a.embouchure - b.embouchure);

  let cost = run[0]!.options.map(unary);
  const back: number[][] = [];
  for (let i = 1; i < run.length; i++) {
    const prev = run[i - 1]!.options;
    const cur = run[i]!.options;
    const nextCost: number[] = [];
    const ptr: number[] = [];
    cur.forEach((c) => {
      let best = Infinity;
      let arg = 0;
      prev.forEach((p, j) => {
        const v = cost[j]! + move(p, c);
        if (v < best) {
          best = v;
          arg = j;
        }
      });
      nextCost.push(best + unary(c));
      ptr.push(arg);
    });
    cost = nextCost;
    back.push(ptr);
  }

  let k = cost.indexOf(Math.min(...cost));
  const picked: Cell[] = new Array(run.length);
  for (let i = run.length - 1; i >= 0; i--) {
    picked[i] = run[i]!.options[k]!;
    if (i > 0) k = back[i - 1]![k]!;
  }
  return picked;
}

/** Atalho para mostrar no cartão: posição e embocadura. */
export function fingeringOf(r: FingeringResult | undefined): Fingering | undefined {
  return r?.cell ? { position: r.cell.position, embouchure: r.cell.embouchure } : undefined;
}

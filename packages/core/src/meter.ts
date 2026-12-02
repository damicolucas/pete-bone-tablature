import { PPQ, type Arrangement, type Bar, type Meter, type Ticks } from './types';

/** Duração de um compasso cheio. 2/4 = 960, 3/4 = 1440, 4/4 = 1920, 6/8 = 1440. */
export function ticksPerBar(m: Meter): Ticks {
  return (m.beats * PPQ * 4) / m.unit;
}

/** Compasso composto (6/8, 9/8, 12/8): o pulso é a semínima pontuada. */
export function isCompound(m: Meter): boolean {
  return m.unit === 8 && m.beats % 3 === 0 && m.beats > 3;
}

/**
 * Pulsos do compasso: os pontos grandes da régua.
 * 2/4 → 2 pulsos de 480 · 3/4 → 3 de 480 · 4/4 → 4 de 480 · 6/8 → 2 de 720.
 */
export function pulses(m: Meter): { count: number; ticks: Ticks } {
  const unitTicks = (PPQ * 4) / m.unit;
  if (isCompound(m)) return { count: m.beats / 3, ticks: unitTicks * 3 };
  return { count: m.beats, ticks: unitTicks };
}

export function meterLabel(m: Meter): string {
  return `${m.beats}/${m.unit}`;
}

/** Compasso com fórmula, andamento, duração e rótulo já resolvidos. */
export interface ResolvedBar {
  bar: Bar;
  sectionId: string;
  /** Casa a que pertence (1 ou 2), se for o caso. */
  ending?: 1 | 2;
  meter: Meter;
  tempoBpm: number;
  length: Ticks;
  /** Número dentro da seção (1, 2, 3...). Anacruse = 0. */
  number: number;
  /** Rótulo para ensaio: "A9". Anacruse = "A·anac". */
  label: string;
  /** A fórmula mudou neste compasso (mostrar acima no cartão). */
  meterChanged: boolean;
}

/**
 * Resolve todos os compassos em ordem de documento (seções na ordem em que
 * foram definidas). Fórmula e andamento passam de um compasso para o seguinte.
 * Cada casa começa do estado do fim do corpo da seção; a seção seguinte
 * continua do fim da última casa.
 */
export function resolveBars(arr: Arrangement): Map<string, ResolvedBar> {
  const out = new Map<string, ResolvedBar>();
  let meter = arr.meter;
  let tempo = arr.tempoBpm;
  let first = true;

  const walk = (bars: Bar[], sectionId: string, sectionName: string, startNumber: number, ending?: 1 | 2) => {
    let n = startNumber;
    for (const bar of bars) {
      const prevMeter = meter;
      if (bar.meter) meter = bar.meter;
      if (bar.tempoBpm) tempo = bar.tempoBpm;
      const changed = first || prevMeter.beats !== meter.beats || prevMeter.unit !== meter.unit;
      first = false;
      if (out.has(bar.id)) throw new Error(`Compasso com id repetido: "${bar.id}"`);
      const number = bar.pickup ? 0 : ++n;
      out.set(bar.id, {
        bar,
        sectionId,
        ending,
        meter,
        tempoBpm: tempo,
        length: bar.length ?? ticksPerBar(meter),
        number,
        label: bar.pickup ? `${sectionName}·anac` : `${sectionName}${number}`,
        meterChanged: changed,
      });
    }
    return n;
  };

  for (const s of arr.sections) {
    const n = walk(s.bars, s.id, s.name, 0);
    const bodyMeter = meter;
    const bodyTempo = tempo;
    for (const e of s.endings ?? []) {
      meter = bodyMeter;
      tempo = bodyTempo;
      walk(e.bars, s.id, s.name, n, e.number);
    }
  }
  return out;
}

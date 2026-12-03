import { expandForm } from './form';
import { pulses } from './meter';
import type { Arrangement, Ticks } from './types';

/**
 * Entrada da fanfarra: a contagem da regente e em que ponto dela a música começa
 * (na cabeça do tempo ou no contratempo), calculado pela anacruse.
 */
export interface EntryPoint {
  /** Palavras da contagem, uma por tempo. */
  count: string[];
  /** Duração de um tempo da contagem. */
  pulse: Ticks;
  /** Quanto a 1ª nota vem antes do "1" do 1º compasso (negativo: depois). */
  lead: Ticks;
  onBeat: boolean;
  /** Explicação para o cartão/editor: "Entra no contratempo do 4". */
  text: string;
}

/** "1, 2, 3 e 4" → ["1", "2", "3", "4"]; "3 4" → ["3", "4"]. */
export function parseCount(text: string): string[] {
  return text
    .split(/[\s,;/–-]+|\be\b/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 16);
}

/** Contagem padrão: um compasso da fórmula do 1º compasso cheio ("1 2 3 4" em 4/4, "1 2" em 6/8). */
export function defaultCount(arr: Arrangement): string[] {
  const first = expandForm(arr).find((b) => !b.bar.pickup);
  const n = first ? pulses(first.meter).count : 4;
  return Array.from({ length: n }, (_, i) => String(i + 1));
}

export function entryPoint(arr: Arrangement): EntryPoint {
  const played = expandForm(arr);
  const count = arr.countIn?.length ? arr.countIn : defaultCount(arr);
  const downbeat = played.find((b) => !b.bar.pickup);
  const pulse = downbeat ? pulses(downbeat.meter).ticks : 480;
  // 1ª nota de qualquer voz, em ticks absolutos
  let first = Infinity;
  for (const v of arr.voices)
    for (const n of v.notes) {
      const b = played.find((p) => p.bar.id === n.bar);
      if (b) first = Math.min(first, b.start + n.start);
    }
  const d = downbeat?.start ?? 0;
  const lead = Number.isFinite(first) ? d - first : 0;
  const onBeat = lead % pulse === 0;
  return { count, pulse, lead, onBeat, text: describe(lead, pulse, onBeat, count) };
}

function describe(lead: Ticks, pulse: Ticks, onBeat: boolean, count: string[]): string {
  if (lead === 0) return 'Entra no 1, logo depois da contagem.';
  if (lead < 0) {
    const beat = Math.floor(-lead / pulse) + 1;
    return onBeat ? `Entra no ${beat}º tempo do 1º compasso, depois da contagem.` : `Entra no contratempo do ${beat}º tempo do 1º compasso.`;
  }
  // a anacruse toca por cima do fim da contagem
  const beatsBack = Math.ceil(lead / pulse);
  const word = count[count.length - beatsBack];
  if (!word) return `Entra ${(lead / pulse).toLocaleString('pt-BR')} tempo(s) antes do 1, antes de a contagem começar.`;
  if (onBeat) return `Entra na cabeça do “${word}” da contagem.`;
  const frac = (lead % pulse) / pulse;
  return frac === 0.5 ? `Entra no contratempo do “${word}” da contagem.` : `Entra depois do “${word}” da contagem (no meio do tempo).`;
}

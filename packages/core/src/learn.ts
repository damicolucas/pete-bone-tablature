import { TABLES, type Cell } from './instruments';
import type { Fingering, Instrument } from './types';

/**
 * Exercícios para quem está começando: achar a posição de uma nota da tabela.
 * Sem aleatoriedade escondida: quem chama passa o gerador (fica testável).
 */
export interface PositionQuestion {
  answer: Cell;
  /** 4 opções (posição + embocadura), uma delas a certa, em ordem embaralhada. */
  choices: Fingering[];
}

export function positionQuestion(instrument: Instrument, random: () => number = Math.random, maxEmbouchure = 5): PositionQuestion {
  const pool = TABLES[instrument].filter((c) => !c.alt && c.embouchure <= maxEmbouchure);
  const answer = pool[Math.floor(random() * pool.length)]!;
  const same = (a: Fingering, b: Fingering) => a.position === b.position && a.embouchure === b.embouchure;
  // distratores parecidos (mesma posição ou mesma embocadura) primeiro; nunca dois com o mesmo som
  const shuffled = TABLES[instrument]
    .filter((c) => !same(c, answer))
    .map((c) => ({ c, k: random() + (c.position === answer.position || c.embouchure === answer.embouchure ? 0 : 1) }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c);
  const picked: Cell[] = [answer];
  // no modo fácil, as opções erradas também ficam nas embocaduras fáceis (se der)
  for (const c of [...shuffled.filter((c) => c.embouchure <= maxEmbouchure), ...shuffled]) if (picked.length < 4 && !picked.some((p) => p.concert === c.concert)) picked.push(c);
  const choices: Fingering[] = picked.map((c) => ({ position: c.position, embouchure: c.embouchure }));
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [choices[i], choices[j]] = [choices[j]!, choices[i]!];
  }
  return { answer, choices };
}

/** Figuras de ritmo e como aparecem na tablatura (em colcheias da régua). */
export const FIGURES = [
  { name: 'Semibreve', ticks: 1920, beats: '4 tempos' },
  { name: 'Mínima', ticks: 960, beats: '2 tempos' },
  { name: 'Semínima pontuada', ticks: 720, beats: '1 tempo e meio' },
  { name: 'Semínima', ticks: 480, beats: '1 tempo' },
  { name: 'Colcheia', ticks: 240, beats: 'meio tempo' },
  { name: 'Semicolcheia', ticks: 120, beats: '¼ de tempo' },
  { name: 'Tercina de colcheias', ticks: 160, beats: '3 notas em 1 tempo' },
] as const;

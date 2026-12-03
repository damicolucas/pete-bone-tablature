import type { NoteEvent, Pitch, Voice } from './types';

/** Quantas linhas alternativas (a/b) a voz tem. 1 = nenhuma. */
export function lineCount(voice: Voice): number {
  return voice.notes.reduce((m, n) => Math.max(m, (n.alternatives?.length ?? 0) + 1), 1);
}

/** Altura que uma nota toca na linha escolhida (1 = principal). Sem essa linha, toca a principal. */
export function pitchOnLine(n: NoteEvent, line: number): Pitch {
  return line <= 1 ? n.pitch : (n.alternatives?.[line - 2] ?? n.pitch);
}

/**
 * Cópia da voz seguindo uma linha só, sem alternativas.
 * Útil para o player ("tocar a linha 2") e para um cartão de uma linha só.
 */
export function voiceOnLine(voice: Voice, line: number): Voice {
  return {
    ...voice,
    id: `${voice.id}@${line}`,
    notes: voice.notes.map(({ alternatives: _a, ...n }) => ({ ...n, pitch: pitchOnLine({ ...n, alternatives: _a }, line) })),
  };
}

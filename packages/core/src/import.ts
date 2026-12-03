import type { Arrangement, Instrument } from './types';

/** Aviso de uma importação (PDF, MusicXML), para revisar no app. */
export interface ImportIssue {
  /** Número do compasso na partitura (1, 2, 3...). */
  bar?: number;
  message: string;
}

export interface ImportResult {
  arrangement: Arrangement;
  issues: ImportIssue[];
  /** Resumo para mostrar ao usuário. */
  summary: {
    bars: number;
    notes: number;
    sections: string[];
    /** Instrumento da 1ª voz. */
    instrument: Instrument;
    /** Quanto a partitura está escrita acima do som real (trompete em Si♭ = 2). */
    writtenTransposition: number;
    /** Nome de cada voz importada. */
    voices?: string[];
  };
}

/** Adivinha o instrumento pelo nome da parte; sem nome, pela região das notas. */
export function guessInstrument(name: string, concertPitches: number[]): Instrument {
  if (/tromb|bone|tbn|tuba|bombard|euph|bari/i.test(name)) return 'trombone';
  if (/trump|trompet|tpt|corn|flug|clarim/i.test(name)) return 'trompete';
  if (!concertPitches.length) return 'trompete';
  const mean = concertPitches.reduce((a, b) => a + b, 0) / concertPitches.length;
  return mean < 58 ? 'trombone' : 'trompete';
}

export const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'importada';

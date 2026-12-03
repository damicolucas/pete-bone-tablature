import type { Pitch } from './types';

const NAMES = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'] as const;
const BASE: Record<string, number> = { Do: 0, Re: 2, Mi: 4, Fa: 5, Sol: 7, La: 9, Si: 11 };

/**
 * Converte um nome em português para MIDI. Aceita bemol ("Sib3", "Reb4")
 * e sustenido ("Do#4"). Oitava no padrão científico: Do4 = 60.
 */
export function parseNote(name: string): Pitch {
  const m = /^(Do|Re|Mi|Fa|Sol|La|Si)(b|#)?(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`Nota inválida: "${name}"`);
  const [, base, acc, oct] = m;
  const semis = BASE[base!]! + (acc === 'b' ? -1 : acc === '#' ? 1 : 0);
  return (Number(oct) + 1) * 12 + semis;
}

/** Só o nome, sem oitava ("Sib"), como se fala na fanfarra. */
export function pitchClassName(p: Pitch): string {
  return NAMES[((p % 12) + 12) % 12]!;
}

/** MIDI → nome em português, sempre com bemóis (como nas tabelas do método). */
export function noteName(p: Pitch): string {
  return `${NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
}

const LETTERS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** Nome americano com oitava ("Bb4"), como na tabela impressa da fanfarra. */
export function letterName(p: Pitch): string {
  return `${LETTERS[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
}

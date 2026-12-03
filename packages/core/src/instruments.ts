import { parseNote } from './pitch';
import type { Embouchure, Fingering, Instrument, Pitch, Position } from './types';

/**
 * Tabelas do método de posições (Pete Bone), linha = posição 1–7,
 * coluna = embocadura ("prateleira"), do grave ao agudo. Notas ESCRITAS.
 * Prefixo "*" = célula cinza na tabela original (posição alternativa ou nota difícil).
 * null = não existe.
 * Fonte: "Tablatura Bocas Malditas" (CWB, 2026), última página do Caderno Bone/Tuba.
 */
type Row = readonly (string | null)[];

const TROMPETE: readonly Row[] = [
  ['Do4', 'Sol4', 'Do5', 'Mi5', 'Sol5', '*Do6'],
  ['Si3', 'Solb4', 'Si4', 'Mib5', 'Solb5', '*Si5'],
  ['Sib3', 'Fa4', 'Sib4', 'Re5', 'Fa5', '*Sib5'],
  ['La3', 'Mi4', 'La4', 'Reb5', '*Mi5', '*La5'],
  ['Lab3', 'Mib4', 'Lab4', '*Do5', '*Mib5', '*Lab5'],
  ['Sol3', 'Re4', '*Sol4', '*Si4', '*Re5', null],
  ['Solb3', 'Reb4', '*Solb4', '*Sib4', '*Reb5', null],
];

const TROMBONE: readonly Row[] = [
  ['Sib3', 'Fa4', 'Sib4', 'Re5', 'Fa5'],
  ['La3', 'Mi4', 'La4', 'Reb5', 'Mi5'],
  ['Lab3', 'Mib4', 'Lab4', 'Do5', 'Mib5'],
  ['Sol3', 'Re4', 'Sol4', 'Si4', '*Re5'],
  ['Solb3', 'Reb4', 'Solb4', '*Sib4', '*Reb5'],
  ['Fa3', 'Do4', '*Fa4', '*La4', '*Do5'],
  ['Mi3', 'Si3', '*Mi4', '*Lab4', null],
];

/** Pistos do trompete em cada posição (como na tabela da fanfarra: 0 = solto). */
export const VALVES: Record<Position, string> = { 1: '000', 2: '020', 3: '100', 4: '120', 5: '023', 6: '103', 7: '123' };

/** Maior embocadura do instrumento (trompete tem a 6ª). */
export function maxEmbouchure(instrument: Instrument): Embouchure {
  return instrument === 'trompete' ? 6 : 5;
}

/**
 * Nota escrita = som real + TRANSPOSE.
 * Trombone: confirmado no áudio de Turma do Funil (tabela La3 soa La2).
 * Trompete em Si♭: soa um tom abaixo do escrito (a confirmar com gravação do grupo).
 */
export const TRANSPOSE: Record<Instrument, number> = { trombone: 12, trompete: 2 };

export interface Cell extends Fingering {
  /** Nota escrita (como na tabela). */
  written: Pitch;
  /** Som real. */
  concert: Pitch;
  /** Célula cinza: posição alternativa. */
  alt: boolean;
}

function build(rows: readonly Row[], instrument: Instrument): Cell[] {
  const cells: Cell[] = [];
  rows.forEach((row, r) =>
    row.forEach((raw, c) => {
      if (!raw) return;
      const alt = raw.startsWith('*');
      const written = parseNote(alt ? raw.slice(1) : raw);
      cells.push({
        position: (r + 1) as Position,
        embouchure: (c + 1) as Embouchure,
        written,
        concert: written - TRANSPOSE[instrument],
        alt,
      });
    }),
  );
  return cells;
}

export const TABLES: Record<Instrument, readonly Cell[]> = {
  trompete: build(TROMPETE, 'trompete'),
  trombone: build(TROMBONE, 'trombone'),
};

/** Todas as formas de tocar uma altura (som real) no instrumento. Vazio = fora da extensão. */
export function cellsFor(pitch: Pitch, instrument: Instrument): Cell[] {
  return TABLES[instrument].filter((c) => c.concert === pitch);
}

/** Célula exata de uma posição + embocadura, se existir. */
export function cellAt(f: Fingering, instrument: Instrument): Cell | undefined {
  return TABLES[instrument].find((c) => c.position === f.position && c.embouchure === f.embouchure);
}

/** Extensão do instrumento em som real. */
export function range(instrument: Instrument): { low: Pitch; high: Pitch } {
  const ps = TABLES[instrument].map((c) => c.concert);
  return { low: Math.min(...ps), high: Math.max(...ps) };
}

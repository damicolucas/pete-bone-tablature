import { readFileSync } from 'node:fs';
import { parseArrangement, type Arrangement } from '../src';

export function loadTurma(): Arrangement {
  const url = new URL('../fixtures/turma-do-funil-trombone.json', import.meta.url);
  return parseArrangement(readFileSync(url, 'utf8'));
}

/** Arranjo mínimo para testes de fórmula de compasso. */
export function tiny(over: Partial<Arrangement> = {}): Arrangement {
  return {
    schemaVersion: 1,
    id: 't',
    title: 'Teste',
    version: 1,
    meter: { beats: 4, unit: 4 },
    tempoBpm: 120,
    sections: [{ id: 'A', name: 'A', bars: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3', meter: { beats: 3, unit: 4 } }, { id: 'a4' }] }],
    form: ['A'],
    voices: [{ id: 'v', name: 'Trompete', instrument: 'trompete', notes: [] }],
    ...over,
  };
}

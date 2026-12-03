import type { Arrangement } from './types';

export class ArrangementError extends Error {
  constructor(public problems: string[]) {
    super(`Arquivo de arranjo inválido:\n- ${problems.join('\n- ')}`);
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lê um `.pbtab.json` (texto ou objeto já parseado) e confere a forma básica. */
export function parseArrangement(input: string | unknown): Arrangement {
  const data: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  const p: string[] = [];
  if (!isObj(data)) throw new ArrangementError(['o conteúdo não é um objeto']);
  if (data.schemaVersion !== 1) p.push(`schemaVersion ${String(data.schemaVersion)} não suportado (esperado 1)`);
  for (const k of ['id', 'title'] as const) if (typeof data[k] !== 'string') p.push(`"${k}" ausente`);
  if (!isObj(data.meter)) p.push('"meter" ausente');
  if (typeof data.tempoBpm !== 'number') p.push('"tempoBpm" ausente');
  for (const k of ['sections', 'form', 'voices'] as const) if (!Array.isArray(data[k])) p.push(`"${k}" deve ser uma lista`);
  if (p.length) throw new ArrangementError(p);

  const barIds = new Set<string>();
  for (const s of data.sections as unknown[]) {
    if (!isObj(s) || !Array.isArray(s.bars)) {
      p.push('seção sem compassos');
      continue;
    }
    const all = [...(s.bars as unknown[]), ...((s.endings as { bars?: unknown[] }[] | undefined) ?? []).flatMap((e) => e.bars ?? [])];
    for (const b of all) {
      if (!isObj(b) || typeof b.id !== 'string') p.push(`seção "${String(s.id)}": compasso sem id`);
      else if (barIds.has(b.id)) p.push(`compasso com id repetido: "${b.id}"`);
      else barIds.add(b.id);
    }
  }
  if (data.countIn !== undefined && (!Array.isArray(data.countIn) || !data.countIn.every((w) => typeof w === 'string'))) p.push('"countIn" deve ser uma lista de palavras');
  for (const v of data.voices as unknown[]) {
    if (!isObj(v) || (v.instrument !== 'trompete' && v.instrument !== 'trombone')) p.push('voz com instrumento desconhecido');
    else if (!Array.isArray(v.notes)) p.push(`voz "${String(v.name)}" sem lista de notas`);
  }
  if (p.length) throw new ArrangementError(p);
  return data as unknown as Arrangement;
}

export function stringifyArrangement(arr: Arrangement): string {
  return JSON.stringify(arr, null, 2) + '\n';
}

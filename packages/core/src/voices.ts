import type { Arrangement, Instrument, Voice } from './types';

/** Instrumento pelo nome da voz ("Trombone 2" → trombone). */
export function instrumentFromName(name: string): Instrument | undefined {
  if (/bone/i.test(name)) return 'trombone';
  if (/pete|trompete|trumpet/i.test(name)) return 'trompete';
  return undefined;
}

/**
 * Voz de uma música para imprimir/tocar pedindo pelo nome (ex.: no repertório).
 * Mesmo nome → ela. Senão, a do mesmo instrumento ("Trombone 2" numa música que só
 * tem "Trombone" usa "Trombone"), preferindo o mesmo número. Sem esse instrumento → undefined.
 */
export function pickVoice(arr: Arrangement, name: string, instrument?: Instrument): Voice | undefined {
  const exact = arr.voices.find((v) => v.name === name);
  if (exact) return exact;
  const inst = instrument ?? instrumentFromName(name);
  const same = arr.voices.filter((v) => (inst ? v.instrument === inst : false));
  if (!same.length) return undefined;
  const num = /(\d+)\s*$/.exec(name)?.[1];
  return same.find((v) => num && new RegExp(`\\b${num}\\s*$`).test(v.name)) ?? same.find((v) => !/\d\s*$/.test(v.name)) ?? same[0];
}

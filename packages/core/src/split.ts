import { slugify } from './import';
import { resolveBars } from './meter';
import type { Arrangement, Section } from './types';

/**
 * Divide um arranjo em vários, um por seção (ex.: um PDF com três músicas).
 * Cada novo arranjo leva a fórmula e o andamento em vigor no começo da seção,
 * as notas das vozes naquela seção e as repetições dela na forma.
 */
export function splitBySections(arr: Arrangement, sectionIds = arr.sections.map((s) => s.id)): Arrangement[] {
  const resolved = resolveBars(arr);
  return sectionIds.map((sid) => {
    const s = arr.sections.find((x) => x.id === sid);
    if (!s) throw new Error(`Seção não encontrada: "${sid}"`);
    const firstBar = s.bars[0]!;
    const r = resolved.get(firstBar.id)!;
    const section: Section = structuredClone(s);
    section.bars[0] = { ...section.bars[0]!, meter: r.meter, tempoBpm: r.tempoBpm };
    const ids = new Set([...s.bars, ...(s.endings ?? []).flatMap((e) => e.bars)].map((b) => b.id));
    const times = arr.form.filter((f) => f === sid).length || 1;
    return {
      ...structuredClone(arr),
      id: `${arr.id}-${slugify(s.name)}`,
      title: s.name,
      meter: r.meter,
      tempoBpm: r.tempoBpm,
      sections: [{ ...section, name: 'A' }],
      form: Array<string>(times).fill(s.id),
      voices: arr.voices.map((v) => ({ ...v, notes: v.notes.filter((n) => ids.has(n.bar)).map((n) => ({ ...n })) })),
    };
  });
}

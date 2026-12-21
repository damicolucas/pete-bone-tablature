// Uso: npx tsx scripts/rhythm-export.ts <biblioteca> <id da música> <saída.json>
// Notas esperadas de cada seção (na ordem do papel), por voz, para alinhar com uma gravação.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArrangement, resolveBars, sectionNotes } from '@pbtab/core';
const [, , LIB, ID, OUT] = process.argv as string[];
const lib = JSON.parse(readFileSync(LIB!, 'utf8'));
const a = parseArrangement(lib.songs.find((s: { id: string }) => s.id === ID));
const resolved = resolveBars(a);
const pend = new Set((a.rhythmPending ?? []).map((p) => `${p.voiceId}|${p.sectionId}`));
const out = {
  id: a.id,
  title: a.title,
  voices: a.voices.map((v) => ({
    id: v.id,
    instrument: v.instrument,
    sections: a.sections.map((s) => {
      const r = resolved.get(s.bars[0]!.id)!;
      return {
        id: s.id,
        name: s.name,
        pending: pend.has(`${v.id}|${s.id}`),
        meter: r.meter,
        bpm: r.tempoBpm,
        notes: sectionNotes(s, v).map((n) => ({ id: n.id, pitch: n.pitch, alts: n.alternatives ?? [] })),
      };
    }),
  })),
};
writeFileSync(OUT!, JSON.stringify(out, null, 1));
console.log(out.title, out.voices.map((v) => `${v.id}: ${v.sections.map((s) => `${s.name}${s.pending ? '*' : ''}(${s.notes.length})`).join(' ')}`).join('\n'));

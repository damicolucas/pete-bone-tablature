// Uso: npx tsx scripts/inspect.ts arquivo.pdf — mostra compasso a compasso o que o importador leu.
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { noteName, validateBars } from '@pbtab/core';
import { importPdf } from '../src';
const doc = await getDocument({ data: new Uint8Array(readFileSync(process.argv[2]!)), fontExtraProperties: true }).promise;
const r = await importPdf(doc as never);
console.log(r.summary);
console.log(r.issues.map((i) => i.message).join('\n'));
const a = r.arrangement;
const bars = a.sections.flatMap((s) => s.bars.map((b) => ({ s: s.name, b })));
for (const { s, b } of bars) {
  const ns = a.voices[0]!.notes.filter((n) => n.bar === b.id).map((n) => `${noteName(n.pitch + 2)}:${n.start / 240}+${n.dur / 240}`);
  console.log(s.slice(0, 8).padEnd(8), b.id.padEnd(4), b.meter ? `${b.meter.beats}/${b.meter.unit}` : '   ', b.tempoBpm ?? '', ns.join(' '));
}
console.log('validate', validateBars(a).map((i) => i.message));

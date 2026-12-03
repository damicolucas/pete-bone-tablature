// Uso: npx tsx scripts/caderno.ts arquivo.pdf… — mostra o que o leitor de cadernos entendeu.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPage, readCaderno } from '../src';
const fmt = (f: { position: number; embouchure: number }) => `${f.position}${['', '_', '', 'b', 'o', '^', "'"][f.embouchure]}`;
for (const file of process.argv.slice(2)) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(file)), fontExtraProperties: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage((await doc.getPage(i)) as never));
  const r = readCaderno(pages, basename(file));
  const s = r.sheet;
  console.log(`\n### ${basename(file)} → ${s.title} | ${s.voiceName} | arr ${s.arranger ?? '-'} | forma ${s.formText ?? '-'} | ent ${s.entry ?? '-'}`);
  for (const sec of s.sections) {
    console.log(`  [${sec.name}]${sec.cue ? ` “${sec.cue}”` : ''}`);
    for (const l of sec.lines) console.log('    ' + l.map((n) => fmt(n.fingering) + (n.alternatives ? '/' + n.alternatives.map(fmt).join('/') : '') + (n.holdBeats ? '…' : '')).join(' '));
  }
  if (s.remarks?.length) console.log('  obs:', s.remarks.join(' || '));
  if (r.issues.length) console.log('  !', r.issues.map((i) => i.message).join(' | '));
}

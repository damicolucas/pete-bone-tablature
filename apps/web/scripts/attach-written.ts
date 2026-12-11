// Uso: npx tsx scripts/attach-written.ts <pasta dos cadernos> <lista.json> <biblioteca.pbtab.json> <saída.pbtab.json>
// Lê os cadernos de cada música e copia o jeito do papel (separadores e quebras de linha) para as
// notas da biblioteca, casando a sequência de notas. Não muda nota, ritmo, compasso nem forma.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { attachWritten, slugify, type Arrangement } from '@pbtab/core';
import { cadernoToImport, extractPage } from '@pbtab/pdf-import';

const [, , ROOT, SPEC_FILE, LIB, OUT] = process.argv as [string, string, string, string, string, string];
if (!OUT) throw new Error('Uso: attach-written.ts <pasta dos cadernos> <lista.json> <biblioteca> <saída>');
type Spec = { folder: string; title?: string; files?: string[] };
const specs: Spec[] = JSON.parse(readFileSync(SPEC_FILE, 'utf8'));
const lib = JSON.parse(readFileSync(LIB, 'utf8')) as { songs: Arrangement[] };
const report: string[] = [];
for (const spec of specs) {
  const title = spec.title ?? spec.folder;
  const idx = lib.songs.findIndex((s) => s.id === slugify(title));
  if (idx < 0 || !spec.files?.length) {
    report.push(`${title}: ${idx < 0 ? 'não está na biblioteca' : 'sem caderno'}`);
    continue;
  }
  let song = lib.songs[idx]!;
  const done = new Set<string>();
  for (const f of spec.files) {
    const doc = await getDocument({ data: new Uint8Array(readFileSync(join(ROOT, spec.folder, f))), fontExtraProperties: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage((await doc.getPage(i)) as never));
    const paper = cadernoToImport(pages, f).arrangement;
    for (const pv of paper.voices) {
      const tv = song.voices.find((v) => v.instrument === pv.instrument && !done.has(v.id));
      if (!tv) continue;
      const r = attachWritten(song, tv.id, paper, pv.id);
      // casou pouco: provavelmente é outro arranjo; melhor deixar sem o jeito do papel
      if (r.matched < Math.min(r.total, r.paperTotal) * 0.8) {
        report.push(`${title} · ${tv.name}: casou só ${r.matched} de ${r.total} (papel ${r.paperTotal}) — não apliquei`);
        continue;
      }
      song = r.arrangement;
      done.add(tv.id);
      report.push(`${title} · ${tv.name}: ${r.matched}/${r.total} notas (papel ${r.paperTotal})`);
    }
  }
  lib.songs[idx] = song;
}
writeFileSync(OUT, JSON.stringify(lib));
console.log(report.join('\n'));

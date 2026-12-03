// Uso: npx tsx scripts/build-base.ts <pasta dos cadernos> <saída> — converte a base de cadernos da fanfarra (um .pbtab.json por música + relatório).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mergeDraftVoices, parseArrangement, slugify, stringifyArrangement, validateBars, type Arrangement } from '@pbtab/core';
import { cadernoToImport, extractPage } from '@pbtab/pdf-import';
import { importMuseScore } from '@pbtab/musicxml';
import turma from '@pbtab/core/fixtures/turma-do-funil-trombone.json';

const [, , ROOT, OUT] = process.argv as [string, string, string, string];
type Spec = { folder: string; title?: string; files?: string[]; mscz?: string; base?: 'turma' };
const SONGS: Spec[] = [
  { folder: 'Abre Alas', files: ['AbreAlas.pdf'] },
  { folder: 'Adocica', title: 'Adocica', files: ['Adocica - trBone.pdf', 'Adocica - trPete.pdf'] },
  { folder: 'Anunciação', files: ['Anunciacao_V1b-trBone.pdf', 'Anunciacao_V1b-trPete.pdf'] },
  { folder: 'Bandeira Branca', files: ['BandeiraBranca.pdf'] },
  { folder: 'Celly Campelo Medley', files: ['CellyCampelo-trBone.pdf', 'CellyCampelo-trPete.pdf'] },
  { folder: 'Chorando se Foi', files: ['Chorando se Foi - trBone.pdf', 'Chorando se Foi - trPete.pdf'] },
  { folder: 'Colírio - Como Vovó já Dizia', title: 'Colírio - Como Vovó Já Dizia', files: ['Colirio V1b - trBone.pdf', 'Colirio V1b - trPete.pdf'] },
  { folder: 'De Ladinho', files: ['de Ladinho - trBone.pdf', 'de Ladinho - trPete.pdf'] },
  { folder: 'Emorio', title: 'Êmorio', mscz: 'Emorio arranjo Luiz V1.mscz' },
  { folder: 'Mamãe Oxum', files: ['MamaeOxum-trBone.pdf', 'MamaeOxum-trPete.pdf'] },
  { folder: 'Marchley', title: 'Marchley', mscz: 'Marchley.mscz' },
  { folder: 'Minha Jangada', files: ['Minha Jangada - V1b - trBone.pdf', 'Minha Jangada - V1b - trPete.pdf'] },
  { folder: 'Oração', files: ['Oração - trBone.pdf', 'Oração - trPete.pdf'] },
  { folder: 'Primavera nos Dentes', files: ['Primavera nos Dentes V2 - trBone.pdf', 'Primavera nos Dentes V2 - trPete.pdf'] },
  { folder: 'Sossego', files: ['Sossego - trBone.pdf', 'Sossego - trPete.pdf'] },
  { folder: 'Tequila', files: ['Tequila - trBone.pdf', 'Tequila - trPete.pdf'] },
  { folder: 'Trem das Onze', title: 'Trem das Onze', mscz: 'Muse - Trem das 11 05.11.mscz' },
  { folder: 'Turma do Funil', base: 'turma', files: ['Turma do Funil - trPete.pdf'] },
  { folder: 'Verdinha', files: ['Verdinha - trBone.pdf', 'Verdinha - trPete.pdf'] },
  { folder: 'Zazueira', files: ['Zazueira V1 - trBone.pdf', 'Zazueira V1 - trPete.pdf'] },
];

mkdirSync(OUT, { recursive: true });
const report: string[] = [];
const index: { id: string; title: string; file: string; voices: string[]; pending: number; issues: string[] }[] = [];
for (const spec of SONGS) {
  let arr: Arrangement | null = spec.base === 'turma' ? parseArrangement(turma) : null;
  const issues: string[] = [];
  if (spec.mscz) {
    const r = importMuseScore(new Uint8Array(readFileSync(join(ROOT, spec.folder, spec.mscz))));
    arr = r.arrangement;
    issues.push(...r.issues.map((i) => i.message));
  }
  for (const f of spec.files ?? []) {
    const doc = await getDocument({ data: new Uint8Array(readFileSync(join(ROOT, spec.folder, f))), fontExtraProperties: true }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage((await doc.getPage(i)) as never));
    const r = cadernoToImport(pages, f);
    issues.push(...r.issues.slice(1).map((i) => `${basename(f)}: ${i.message}`));
    if (!arr) arr = r.arrangement;
    else {
      const missing = r.arrangement.voices.filter((v) => !arr!.voices.some((o) => o.instrument === v.instrument));
      for (const v of missing) arr = mergeDraftVoices(arr, { ...r.arrangement, voices: [v], rhythmPending: (r.arrangement.rhythmPending ?? []).filter((p) => p.voiceId === v.id) });
    }
  }
  if (!arr) continue;
  if (spec.title) arr.title = spec.title;
  arr.id = slugify(arr.title);
  arr.ensemble = 'Bocas Malditas';
  const errors = validateBars(arr).filter((i) => i.severity === 'error');
  if (errors.length) issues.push(`${errors.length} erro(s) de validação: ${errors.slice(0, 2).map((e) => e.message).join(' | ')}`);
  const file = `${arr.id}.pbtab.json`;
  writeFileSync(join(OUT, file), stringifyArrangement(arr));
  index.push({ id: arr.id, title: arr.title, file, voices: arr.voices.map((v) => v.name), pending: arr.rhythmPending?.length ?? 0, issues });
  report.push(`${arr.title.padEnd(32)} ${arr.voices.map((v) => `${v.name}(${v.notes.length})`).join(' ')}  seções ${arr.sections.length}  provisório ${arr.rhythmPending?.length ?? 0}${issues.length ? '\n   ! ' + issues.join('\n   ! ') : ''}`);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify({ files: index.map((i) => i.file) }, null, 1));
writeFileSync(join(OUT, 'relatorio.json'), JSON.stringify(index, null, 1));
console.log(report.join('\n'));

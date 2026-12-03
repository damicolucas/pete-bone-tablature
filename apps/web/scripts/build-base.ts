// Uso: npx tsx scripts/build-base.ts <pasta dos cadernos> <saída> — converte a base de cadernos da fanfarra (um .pbtab.json por música + relatório).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { adoptWithCadernoFingerings, copyRhythm, mergeDraftVoices, parseArrangement, rhythmFromSource, slugify, splitBySections, stringifyArrangement, validateBars, type Arrangement } from '@pbtab/core';
import { cadernoToImport, extractPage } from '@pbtab/pdf-import';
import { importMuseScore } from '@pbtab/musicxml';
import turma from '@pbtab/core/fixtures/turma-do-funil-trombone.json';

const [, , ROOT, OUT, TRANSCRIPTIONS] = process.argv as [string, string, string, string, string | undefined];
// ritmos passados à mão de partituras que só existem como imagem (arquivo fora do repositório):
// { "<título>": { meter: "4/4", bpm: 100, sections: [["A", "E4/4. D4/8 ~/8 r/2 | ..."]], apply?: ["A"] } }
// apply: só essas seções do caderno recebem o ritmo (as outras não estão na partitura)
type Transcription = { meter: string; bpm: number; instrument?: 'trombone' | 'trompete'; sections: [string, string][]; apply?: string[] };
const transcriptions: Record<string, Transcription> = TRANSCRIPTIONS ? JSON.parse(readFileSync(TRANSCRIPTIONS, 'utf8')) : {};
const NOTE = /^([A-G])(#|b)?(-?\d)$/;
const DUR: Record<string, number> = { '16': 120, '16.': 180, '8': 240, '8.': 360, '4': 480, '4.': 720, '2': 960, '2.': 1440, '1': 1920, '8t': 160, '4t': 320 };
/** "E4/4. D4/8 r/2 | ..." → arranjo de uma voz (as barras só conferem a soma dos compassos). */
function fromTranscription(title: string, t: Transcription): Arrangement {
  const [beats, unit] = t.meter.split('/').map(Number) as [number, 2 | 4 | 8];
  const len = (beats * 1920) / unit;
  const vid = 'v-src';
  const arr: Arrangement = { schemaVersion: 1, id: `src-${slugify(title)}`, title, version: 1, meter: { beats, unit }, tempoBpm: t.bpm, sections: [], form: [], voices: [{ id: vid, name: 'Fonte', instrument: t.instrument ?? 'trombone', notes: [] }] };
  let n = 0;
  for (const [name, text] of t.sections) {
    const sid = `s${arr.sections.length}`;
    let abs = 0;
    const notes: { abs: number; dur: number; pitch: number }[] = [];
    text.split('|').forEach((bar, bi) => {
      const before = abs;
      for (const tok of bar.trim().split(/\s+/).filter(Boolean)) {
        const [p, d] = tok.split('/') as [string, string];
        const dur = DUR[d];
        if (!dur) throw new Error(`${title}/${name}: duração "${d}"`);
        if (p === '~') {
          // ligadura: a nota anterior continua
          if (!notes.length) throw new Error(`${title}/${name}: ligadura sem nota antes`);
          notes.at(-1)!.dur += dur;
        } else if (p !== 'r') {
          const m = NOTE.exec(p);
          if (!m) throw new Error(`${title}/${name}: nota "${p}"`);
          const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
          notes.push({ abs, dur, pitch: 12 * (Number(m[3]) + 1) + pc });
        }
        abs += dur;
      }
      if (abs - before !== len && !(bi === 0 && abs - before < len)) throw new Error(`${title}/${name}: compasso ${bi + 1} soma ${(abs - before) / 480} tempos`);
    });
    const count = Math.ceil(abs / len);
    const bars = Array.from({ length: count }, (_, i) => ({ id: `${sid}b${i}` }));
    arr.sections.push({ id: sid, name, bars });
    arr.form.push(sid);
    for (const x of notes) arr.voices[0]!.notes.push({ id: `n${n++}`, bar: bars[Math.floor(x.abs / len)]!.id, start: x.abs % len, dur: x.dur, pitch: x.pitch });
  }
  return arr;
}
// files: cadernos (as notas valem sempre como estão no papel)
// rhythm: de onde vem o ritmo dessas notas (partitura do MuseScore ou a Turma já marcada)
// mscz sem files: a partitura inteira vira a música (não há caderno em PDF)
type Spec = { folder: string; title?: string; files?: string[]; mscz?: string; rhythm?: 'turma' | { mscz: string; folder?: string; section?: string } };
const SONGS: Spec[] = [
  { folder: 'Abre Alas', files: ['AbreAlas.pdf'], rhythm: { folder: 'Marchley', mscz: 'Marchley.mscz', section: 'Abre Alas' } },
  { folder: 'Adocica', title: 'Adocica', files: ['Adocica - trBone.pdf', 'Adocica - trPete.pdf'] },
  { folder: 'Anunciação', files: ['Anunciacao_V1b-trBone.pdf', 'Anunciacao_V1b-trPete.pdf'] },
  { folder: 'Bandeira Branca', files: ['BandeiraBranca.pdf'], rhythm: { folder: 'Marchley', mscz: 'Marchley.mscz', section: 'Bandeira Branca' } },
  { folder: 'Celly Campelo Medley', files: ['CellyCampelo-trBone.pdf', 'CellyCampelo-trPete.pdf'] },
  { folder: 'Chorando se Foi', files: ['Chorando se Foi - trBone.pdf', 'Chorando se Foi - trPete.pdf'] },
  { folder: 'Colírio - Como Vovó já Dizia', title: 'Colírio - Como Vovó Já Dizia', files: ['Colirio V1b - trBone.pdf', 'Colirio V1b - trPete.pdf'] },
  { folder: 'De Ladinho', files: ['de Ladinho - trBone.pdf', 'de Ladinho - trPete.pdf'] },
  { folder: 'Emorio', title: 'Êmorio', files: ['Emorio_Luiz_V1D_trBone.pdf', 'Emorio_Luiz_V1D_trPete.pdf'], rhythm: { mscz: 'Emorio arranjo Luiz V1.mscz' } },
  { folder: 'Mamãe Oxum', files: ['MamaeOxum-trBone.pdf', 'MamaeOxum-trPete.pdf'] },
  { folder: 'Marchley', title: 'Marchley', mscz: 'Marchley.mscz' },
  { folder: 'Minha Jangada', files: ['Minha Jangada - V1b - trBone.pdf', 'Minha Jangada - V1b - trPete.pdf'] },
  { folder: 'Oração', files: ['Oração - trBone.pdf', 'Oração - trPete.pdf'] },
  { folder: 'Primavera nos Dentes', files: ['Primavera nos Dentes V2 - trBone.pdf', 'Primavera nos Dentes V2 - trPete.pdf'] },
  { folder: 'Sossego', files: ['Sossego - trBone.pdf', 'Sossego - trPete.pdf'] },
  { folder: 'Tequila', files: ['Tequila - trBone.pdf', 'Tequila - trPete.pdf'] },
  { folder: 'Trem das Onze', title: 'Trem das Onze', files: ['Trem das Onze - V2c trBone.pdf', 'Trem das Onze - V2c trPete.pdf'], rhythm: { mscz: 'Muse - Trem das 11 05.11.mscz' } },
  { folder: 'Turma do Funil', files: ['Turma do Funil - trBone.pdf', 'Turma do Funil - trPete.pdf'], rhythm: 'turma' },
  { folder: 'Verdinha', files: ['Verdinha - trBone.pdf', 'Verdinha - trPete.pdf'] },
  { folder: 'Zazueira', files: ['Zazueira V1 - trBone.pdf', 'Zazueira V1 - trPete.pdf'] },
];

mkdirSync(OUT, { recursive: true });
const report: string[] = [];
const index: { id: string; title: string; file: string; voices: string[]; pending: number; issues: string[] }[] = [];
for (const spec of SONGS) {
  let arr: Arrangement | null = null;
  const tr = transcriptions[spec.title ?? spec.folder];
  let source: Arrangement | null = tr ? fromTranscription(spec.title ?? spec.folder, tr) : spec.rhythm === 'turma' ? parseArrangement(turma) : spec.rhythm ? importMuseScore(new Uint8Array(readFileSync(join(ROOT, spec.rhythm.folder ?? spec.folder, spec.rhythm.mscz)))).arrangement : null;
  // só uma parte da partitura (ex.: o Abre Alas dentro do Marchley)
  if (source && spec.rhythm && spec.rhythm !== 'turma' && spec.rhythm.section) {
    const name = spec.rhythm.section;
    const sec = source.sections.find((x) => x.name === name);
    if (!sec) throw new Error(`Seção ${name} não existe em ${spec.rhythm.mscz}`);
    source = splitBySections(source, [sec.id])[0]!;
  }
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
    if (source) {
      // ritmo da fonte, voz do mesmo instrumento (a 1ª, se houver várias)
      for (const v of r.arrangement.voices) {
        const sv = source.voices.find((x) => x.instrument === v.instrument) ?? source.voices[0];
        if (!sv) continue;
        // mesmas notas da versão com ritmo: usa ela inteira (casas e forma) com as posições do papel
        const adopted = adoptWithCadernoFingerings(source, sv.id, r.arrangement, v.id);
        if (adopted) {
          const keep = { ...r.arrangement, voices: [] };
          r.arrangement = { ...adopted, title: keep.title, ...(keep.entry ? { entry: keep.entry } : {}), ...(keep.arranger ? { arranger: keep.arranger } : {}), voices: adopted.voices.filter((x) => x.id === sv.id) };
          issues.push(`${basename(f)}: mesmas notas da versão com ritmo — usei o ritmo, as casas e a forma dela, com as posições do caderno`);
          continue;
        }
        const t = rhythmFromSource(r.arrangement, v.id, source, sv.id, tr?.apply ? { sections: tr.apply } : {});
        r.arrangement = t.arrangement;
        if (!r.arrangement.tempoBpm || r.arrangement.tempoBpm === 100) r.arrangement.tempoBpm = source.tempoBpm;
        issues.push(`${basename(f)}: ritmo de ${tr ? 'partitura (transcrita)' : spec.rhythm === 'turma' ? 'Turma (HONK)' : 'partitura'}${t.shift ? ` (tom ${t.shift > 0 ? '+' : ''}${t.shift})` : ''} — ${t.sections.map((s) => `${s.name} ${s.matched}/${s.total}${s.applied ? '' : ' (ficou provisório)'}`).join(', ')}`);
      }
    }
    // cartão de números (vale para os dois): onde uma voz ganhou ritmo e a outra não, copia
    if (r.arrangement.voices.length > 1) {
      const [a, b] = r.arrangement.voices as [{ id: string }, { id: string }];
      const before = r.arrangement.rhythmPending?.length ?? 0;
      r.arrangement = copyRhythm(copyRhythm(r.arrangement, a.id, b.id), b.id, a.id);
      const now = r.arrangement.rhythmPending?.length ?? 0;
      if (now < before) issues.push(`${basename(f)}: ${before - now} trecho(s) com o ritmo da outra voz do mesmo cartão`);
    }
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

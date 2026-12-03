// Gera fixtures/bocas-malditas-trombone.json a partir da transcrição compacta.
// Transcrito do áudio "Turma do Funil – Trombone (metrônomo)" e conferido
// com o cartão v1 (Arr. Lila Pastore). Rodar: pnpm fixtures
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = { Do: 0, Re: 2, Mi: 4, Fa: 5, Sol: 7, La: 9, Si: 11 };
const midi = (n) => {
  const m = /^(Do|Re|Mi|Fa|Sol|La|Si)(b|#)?(\d)$/.exec(n);
  if (!m) throw new Error(n);
  return (Number(m[3]) + 1) * 12 + BASE[m[1]] + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0);
};

const notes = [];
let seq = 0;
/** "início:duração:Nota[/Alternativa]" separados por espaço; unidade em ticks. */
function put(barId, spec, unit) {
  for (const tok of spec.trim().split(/\s+/).filter(Boolean)) {
    const [s, d, name] = tok.split(':');
    const [main, ...alts] = name.split('/');
    const n = { id: `n${++seq}`, bar: barId, start: Number(s) * unit, dur: Number(d) * unit, pitch: midi(main) };
    if (alts.length) n.alternatives = alts.map(midi);
    notes.push(n);
  }
}

const Q = 480; // semínima
const E = 240; // colcheia

// Intro: lenta, 6/4 (o metrônomo acentua a cada 6 cliques), ~52,5 bpm.
// "a/b" = duas linhas paralelas: quem toca a 1ª segue na 1ª, quem toca a 2ª
// segue na 2ª. "2/2" = as duas linhas começam no mesmo Mi3. O último grupo
// está escrito "7/4" (Si2 / Re3), mas no áudio soa Si2 + Mi3 — a confirmar.
const intro = [
  { id: 'intro-0', pickup: true, length: Q, meter: { beats: 6, unit: 4 }, tempoBpm: 52.5 },
  { id: 'intro-1' },
  { id: 'intro-2' },
  { id: 'intro-3' },
];
put('intro-0', '0:1:Mi3/Mi3', Q);
put('intro-1', '0:4:La2/Do3 5:1:La2/Do3', Q);
put('intro-2', '0:4:Do3/Fa3 5:1:Do3/Fa3', Q);
put('intro-3', '0:4:Si2/Re3', Q);

// A e B: 2/4 a 120 bpm. Unidade = colcheia.
const A = {
  'A-0': '0:1:La2',
  'A-1': '0:3:Re3 3:1:Fa3',
  'A-2': '0:1:Mi3 1:1:Re3 2:1:Mi3 3:1:Sol3',
  'A-3': '0:4:Fa3',
  'A-4': '0:1:Fa3 1:1:Fa3 2:1:Mi3 3:1:Re3',
  'A-5': '0:1:Do3 1:1:Do3 2:1:Do3 3:1:Re3',
  'A-6': '0:1:Mi3 1:1:Do3 2:1:Re3 3:1:Mi3',
  'A-7': '0:2:Fa3 2:2:Do3',
  'A-8': '2:2:Fa3',
  'A-9': '0:2:Mi3 3:1:Re3',
  'A-10': '0:1:Do3 1:1:Do3 2:1:Re3 3:1:Mi3',
  'A-11': '0:2:Fa3 2:2:Re3',
  'A-12': '0:1:Re3 1:1:Fa3 2:1:Re3 3:1:Fa3',
  'A-13': '0:2:La3 2:1:Mi3 3:2:La3',
  'A-14': '1:1:Sol3 2:1:Fa3 3:1:Mi3',
  'A-15a': '0:1:Mi3',
  'A-16a': '1:1:La2 3:1:La2',
  'A-15b': '0:1:Mi3 1:5:Re3',
  'A-16b': '2:4:Fa3',
};
const B = {
  'B-1': '2:2:Reb3',
  'B-2': '0:5:Reb3',
  'B-3': '1:1:Reb3 2:1:Re3 3:2:Mi3',
  'B-4': '1:1:Fa3 3:1:Fa3',
  'B-5': '0:4:Do3',
  'B-6': '0:4:Do3',
  'B-7': '0:4:Reb3',
  'B-8': '0:4:Re3',
  'B-9': '1:1:Re3 3:1:Re3',
  'B-10': '1:1:Re3 3:1:Re3',
  'B-11': '0:1:Fa3 1:1:Mi3 2:1:Re3 3:1:Fa3',
  'B-12': '0:3:Re3 3:1:Re3',
  'B-13': '0:2:La2 2:2:Si2',
  'B-14': '0:2:Reb3 2:2:Mi3',
  'B-15': '0:4:Re3',
};
for (const [id, spec] of Object.entries({ ...A, ...B })) put(id, spec, E);

const aBody = [{ id: 'A-0', pickup: true, length: E, meter: { beats: 2, unit: 4 }, tempoBpm: 120 }];
for (let i = 1; i <= 14; i++) aBody.push({ id: `A-${i}` });

const arrangement = {
  schemaVersion: 1,
  id: 'bocas-malditas',
  title: 'Bocas Malditas',
  artist: 'Turma do Funil',
  arranger: 'Lila Pastore',
  version: 2,
  meter: { beats: 2, unit: 4 },
  tempoBpm: 120,
  sections: [
    { id: 'intro', name: 'Intro', bars: intro },
    {
      id: 'A',
      name: 'A',
      bars: aBody,
      endings: [
        { number: 1, bars: [{ id: 'A-15a' }, { id: 'A-16a' }] },
        { number: 2, bars: [{ id: 'A-15b' }, { id: 'A-16b' }] },
      ],
    },
    { id: 'B', name: 'B', bars: Array.from({ length: 15 }, (_, i) => ({ id: `B-${i + 1}` })) },
  ],
  form: ['intro', 'A', 'A', 'B', 'A', 'A', 'B'],
  voices: [{ id: 'trombone-1', name: 'Trombone', instrument: 'trombone', notes }],
};

const out = fileURLToPath(new URL('../bocas-malditas-trombone.json', import.meta.url));
writeFileSync(out, JSON.stringify(arrangement, null, 2) + '\n');
console.log(`ok: ${notes.length} notas → ${out}`);

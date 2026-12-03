// Gera fixtures/turma-do-funil-trombone.json a partir da transcrição compacta.
// Notas: cartão HONK SP (Arr. Lila Pastore), a versão que o grupo toca hoje.
// Ritmo: áudio "Turma do Funil – Trombone (metrônomo)", que acompanha o cartão v1.
// Diferenças da v1: intro com uma linha só (Mi-Mi, Mi-Fá, Fá-Mi) e B7 em Si♭ grave.
// Rodar: pnpm fixtures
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
// HONK: "2-2 … 2-1 … 1-2" = (anacruse → nota longa) três vezes: Mi→Mi, Mi→Fá, Fá→Mi.
// É a melodia de cima dos acordes que soam no áudio (Lá-Dó-Mi, Dó-Fá, Si-Mi).
const intro = [
  { id: 'intro-0', pickup: true, length: Q, meter: { beats: 6, unit: 4 }, tempoBpm: 52.5 },
  { id: 'intro-1' },
  { id: 'intro-2' },
  { id: 'intro-3' },
];
put('intro-0', '0:1:Mi3', Q);
put('intro-1', '0:4:Mi3 5:1:Mi3', Q);
put('intro-2', '0:4:Fa3 5:1:Fa3', Q);
put('intro-3', '0:4:Mi3', Q);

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
  // HONK "…4̳1224" (x2): o fim é igual nas duas voltas; só muda a anacruse seguinte.
  'A-15': '0:1:Mi3 1:5:Re3',
  'A-16a': '3:1:La2', // 1ª casa: volta para o A
  'A-16b': '2:4:Fa3', // 2ª casa: Fá que abre o B ("1 5 5…")
};
const B = {
  'B-1': '2:2:Reb3',
  'B-2': '0:5:Reb3',
  'B-3': '1:1:Reb3 2:1:Re3 3:2:Mi3',
  'B-4': '1:1:Fa3 3:1:Fa3',
  'B-5': '0:4:Do3',
  'B-6': '0:4:Do3',
  'B-7': '0:4:Sib2', // HONK "6-1̲-4" (a v1 e o áudio têm Reb3)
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
for (let i = 1; i <= 15; i++) aBody.push({ id: `A-${i}` });

const arrangement = {
  schemaVersion: 1,
  id: 'turma-do-funil',
  title: 'Turma do Funil',
  ensemble: 'Bocas Malditas',
  arranger: 'Lila Pastore',
  version: 3,
  entry: '3/4 - 5', // como no cabeçalho da HONK (significado a confirmar)
  meter: { beats: 2, unit: 4 },
  tempoBpm: 120,
  sections: [
    { id: 'intro', name: 'Intro', bars: intro },
    {
      id: 'A',
      name: 'A',
      cue: 'Chegou a turma do funil...',
      bars: aBody,
      endings: [
        { number: 1, bars: [{ id: 'A-16a' }] },
        { number: 2, bars: [{ id: 'A-16b' }] },
      ],
    },
    { id: 'B', name: 'B', cue: 'Eu bebo sem compromisso...', bars: Array.from({ length: 15 }, (_, i) => ({ id: `B-${i + 1}` })) },
  ],
  form: ['intro', 'A', 'A', 'B', 'A', 'A', 'B'],
  voices: [{ id: 'trombone-1', name: 'Trombone', instrument: 'trombone', notes }],
};

const out = fileURLToPath(new URL('../turma-do-funil-trombone.json', import.meta.url));
writeFileSync(out, JSON.stringify(arrangement, null, 2) + '\n');
console.log(`ok: ${notes.length} notas → ${out}`);

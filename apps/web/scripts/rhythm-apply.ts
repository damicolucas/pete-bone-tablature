// Uso: npx tsx scripts/rhythm-apply.ts <biblioteca> <id da música> <alinhamento.json> <saída> [--min 0.7] [--todos]
// Converte o alinhamento (início/fim de cada nota na gravação + batidas) em ritmo na grade de
// semicolcheia e aplica nos trechos provisórios da voz. Notas não mudam.
import { readFileSync, writeFileSync } from 'node:fs';
import { applyRhythm, parseArrangement, pulses, resolveBars, rhythmFromGridTaps, ticksPerBar, type Tap } from '@pbtab/core';

const [, , LIB, ID, ALIN, OUT] = process.argv as string[];
const MIN = process.argv.includes('--min') ? Number(process.argv[process.argv.indexOf('--min') + 1]) : 0.7;
const ALL = process.argv.includes('--todos');
const lib = JSON.parse(readFileSync(LIB!, 'utf8'));
const idx = lib.songs.findIndex((s: { id: string }) => s.id === ID);
let a = parseArrangement(lib.songs[idx]);
const al = JSON.parse(readFileSync(ALIN!, 'utf8')) as {
  voice: string;
  beats: number[];
  sections: { id: string; name: string; pending?: boolean; fit?: number; skipped?: string | number; notes?: { id: string; on?: number; off?: number; skipped?: boolean }[] }[];
};
const beats = al.beats;
// tempo → posição em batidas (interpolando entre as batidas detectadas)
const beatPos = (t: number) => {
  if (t <= beats[0]!) return (t - beats[0]!) / (beats[1]! - beats[0]!);
  for (let i = 1; i < beats.length; i++) if (t <= beats[i]!) return i - 1 + (t - beats[i - 1]!) / (beats[i]! - beats[i - 1]!);
  const n = beats.length;
  return n - 1 + (t - beats[n - 1]!) / (beats[n - 1]! - beats[n - 2]!);
};
const resolved = resolveBars(a);
// nota que não apareceu na gravação: fica no meio entre as vizinhas (e conta contra a confiança)
for (const s of al.sections) {
  const ns = s.notes ?? [];
  ns.forEach((n, i) => {
    if (n.on !== undefined) return;
    const prev = ns.slice(0, i).reverse().find((x) => x.on !== undefined);
    const next = ns.slice(i + 1).find((x) => x.on !== undefined);
    if (prev && next) n.on = (prev.on! + next.on!) / 2;
    else n.on = prev ? prev.off! : next ? next.on! - 0.25 : 0;
    n.off = n.on;
  });
}
const usable = al.sections.filter((s) => s.notes?.length && (s.fit ?? 0) >= MIN);
// As batidas detectadas e os ataques das notas podem ter uma diferença fixa (o clique é seco, o
// metal demora a "falar"; a gravação pode ter atraso). Mede essa diferença na grade de colcheia
// (média circular) e desconta de todas as notas.
const lag = (() => {
  let sx = 0;
  let sy = 0;
  for (const s of usable)
    for (const n of s.notes!)
      if (!n.skipped) {
        const ph = beatPos(n.on!) * 2 * 2 * Math.PI;
        sx += Math.cos(ph);
        sy += Math.sin(ph);
      }
  return Math.atan2(sy, sx) / (2 * Math.PI) / 2; // em tempos, entre -0,25 e 0,25
})();
const beatPosRaw = beatPos;
const beatAt = (t: number) => beatPosRaw(t) - lag;
// fase do compasso (que batida é o "1"): a que deixa o começo das seções mais perto de um "1"
const firstBar = resolved.get(a.sections[0]!.bars[0]!.id)!;
const perBar = pulses(firstBar.meter).count;
let phase = 0;
let bestScore = Infinity;
for (let p = 0; p < perBar; p++) {
  let sc = 0;
  for (const s of usable) {
    const b0 = beatAt(s.notes![0]!.on!);
    const toNext = (((p - b0) % perBar) + perBar) % perBar; // batidas até o próximo "1"
    // começar no "1" é o normal; anacruse curta (até 1 tempo) é comum; mais que isso, raro
    sc += toNext < 0.25 || toNext > perBar - 0.25 ? 0 : toNext <= 1.01 ? 0.5 : toNext;
  }
  if (sc < bestScore) [bestScore, phase] = [sc, p];
}
const report: string[] = [];
for (const s of al.sections) {
  const pend = (a.rhythmPending ?? []).some((p) => p.voiceId === al.voice && p.sectionId === s.id);
  if (!s.notes?.length) continue;
  if (!pend && !ALL) {
    report.push(`${s.name}: já tinha ritmo (não mexi)`);
    continue;
  }
  const missing = s.notes.filter((n) => n.skipped).length;
  // trecho curto casa fácil por acaso: pede encaixe quase perfeito
  const need = s.notes.length < 8 ? Math.max(MIN, 0.95) : MIN;
  if ((s.fit ?? 0) < need || missing > s.notes.length * 0.1) {
    report.push(`${s.name}: encaixe ${s.fit}${missing ? `, ${missing} notas não achadas` : ''} — fraco, continua provisório`);
    continue;
  }
  const sec = a.sections.find((x) => x.id === s.id)!;
  const r = resolved.get(sec.bars[0]!.id)!;
  const pulse = pulses(r.meter);
  // andamento medido na região do trecho
  const b0 = Math.floor(beatPos(s.notes[0]!.on));
  const b1 = Math.ceil(beatPos(s.notes.at(-1)!.off));
  const span = beats.slice(Math.max(0, b0), Math.min(beats.length, b1 + 1));
  const ibi = span.length > 2 ? (span.at(-1)! - span[0]!) / (span.length - 1) : 60 / r.tempoBpm;
  const bpm = Math.round((60 / ibi) * (pulse.ticks / 480));
  // tempo "virtual": 1 batida = 1 s, sem as variações de andamento da gravação
  // encaixe: colcheia primeiro (tocar de ouvido balança uns 0,1 tempo); semicolcheia só onde
  // as notas estão perto demais para colcheia
  const raw = s.notes.map((n) => ({ down: beatAt(n.on!), up: beatAt(n.off!) }));
  const q: number[] = [];
  raw.forEach((t, i) => {
    let x = Math.round(t.down * 2) / 2;
    const prev = q.at(-1);
    const close = i > 0 && t.down - raw[i - 1]!.down < 0.375;
    if (prev !== undefined && (x <= prev || close)) x = Math.max(prev + 0.25, Math.round(t.down * 4) / 4);
    q.push(x);
  });
  const taps: Tap[] = raw.map((t, i) => ({ down: q[i]!, up: Math.max(q[i]! + 0.25, t.up + (q[i]! - t.down)) }));
  const first = taps[0]!.down;
  let down = Math.ceil(first - 0.25);
  while ((((down - phase) % perBar) + perBar) % perBar !== 0) down++;
  if (down - first > perBar - 0.25) down -= perBar;
  // metal sustenta até a próxima nota; só vira pausa um silêncio de 1 tempo ou mais
  const { timings, pickup } = rhythmFromGridTaps(taps, { bpm: 60 * (480 / pulse.ticks), grid: 120, downbeat: down, barLen: ticksPerBar(r.meter), minRest: 480 });
  // erro médio do encaixe na grade (em fração de semicolcheia): mostra se o pulso bateu
  const err = raw.reduce((m, t, i) => m + Math.abs(t.down - q[i]!), 0) / raw.length;
  // a última nota termina no fim do compasso dela (não invade a seção seguinte)
  const bl = ticksPerBar(r.meter);
  const last = timings.at(-1)!;
  const barEnd = pickup && last.start < pickup ? pickup : pickup + Math.floor((last.start - pickup) / bl + 1) * bl;
  last.dur = Math.max(120, Math.min(last.dur, barEnd - last.start));
  a = applyRhythm(a, al.voice, s.id, timings, { meter: r.meter, bpm, pickup });
  const bars = Math.ceil((timings.at(-1)!.start + timings.at(-1)!.dur - pickup) / ticksPerBar(r.meter));
  report.push(`${s.name}: aplicado — ${bars} compassos, ${bpm} bpm${pickup ? `, anacruse ${pickup / 480} tempo` : ''}; encaixe ${s.fit}, desvio médio ${err.toFixed(2)} tempo${missing ? `, ${missing} notas estimadas` : ''}`);
}
lib.songs[idx] = a;
writeFileSync(OUT!, JSON.stringify(lib));
console.log(`fase: o "1" é a batida ${phase + 1} de ${perBar} · diferença fixa ${lag.toFixed(2)} tempo\n` + report.join('\n'));

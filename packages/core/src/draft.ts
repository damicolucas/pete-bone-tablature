import { cellAt } from './instruments';
import { slugify, type ImportIssue } from './import';
import { notesInOrder } from './fingering';
import { resolveBars, ticksPerBar } from './meter';
import type { Arrangement, Bar, Fingering, Instrument, Meter, NoteEvent, Pitch, Section, Ticks, Voice } from './types';

/**
 * Cadernos antigos da fanfarra: só os números (posição + prateleira), sem ritmo.
 * Aqui eles viram arranjo com ritmo provisório (uma colcheia por número, cada
 * linha do papel começando num compasso novo) e depois ganham o ritmo de verdade
 * pelo toque (`quantizeTaps` + `applyRhythm`).
 */

export interface DraftNote {
  fingering: Fingering;
  /** Linhas a/b: as outras opções da mesma nota ("3/6"). */
  alternatives?: Fingering[];
  /** Tempos a mais segurando (“...” no papel). */
  holdBeats?: number;
}

export interface DraftSection {
  name: string;
  /** Uma lista por linha do papel. */
  lines: DraftNote[][];
  cue?: string;
}

export interface DraftSheet {
  title: string;
  instrument: Instrument;
  voiceName: string;
  ensemble?: string;
  arranger?: string;
  entry?: string;
  /** Como está no papel: "|| Int | A | A | B ||". */
  formText?: string;
  sections: DraftSection[];
  remarks?: string[];
}

const DRAFT_METER: Meter = { beats: 2, unit: 4 };
const EIGHTH = 240;

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/[^a-z0-9']/g, '');

/** "Int", "Intr.", "Intro" e "Introdução" são a mesma seção. */
export function sameSectionName(a: string, b: string): boolean {
  // "Intr. / Harm.A": a mesma música com dois nomes; vale qualquer um
  const as = a.split(/\s+\/\s+/);
  const bs = b.split(/\s+\/\s+/);
  if (as.length > 1 || bs.length > 1) return as.some((x) => bs.some((y) => sameSectionName(x, y)));
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  // A’ (A com variação) só bate com A’
  if (x.includes("'") || y.includes("'")) return false;
  // "int" ⊂ "intr" ⊂ "introducao": um é começo do outro (com pelo menos 3 letras)
  return Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x));
}

/**
 * Lê a forma escrita no cartão. "Int.x4" repete; "AA" vira A, A; gritos entre
 * aspas ("Tequila!") ficam de fora. Devolve os nomes na ordem e o que não entendeu.
 */
export function parseFormText(text: string, names: string[]): { form: string[]; unknown: string[] } {
  const form: string[] = [];
  const unknown: string[] = [];
  const find = (t: string) => {
    const hit = names.find((n) => sameSectionName(n, t));
    if (hit || norm(t).length !== 1) return hit;
    // "S" e "V" no lugar de "Solo" e "Verso", quando não há seção com essa letra só
    const starts = names.filter((n) => norm(n).length > 1 && norm(n).startsWith(norm(t)));
    return starts.length === 1 ? starts[0] : undefined;
  };
  // medley: "BB: || A | B || P»BL || A ||" — o grupo vale para as seções seguintes ("BL-A")
  let group = '';
  const inGroup = (t: string) => (group ? find(`${group}-${t}`) : undefined);
  // "2x +Fim": tudo (menos o final) duas vezes e depois o final
  const whole = /^\s*(\d+)\s*x\s*\+\s*(.+?)\s*$/i.exec(text.replace(/\|/g, ''));
  if (whole) {
    const last = find(whole[2]!);
    if (last) {
      const body = names.filter((n) => n !== last);
      for (let i = 0; i < Number(whole[1]); i++) form.push(...body);
      form.push(last);
      return { form, unknown };
    }
  }
  for (let raw of text.split('|')) {
    raw = raw.trim();
    if (!raw || /^[“"«]/.test(raw)) continue;
    const g = /^([A-Za-zÀ-ú]{1,4})\s*:$/.exec(raw);
    if (g) {
      group = g[1]!;
      continue;
    }
    const bridge = /»\s*([A-Za-zÀ-ú]{1,4})$/.exec(raw);
    if (bridge) {
      const hit = names.find((n) => n.replace(/\s/g, '').endsWith(`»${bridge[1]}`));
      group = bridge[1]!;
      if (hit) {
        form.push(hit);
        continue;
      }
    }
    const m = /^(.*?)\s*[.\s]?x\s*(\d+)$/i.exec(raw);
    const times = m ? Number(m[2]) : 1;
    const t = (m ? m[1]! : raw).replace(/\.$/, '').trim();
    const hit = inGroup(t) ?? find(t);
    if (hit) {
      for (let i = 0; i < times; i++) form.push(hit);
      continue;
    }
    // "A A" ou "S V": várias seções separadas por espaço
    const words = t.split(/\s+/);
    if (words.length > 1 && words.every((w) => find(w))) {
      for (let i = 0; i < times; i++) for (const w of words) form.push(find(w)!);
      continue;
    }
    // "AA", "BB", "CC": cada letra é uma seção
    const letters = [...t];
    if (letters.length > 1 && letters.every((l) => find(l))) {
      for (let i = 0; i < times; i++) for (const l of letters) form.push(find(l)!);
      continue;
    }
    unknown.push(raw);
  }
  return { form, unknown };
}

let seq = 0;
const id = (p: string) => `${p}${(seq++).toString(36)}`;

/** Monta o arranjo com ritmo provisório a partir do caderno. */
export function draftArrangement(sheet: DraftSheet): { arrangement: Arrangement; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const voice: Voice = { id: slugify(sheet.voiceName), name: sheet.voiceName, instrument: sheet.instrument, notes: [] };
  const barLen = ticksPerBar(DRAFT_METER);
  const sections: Section[] = [];
  for (const ds of sheet.sections) {
    const sid = uniqueSectionId(ds.name, sections);
    const bars: Bar[] = [];
    for (const line of octaveLines(ds.lines, sheet.instrument, issues, ds.name)) {
      let t = 0;
      const first = bars.length;
      for (const dn of line) {
        const cell = cellAt(dn.fingering, sheet.instrument);
        const dur = EIGHTH + (dn.holdBeats ?? 0) * 480;
        if (!cell) {
          issues.push({ message: `${ds.name}: ${dn.fingering.position} na prateleira ${dn.fingering.embouchure} não existe na tabela do ${sheet.instrument}; nota pulada.` });
          continue;
        }
        const alts = (dn.alternatives ?? []).map((f) => cellAt(f, sheet.instrument)?.concert);
        if (alts.some((a) => a === undefined)) issues.push({ message: `${ds.name}: opção a/b fora da tabela perto de ${dn.fingering.position}.` });
        const barIndex = first + Math.floor(t / barLen);
        while (bars.length <= barIndex) bars.push({ id: id('b') });
        voice.notes.push({
          id: id('n'),
          bar: bars[barIndex]!.id,
          start: t % barLen,
          dur,
          pitch: cell.concert,
          fingering: dn.fingering,
          ...(alts.length && alts.every((a) => a !== undefined) ? { alternatives: alts as number[], altFingerings: dn.alternatives! } : {}),
        });
        t += dur;
      }
      // a nota segurada no fim da linha ocupa os compassos seguintes: a próxima linha começa depois dela
      while (bars.length < first + Math.ceil(t / barLen)) bars.push({ id: id('b') });
      if (!line.length || bars.length === first) bars.push({ id: id('b') });
    }
    if (!bars.length) bars.push({ id: id('b') });
    // regra das linhas a/b: num trecho com a/b, toda nota traz todas as linhas ("2/2" quando iguais)
    const mine = voice.notes.filter((n) => bars.some((b) => b.id === n.bar));
    const lines = Math.max(0, ...mine.map((n) => n.alternatives?.length ?? 0));
    if (lines)
      for (const n of mine) {
        const alts = n.alternatives ?? [];
        const fs = n.altFingerings ?? [];
        n.alternatives = Array.from({ length: lines }, (_, k) => alts[k] ?? alts.at(-1) ?? n.pitch);
        n.altFingerings = Array.from({ length: lines }, (_, k) => fs[k] ?? fs.at(-1) ?? n.fingering ?? null);
      }
    sections.push({ id: sid, name: ds.name, bars, ...(ds.cue ? { cue: ds.cue } : {}) });
  }
  const names = sections.map((s) => s.name);
  let form = sections.map((s) => s.id);
  if (sheet.formText) {
    const f = parseFormText(sheet.formText, names);
    if (f.unknown.length) issues.push({ message: `Forma: não reconheci ${f.unknown.map((u) => `“${u}”`).join(', ')}.` });
    if (f.form.length) form = f.form.map((n) => sections.find((s) => s.name === n)!.id);
  }
  const arrangement: Arrangement = {
    schemaVersion: 1,
    id: slugify(sheet.title),
    title: sheet.title,
    ...(sheet.ensemble ? { ensemble: sheet.ensemble } : {}),
    ...(sheet.arranger ? { arranger: sheet.arranger } : {}),
    ...(sheet.entry ? { entry: sheet.entry } : {}),
    version: 1,
    meter: DRAFT_METER,
    tempoBpm: 100,
    sections,
    rhythmPending: sections.map((s) => ({ voiceId: voice.id, sectionId: s.id })),
    ...(sheet.remarks?.length ? { remarks: sheet.remarks } : {}),
    form,
    voices: [voice],
  };
  return { arrangement, issues };
}

function uniqueSectionId(name: string, existing: Section[]): string {
  const base = slugify(name) || 's';
  let k = base;
  for (let i = 2; existing.some((s) => s.id === k); i++) k = `${base}-${i}`;
  return k;
}

/**
 * Junta a voz de outro caderno da mesma música (trombone + trompete).
 * As seções casam pelo nome; cada uma fica com o maior número de compassos.
 */
export function mergeDraftVoices(base: Arrangement, other: Arrangement): Arrangement {
  const out: Arrangement = structuredClone(base);
  const v = structuredClone(other.voices[0]!);
  let vid = v.id;
  for (let i = 2; out.voices.some((x) => x.id === vid); i++) vid = `${v.id}-${i}`;
  v.id = vid;
  const barMap = new Map<string, string>();
  const used = new Set<string>();
  for (const os of other.sections) {
    // cada seção do arranjo recebe uma só do outro caderno (duas "A" num medley são seções diferentes)
    let target = out.sections.find((s) => !used.has(s.id) && sameSectionName(s.name, os.name));
    if (target) used.add(target.id);
    if (!target) {
      target = { id: uniqueSectionId(os.name, out.sections), name: os.name, bars: [], ...(os.cue ? { cue: os.cue } : {}) };
      out.sections.push(target);
    }
    // ritmo provisório não entra na anacruse de um arranjo que já tem ritmo
    const skip = target.bars[0]?.pickup && !os.bars[0]?.pickup ? 1 : 0;
    os.bars.forEach((b, i) => {
      while (target!.bars.length <= i + skip) target!.bars.push({ id: id('b') });
      barMap.set(b.id, target!.bars[i + skip]!.id);
    });
    if (!used.has(target.id)) used.add(target.id);
    if (!target.cue && os.cue) target.cue = os.cue;
    out.rhythmPending = [...(out.rhythmPending ?? []), ...(other.rhythmPending ?? []).filter((p) => p.sectionId === os.id).map(() => ({ voiceId: vid, sectionId: target!.id }))];
  }
  v.notes = v.notes.map((n) => ({ ...n, bar: barMap.get(n.bar) ?? n.bar }));
  out.voices.push(v);
  for (const k of ['arranger', 'entry'] as const) if (!out[k] && other[k]) out[k] = other[k];
  if (out.rhythmPending && !out.rhythmPending.length) delete out.rhythmPending;
  return out;
}

/* ---------------- ritmo por toque ---------------- */

export interface Tap {
  /** Quando a tecla desceu e subiu, em segundos (relógio do áudio). */
  down: number;
  up: number;
}

export interface TapOptions {
  bpm: number;
  /** Menor figura: 240 = colcheia, 120 = semicolcheia. */
  grid: Ticks;
  /** Onde cai a 1ª nota dentro do compasso (0 = no "1"). */
  firstAt?: Ticks;
}

/**
 * Converte toques em início e duração na grade. Segurar a tecla = segurar a nota;
 * soltar antes da próxima vira pausa (se der pelo menos uma figura da grade).
 */
export function quantizeTaps(taps: Tap[], o: TapOptions): { start: Ticks; dur: Ticks }[] {
  if (!taps.length) return [];
  const perSec = (o.bpm / 60) * 480;
  const q = (sec: number) => Math.round((sec * perSec) / o.grid) * o.grid;
  const t0 = taps[0]!.down;
  const starts: Ticks[] = [];
  for (const t of taps) {
    let s = (o.firstAt ?? 0) + q(t.down - t0);
    if (starts.length && s <= starts.at(-1)!) s = starts.at(-1)! + o.grid;
    starts.push(s);
  }
  return taps.map((t, i) => {
    const held = Math.max(o.grid, q(t.up - t.down));
    const next = starts[i + 1];
    const dur = next === undefined ? held : next - starts[i]! - held >= o.grid ? held : next - starts[i]!;
    return { start: starts[i]!, dur };
  });
}

/**
 * Põe o ritmo marcado nas notas de uma seção de uma voz, na ordem em que estão.
 * A seção ganha compassos se precisar (nunca perde, para não apagar outras vozes);
 * com `pickup`, o 1º compasso vira anacruse desse tamanho.
 */
export function applyRhythm(
  arr: Arrangement,
  voiceId: string,
  sectionId: string,
  timings: { start: Ticks; dur: Ticks }[],
  o: { meter?: Meter; bpm?: number; pickup?: Ticks } = {},
): Arrangement {
  const out: Arrangement = structuredClone(arr);
  const section = out.sections.find((s) => s.id === sectionId);
  const voice = out.voices.find((v) => v.id === voiceId);
  if (!section || !voice) return arr;
  const order = new Map(section.bars.map((b, i) => [b.id, i]));
  const mine = voice.notes.filter((n) => order.has(n.bar)).sort((a, b) => order.get(a.bar)! - order.get(b.bar)! || a.start - b.start);
  const meter = o.meter ?? arr.meter;
  const barLen = ticksPerBar(meter);
  const pickup = o.pickup && o.pickup < barLen ? o.pickup : 0;
  if (o.meter || o.bpm) {
    section.bars[0] = { ...section.bars[0]!, ...(o.meter ? { meter: o.meter } : {}), ...(o.bpm ? { tempoBpm: o.bpm } : {}) };
  }
  if (pickup) section.bars[0] = { ...section.bars[0]!, pickup: true, length: pickup };
  else if (section.bars[0]?.pickup) {
    const { pickup: _p, length: _l, ...rest } = section.bars[0];
    section.bars[0] = rest as Bar;
  }
  // tempo absoluto → compasso: a anacruse ocupa o começo
  const place = (t: Ticks) => {
    if (pickup && t < pickup) return { index: 0, start: t };
    const rel = t - pickup;
    return { index: (pickup ? 1 : 0) + Math.floor(rel / barLen), start: rel % barLen };
  };
  const placed: NoteEvent[] = [];
  let end = 0;
  mine.forEach((n, i) => {
    // notas que ainda não foram marcadas seguem em fila depois da última marcada
    const tm = timings[i] ?? { start: end, dur: n.dur };
    end = tm.start + tm.dur;
    const p = place(tm.start);
    while (section.bars.length <= p.index) section.bars.push({ id: id('b') });
    placed.push({ ...n, bar: section.bars[p.index]!.id, start: p.start, dur: tm.dur });
  });
  const ids = new Set(mine.map((n) => n.id));
  voice.notes = [...voice.notes.filter((n) => !ids.has(n.id)), ...placed];
  if (timings.length >= mine.length) out.rhythmPending = (out.rhythmPending ?? []).filter((p) => !(p.voiceId === voiceId && p.sectionId === sectionId));
  if (out.rhythmPending && !out.rhythmPending.length) delete out.rhythmPending;
  return out;
}

/**
 * Alinha duas sequências de notas (Needleman–Wunsch): igual vale mais, mesma nota em
 * outra oitava vale um pouco. Devolve, para cada nota de `a`, o índice em `b` (ou null).
 */
export function alignPitches(a: Pitch[], b: Pitch[]): (number | null)[] {
  const n = a.length;
  const m = b.length;
  const score = (x: Pitch, y: Pitch) => (x === y ? 2 : (x - y) % 12 === 0 ? 0.5 : -1);
  const S: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i++) S[i]![0] = -i;
  for (let j = 1; j <= m; j++) S[0]![j] = -j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) S[i]![j] = Math.max(S[i - 1]![j - 1]! + score(a[i - 1]!, b[j - 1]!), S[i - 1]![j]! - 1, S[i]![j - 1]! - 1);
  const out: (number | null)[] = new Array(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const sc = score(a[i - 1]!, b[j - 1]!);
    if (S[i]![j] === S[i - 1]![j - 1]! + sc) {
      if (sc > 0) out[i - 1] = j - 1;
      i--;
      j--;
    } else if (S[i]![j] === S[i - 1]![j]! - 1) i--;
    else j--;
  }
  return out;
}

/**
 * Ritmo de outra fonte (partitura, outra versão já marcada) para as notas do caderno.
 * As notas, posições e prateleiras continuam as do caderno; só início e duração vêm da
 * fonte, nota a nota, pelo alinhamento das alturas. Notas sem par ficam entre as vizinhas.
 * Seções com menos de `minMatch` das notas encontradas ficam como estão (provisórias).
 */
export function rhythmFromSource(
  draft: Arrangement,
  voiceId: string,
  source: Arrangement,
  sourceVoiceId: string,
  minMatch = 0.7,
): { arrangement: Arrangement; sections: { name: string; matched: number; total: number; applied: boolean }[] } {
  const voice = draft.voices.find((v) => v.id === voiceId);
  const sv = source.voices.find((v) => v.id === sourceVoiceId);
  if (!voice || !sv) return { arrangement: draft, sections: [] };
  // linha do tempo da fonte em ordem de documento
  const bars = [...resolveBars(source).values()];
  const barStart = new Map<string, Ticks>();
  let acc = 0;
  for (const b of bars) {
    barStart.set(b.bar.id, acc);
    acc += b.length;
  }
  const src = notesInOrder(source, sv).map((n) => ({ abs: barStart.get(n.bar)! + n.start, dur: n.dur, pitch: n.pitch }));
  const mine = notesInOrder(draft, voice);
  const map = alignPitches(
    mine.map((n) => n.pitch),
    src.map((n) => n.pitch),
  );
  const barAt = (t: Ticks) => bars.find((b) => t >= barStart.get(b.bar.id)! && t < barStart.get(b.bar.id)! + b.length) ?? bars.at(-1)!;

  let out = draft;
  const report: { name: string; matched: number; total: number; applied: boolean }[] = [];
  for (const section of draft.sections) {
    const ids = new Set(section.bars.map((b) => b.id));
    const idx = mine.map((n, i) => (ids.has(n.bar) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const matched = idx.filter((i) => map[i] !== null);
    const ok = matched.length / idx.length >= minMatch && matched.length > 0;
    report.push({ name: section.name, matched: matched.length, total: idx.length, applied: ok });
    if (!ok) continue;
    // tempos absolutos: os com par vêm da fonte; os sem par, distribuídos entre os vizinhos
    const abs: (number | null)[] = idx.map((i) => (map[i] !== null ? src[map[i]!]!.abs : null));
    for (let k = 0; k < abs.length; k++) {
      if (abs[k] !== null) continue;
      let p = k - 1;
      while (p >= 0 && abs[p] === null) p--;
      let q = k + 1;
      while (q < abs.length && abs[q] === null) q++;
      const a0 = p >= 0 ? abs[p]! : abs[q]! - 240 * (q - k + 1);
      const a1 = q < abs.length ? abs[q]! : a0 + 240 * (k - p + 1);
      const steps = q - p;
      for (let r = p + 1; r < q; r++) abs[r] = Math.round((a0 + ((a1 - a0) * (r - p)) / steps) / 60) * 60;
      k = q - 1;
    }
    const first = abs[0]!;
    const b = barAt(first);
    const bs = barStart.get(b.bar.id)!;
    const isPickup = !!b.bar.pickup;
    const meterBar = isPickup ? (bars[bars.indexOf(b) + 1] ?? b) : b;
    const downbeat = isPickup ? bs + b.length : bs;
    const pickup = isPickup ? downbeat - first : 0;
    const origin = downbeat - pickup;
    const timings = idx.map((i, k) => {
      const start = abs[k]! - origin;
      const next = abs[k + 1];
      const own = map[i] !== null ? src[map[i]!]!.dur : 240;
      const dur = next !== undefined && next !== null ? Math.max(60, Math.min(own, next - abs[k]!)) : own;
      return { start, dur };
    });
    out = applyRhythm(out, voiceId, section.id, timings, { meter: meterBar.meter, bpm: meterBar.tempoBpm, ...(pickup ? { pickup } : {}) });
  }
  return { arrangement: out, sections: report };
}

/**
 * Quando o caderno tem as mesmas notas que uma versão já com ritmo (ex.: a
 * Turma do Funil marcada), usa a versão com ritmo inteira — com casas e forma — e só
 * copia do caderno a posição e a prateleira de cada nota. Devolve null se alguma nota do caderno não bater.
 */
export function adoptWithCadernoFingerings(source: Arrangement, sourceVoiceId: string, caderno: Arrangement, cadernoVoiceId: string): Arrangement | null {
  const sv = source.voices.find((v) => v.id === sourceVoiceId);
  const cv = caderno.voices.find((v) => v.id === cadernoVoiceId);
  if (!sv || !cv) return null;
  const src = notesInOrder(source, sv);
  const cad = notesInOrder(caderno, cv);
  // toda nota do caderno precisa achar a mesma nota na versão com ritmo (sobras lá: no máximo 3%)
  const map = alignPitches(
    cad.map((n) => n.pitch),
    src.map((n) => n.pitch),
  );
  if (map.some((j, i) => j === null || src[j]!.pitch !== cad[i]!.pitch) || src.length - cad.length > Math.max(1, src.length * 0.03)) return null;
  const out: Arrangement = structuredClone(source);
  const voice = out.voices.find((v) => v.id === sourceVoiceId)!;
  const byId = new Map(map.map((j, i) => [src[j!]!.id, cad[i]!]));
  voice.notes = voice.notes.map((n) => {
    const c = byId.get(n.id);
    if (!c) return n;
    const { fingering: _f, altFingerings: _a, ...rest } = n;
    return { ...rest, ...(c.fingering ? { fingering: c.fingering } : {}), ...(c.alternatives ? { alternatives: c.alternatives } : {}), ...(c.altFingerings ? { altFingerings: c.altFingerings } : {}) };
  });
  return out;
}

/**
 * Seção escrita em duas linhas com as mesmas notas uma oitava acima/abaixo (ex.: as duas
 * intros da Verdinha): são opções, cada um toca a que alcança. Viram linhas a/b de uma linha só.
 */
function octaveLines(lines: DraftNote[][], instrument: Instrument, issues: ImportIssue[], name: string): DraftNote[][] {
  const pitch = (n: DraftNote) => cellAt(n.fingering, instrument)?.concert;
  const out: DraftNote[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i]!;
    const b = lines[i + 1];
    // só quando a seção é exatamente essas duas linhas (uma frase escrita em duas alturas);
    // quase todas as notas (90%) uma oitava acima/abaixo — o papel às vezes tem um deslize
    const octave =
      lines.length === 2 &&
      b &&
      a.length >= 4 &&
      a.length === b.length &&
      !a.some((n) => n.alternatives) &&
      !b.some((n) => n.alternatives) &&
      a.filter((n, k) => {
        const p = pitch(n);
        const q = pitch(b[k]!);
        return p !== undefined && q !== undefined && Math.abs(p - q) === 12;
      }).length >=
        a.length * 0.9;
    if (octave) {
      out.push(a.map((n, k) => ({ ...n, alternatives: [b[k]!.fingering], holdBeats: Math.max(n.holdBeats ?? 0, b[k]!.holdBeats ?? 0) || undefined })));
      issues.push({ message: `${name}: duas linhas iguais com uma oitava de diferença viraram linhas a/b (cada um toca a sua).` });
      i++;
      continue;
    }
    out.push(a);
  }
  return out;
}

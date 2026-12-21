import { cellAt } from './instruments';
import { slugify, type ImportIssue } from './import';
import { notesInOrder } from './fingering';
import { resolveBars, ticksPerBar } from './meter';
import { PPQ, type Arrangement, type Bar, type Ending, type Fingering, type Instrument, type Meter, type NoteEvent, type Pitch, type Section, type Ticks, type Voice } from './types';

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
  /** Texto escrito entre este número e o próximo na linha ("", " ", "-", "..."). */
  after?: string;
  /** Distância até o próximo número no papel, em corpos da letra. */
  gap?: number;
  /** Texto antes do 1º número da linha ("..."). */
  before?: string;
}

export interface DraftSection {
  name: string;
  /** Uma lista por linha do papel. */
  lines: DraftNote[][];
  cue?: string;
  /** "2x" ao lado do rótulo: a seção toca seguida essa quantidade de vezes cada vez que aparece na forma. */
  times?: number;
  /** 1ª e 2ª casa: o corpo toca duas vezes, a 1ª vez termina na casa 1 e a 2ª na casa 2. */
  endings?: { number: 1 | 2; lines: DraftNote[][] }[];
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
  const whole_ = norm(text);
  const find = (t: string) => {
    const hit = names.find((n) => sameSectionName(n, t));
    if (hit) return hit;
    const x = norm(t);
    // "Intro" quando a seção se chama só "I"
    if (/^int/.test(x)) {
      const i = names.find((n) => norm(n) === 'i');
      if (i) return i;
    }
    if (x.length !== 1) return undefined;
    // "S" e "V" no lugar de "Solo" e "Verso", quando não há seção com essa letra só
    const starts = names.filter((n) => norm(n).length > 1 && norm(n).startsWith(x));
    if (starts.length === 1) return starts[0];
    // "A" quando há "Mel. A" e "Harm.A": fica com a que a forma não chama pelo outro nome ("Harm.")
    const parts = names.flatMap((n) => n.split(/\s+\/\s+/).map((p) => ({ n, p: norm(p) })));
    const ends = parts.filter(({ p }) => p.length > 1 && p.endsWith(x) && !whole_.includes(p.slice(0, -1)));
    const uniq = [...new Set(ends.map((e) => e.n))];
    return uniq.length === 1 ? uniq[0] : undefined;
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
    // "Harm. AAeBB" / "Harm. AeB": prefixo comum + letras ("e" = e)
    const pre = /^([A-Za-zÀ-ú]+)\.?\s+([A-Z](?:e?[A-Z])*)$/.exec(t);
    if (pre) {
      const got = [...pre[2]!.replace(/e/g, '')].map((l) => find(`${pre[1]}.${l}`));
      if (got.every(Boolean)) {
        for (let i = 0; i < times; i++) form.push(...(got as string[]));
        continue;
      }
    }
    const hit = inGroup(t) ?? find(t);
    if (hit) {
      for (let i = 0; i < times; i++) form.push(hit);
      continue;
    }
    // "Int (baixo 4x)": o nome entre parênteses é a seção, com as vezes
    const paren = /\(\s*(.+?)\s*(?:(\d+)\s*x|x\s*(\d+))?\s*\)/i.exec(raw);
    if (paren && find(paren[1]!)) {
      for (let i = 0; i < Number(paren[2] ?? paren[3] ?? 1); i++) form.push(find(paren[1]!)!);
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

/**
 * Gerador de id de compasso que não repete nenhum do arranjo. O contador acima recomeça a cada
 * vez que o app abre; numa música salva antes, "b0" já pode existir.
 */
function barIds(arr: Arrangement): () => string {
  const used = new Set(arr.sections.flatMap((s) => [...s.bars, ...(s.endings ?? []).flatMap((e) => e.bars)].map((b) => b.id)));
  return () => {
    let x = id('b');
    while (used.has(x)) x = id('b');
    used.add(x);
    return x;
  };
}

/** Monta o arranjo com ritmo provisório a partir do caderno. */
export function draftArrangement(sheet: DraftSheet): { arrangement: Arrangement; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const voice: Voice = { id: slugify(sheet.voiceName), name: sheet.voiceName, instrument: sheet.instrument, notes: [] };
  const barLen = ticksPerBar(DRAFT_METER);
  const sections: Section[] = [];
  const repeatOf = new Map<string, number>();
  for (const ds of sheet.sections) {
    const sid = uniqueSectionId(ds.name, sections);
    const bars: Bar[] = [];
    const build = (lines: DraftNote[][], bars: Bar[]) => {
    for (const line of lines) {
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
          ...(dn.after !== undefined || dn.gap !== undefined || dn.before
            ? { written: { ...(dn.before ? { before: dn.before } : {}), ...(dn.after !== undefined ? { after: dn.after } : {}), ...(dn.gap !== undefined ? { gap: dn.gap } : {}) } }
            : {}),
        });
        t += dur;
      }
      // fim da linha do papel
      const lastNote = voice.notes.at(-1);
      if (line.length && lastNote && bars.slice(first).some((b) => b.id === lastNote.bar)) lastNote.written = { ...lastNote.written, lineEnd: true };
      // a nota segurada no fim da linha ocupa os compassos seguintes: a próxima linha começa depois dela
      while (bars.length < first + Math.ceil(t / barLen)) bars.push({ id: id('b') });
      if (!line.length || bars.length === first) bars.push({ id: id('b') });
    }
    };
    build(octaveLines(ds.lines, sheet.instrument, issues, ds.name), bars);
    if (!bars.length) bars.push({ id: id('b') });
    const endings: Ending[] = (ds.endings ?? []).map((e) => {
      const eb: Bar[] = [];
      build(e.lines, eb);
      if (!eb.length) eb.push({ id: id('b') });
      return { number: e.number, bars: eb };
    });
    const allBars = [...bars, ...endings.flatMap((e) => e.bars)];
    // regra das linhas a/b: num trecho com a/b, toda nota traz todas as linhas ("2/2" quando iguais)
    const mine = voice.notes.filter((n) => allBars.some((b) => b.id === n.bar));
    const lines = Math.max(0, ...mine.map((n) => n.alternatives?.length ?? 0));
    if (lines)
      for (const n of mine) {
        const alts = n.alternatives ?? [];
        const fs = n.altFingerings ?? [];
        n.alternatives = Array.from({ length: lines }, (_, k) => alts[k] ?? alts.at(-1) ?? n.pitch);
        n.altFingerings = Array.from({ length: lines }, (_, k) => fs[k] ?? fs.at(-1) ?? n.fingering ?? null);
      }
    sections.push({ id: sid, name: ds.name, bars, ...(endings.length ? { endings } : {}), ...(ds.cue ? { cue: ds.cue } : {}) });
    if (ds.times && ds.times > 1) repeatOf.set(sid, ds.times);
  }
  const names = sections.map((s) => s.name);
  let form = sections.map((s) => s.id);
  if (sheet.formText) {
    const f = parseFormText(sheet.formText, names);
    if (f.unknown.length) issues.push({ message: `Forma: não reconheci ${f.unknown.map((u) => `“${u}”`).join(', ')}.` });
    if (f.form.length) form = f.form.map((n) => sections.find((s) => s.name === n)!.id);
  }
  // "2x" e casas: cada vez que a seção aparece na forma, toca seguida (as casas escolhem o final)
  form = expandRepeats(form, sections, repeatOf);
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

/**
 * Cada item da forma vira N seguidos quando a seção tem "2x" (ou casas, que valem 2x).
 * Se a forma do cartão já escreve a repetição ("CC"), não dobra de novo: fica a maior das duas.
 */
export function expandRepeats(form: string[], sections: Section[], times: Map<string, number>): string[] {
  const n = (id: string) => times.get(id) ?? (sections.find((s) => s.id === id)?.endings?.length ? 2 : 1);
  const out: string[] = [];
  for (let i = 0; i < form.length; ) {
    let run = 1;
    while (form[i + run] === form[i]) run++;
    const want = n(form[i]!);
    // "A A" na forma de uma seção "4x": é o mesmo bloco, toca 4 vezes (não 8)
    for (let k = 0; k < Math.max(run, want); k++) out.push(form[i]!);
    i += run;
  }
  return out;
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
  const newBar = barIds(out);
  const v = structuredClone(other.voices[0]!);
  let vid = v.id;
  for (let i = 2; out.voices.some((x) => x.id === vid); i++) vid = `${v.id}-${i}`;
  v.id = vid;
  const barMap = new Map<string, string>();
  const secMap = new Map<string, string>();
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
      while (target!.bars.length <= i + skip) target!.bars.push({ id: newBar() });
      barMap.set(b.id, target!.bars[i + skip]!.id);
    });
    for (const e of os.endings ?? []) {
      target.endings ??= [];
      let te = target.endings.find((x) => x.number === e.number);
      if (!te) target.endings.push((te = { number: e.number, bars: [] }));
      e.bars.forEach((b, i) => {
        while (te!.bars.length <= i) te!.bars.push({ id: newBar() });
        barMap.set(b.id, te!.bars[i]!.id);
      });
    }
    secMap.set(os.id, target.id);
    if (!used.has(target.id)) used.add(target.id);
    if (!target.cue && os.cue) target.cue = os.cue;
    out.rhythmPending = [...(out.rhythmPending ?? []), ...(other.rhythmPending ?? []).filter((p) => p.sectionId === os.id).map(() => ({ voiceId: vid, sectionId: target!.id }))];
  }
  v.notes = v.notes.map((n) => ({ ...n, bar: barMap.get(n.bar) ?? n.bar }));
  out.voices.push(v);
  // a forma do outro caderno entendeu mais seções (ex.: a "Int" que só o trompete tem): fica com ela
  const theirs = other.form.map((x) => secMap.get(x)).filter((x): x is string => !!x);
  if (theirs.length > out.form.length) out.form = theirs;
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

export interface GridTapOptions {
  /** Andamento do clique que a pessoa ouviu (já com a velocidade de estudo), em semínimas por minuto. */
  bpm: number;
  /** Menor figura: 240 = colcheia, 120 = semicolcheia. */
  grid: Ticks;
  /** Instante (mesmo relógio dos toques) do "1" do 1º compasso, logo depois da contagem. */
  downbeat: number;
  /** Atraso médio do toque, em segundos: é descontado de cada toque. */
  latency?: number;
  /** Pausa menor que isso vira nota mais longa (soltar um pouco antes é normal). Padrão: 2 figuras da grade. */
  minRest?: Ticks;
  /** Tamanho do compasso, para achar a anacruse. Padrão: 4/4. */
  barLen?: Ticks;
}

/**
 * Ritmo marcado com metrônomo: cada toque vira o início de uma nota na grade a partir do
 * "1" depois da contagem, e soltar marca o fim. Toques durante a contagem viram anacruse.
 * Devolve os tempos já prontos para `applyRhythm` (com `pickup`).
 */
export function rhythmFromGridTaps(taps: Tap[], o: GridTapOptions): { timings: { start: Ticks; dur: Ticks }[]; pickup: Ticks } {
  if (!taps.length) return { timings: [], pickup: 0 };
  const perSec = (o.bpm / 60) * PPQ;
  const lat = o.latency ?? 0;
  const q = (sec: number) => Math.round(((sec - lat - o.downbeat) * perSec) / o.grid) * o.grid;
  const starts: Ticks[] = [];
  for (const t of taps) {
    let s = q(t.down);
    if (starts.length && s <= starts.at(-1)!) s = starts.at(-1)! + o.grid;
    starts.push(s);
  }
  const minRest = o.minRest ?? o.grid * 2;
  const raw = taps.map((t, i) => {
    const start = starts[i]!;
    let dur = Math.max(o.grid, q(t.up) - start);
    const next = starts[i + 1];
    if (next !== undefined && (dur > next - start || next - start - dur < minRest)) dur = next - start;
    return { start, dur };
  });
  const barLen = o.barLen ?? PPQ * 4;
  const shift = Math.max(0, -raw[0]!.start);
  const pickup = shift % barLen;
  return { timings: raw.map((t) => ({ start: t.start + shift, dur: t.dur })), pickup };
}

/** Atraso médio do toque: cada toque contra o clique mais próximo (mediana, descarta os muito longe). */
export function tapLatency(taps: number[], clicks: number[]): number | null {
  if (!clicks.length) return null;
  const offs = taps
    .map((t) => clicks.reduce((best, c) => (Math.abs(t - c) < Math.abs(best) ? t - c : best), Infinity))
    .filter((d) => Math.abs(d) < 0.25)
    .sort((a, b) => a - b);
  if (offs.length < 4) return null;
  return offs[Math.floor(offs.length / 2)]!;
}

/**
 * Copia o jeito do papel (`written`) de uma voz tirada do caderno para as notas de outro arranjo
 * com as mesmas notas — ex.: a música da biblioteca, que ganhou ritmo depois. Casa pela sequência
 * de alturas (a maior subsequência comum), então nota a mais ou a menos não desalinha o resto.
 * Não muda nota, ritmo nem compasso.
 */
export function attachWritten(
  target: Arrangement,
  targetVoiceId: string,
  paper: Arrangement,
  paperVoiceId: string,
): { arrangement: Arrangement; matched: number; total: number; paperTotal: number } {
  const tv = target.voices.find((v) => v.id === targetVoiceId);
  const pv = paper.voices.find((v) => v.id === paperVoiceId);
  if (!tv || !pv) return { arrangement: target, matched: 0, total: tv?.notes.length ?? 0, paperTotal: pv?.notes.length ?? 0 };
  const a = notesInOrder(target, tv);
  const b = notesInOrder(paper, pv);
  const n = a.length;
  const m = b.length;
  // LCS por altura (tabela de tamanhos, de trás para frente)
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i]![j] = a[i]!.pitch === b[j]!.pitch ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const map = new Map<string, NoteEvent>();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i]!.pitch === b[j]!.pitch && L[i]![j] === L[i + 1]![j + 1]! + 1) {
      map.set(a[i]!.id, b[j]!);
      i++;
      j++;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) i++;
    else j++;
  }
  const notes = tv.notes.map((x) => {
    const p = map.get(x.id);
    const { written: _old, ...rest } = x;
    return p?.written ? { ...rest, written: { ...p.written } } : rest;
  });
  return {
    arrangement: { ...target, voices: target.voices.map((v) => (v.id === tv.id ? { ...v, notes } : v)) },
    matched: map.size,
    total: n,
    paperTotal: m,
  };
}

/** Notas de uma seção na ordem do papel: corpo, depois 1ª e 2ª casa (é a ordem da marcação do ritmo). */
export function sectionNotes(section: Section, voice: Voice): NoteEvent[] {
  return [section.bars, ...(section.endings ?? []).map((e) => e.bars)].flatMap((bars) => {
    const order = new Map(bars.map((b, i) => [b.id, i]));
    return voice.notes.filter((n) => order.has(n.bar)).sort((a, b) => order.get(a.bar)! - order.get(b.bar)! || a.start - b.start);
  });
}

/**
 * Põe o ritmo marcado nas notas de uma seção de uma voz, na ordem em que estão (corpo, casa 1, casa 2).
 * A seção ganha compassos se precisar (e perde os que sobraram vazios no fim);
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
  const newBar = barIds(out);
  const section = out.sections.find((s) => s.id === sectionId);
  const voice = out.voices.find((v) => v.id === voiceId);
  if (!section || !voice) return arr;
  // corpo e casas, na ordem do papel (a marcação segue: corpo, casa 1, casa 2)
  const parts = [section.bars, ...(section.endings ?? []).map((e) => e.bars)];
  const inPart = parts.map((bars) => {
    const order = new Map(bars.map((b, i) => [b.id, i]));
    return voice.notes.filter((n) => order.has(n.bar)).sort((a, b) => order.get(a.bar)! - order.get(b.bar)! || a.start - b.start);
  });
  const mine = inPart.flat();
  const meter = o.meter ?? arr.meter;
  const barLen = ticksPerBar(meter);
  const pickup = o.pickup && o.pickup < barLen ? o.pickup : 0;
  // As outras vozes dividem os compassos da seção: guarda onde cada nota delas estava (em
  // tempo absoluto no corpo da seção) antes de mudar anacruse e compassos.
  const oldRes = resolveBars(arr);
  const oldAbs = new Map<string, Ticks>();
  {
    let t = 0;
    for (const b of section.bars) {
      oldAbs.set(b.id, t);
      t += oldRes.get(b.id)?.length ?? barLen;
    }
  }
  const oldPickup = section.bars[0]?.pickup ? (oldRes.get(section.bars[0].id)?.length ?? 0) : 0;
  const others = out.voices
    .filter((v) => v.id !== voiceId)
    .map((v) => ({
      v,
      pending: (arr.rhythmPending ?? []).some((p) => p.voiceId === v.id && p.sectionId === sectionId),
      notes: v.notes.filter((n) => oldAbs.has(n.bar)).sort((a, b) => oldAbs.get(a.bar)! + a.start - (oldAbs.get(b.bar)! + b.start)),
    }));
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
  const placed: NoteEvent[][] = parts.map(() => []);
  let end = 0;
  let i = 0;
  inPart.forEach((notes, k) => {
    const bars = parts[k]!;
    // casa: começa no compasso em que cai a 1ª nota dela
    let origin: Ticks | null = null;
    for (const n of notes) {
      // notas que ainda não foram marcadas seguem em fila depois da última marcada
      const tm = timings[i++] ?? { start: end, dur: n.dur };
      end = tm.start + tm.dur;
      let p: { index: number; start: Ticks };
      if (k === 0) p = place(tm.start);
      else {
        origin ??= pickup + Math.floor(Math.max(0, tm.start - pickup) / barLen) * barLen;
        const rel = Math.max(0, tm.start - origin);
        p = { index: Math.floor(rel / barLen), start: rel % barLen };
      }
      while (bars.length <= p.index) bars.push({ id: newBar() });
      placed[k]!.push({ ...n, bar: bars[p.index]!.id, start: p.start, dur: tm.dur });
    }
  });
  const ids = new Set(mine.map((n) => n.id));
  voice.notes = [...voice.notes.filter((n) => !ids.has(n.id)), ...placed.flat()];
  // outras vozes no corpo da seção: ritmo provisório segue em fila desde o começo; ritmo de
  // verdade mantém a distância até o "1" (a anacruse pode ter mudado)
  for (const o2 of others) {
    if (!o2.notes.length) continue;
    const body = section.bars;
    let t = 0;
    const abs = o2.notes.map((n) => {
      if (o2.pending) {
        const x = t;
        t += n.dur;
        return x;
      }
      return oldAbs.get(n.bar)! + n.start - oldPickup + pickup;
    });
    const lead = Math.min(0, ...abs);
    const moved = o2.notes.map((n, k) => {
      const p = place(abs[k]! - lead);
      while (body.length <= p.index) body.push({ id: newBar() });
      return { ...n, bar: body[p.index]!.id, start: p.start };
    });
    const mv = new Set(moved.map((n) => n.id));
    o2.v.notes = [...o2.v.notes.filter((n) => !mv.has(n.id)), ...moved];
  }
  // compassos que sobraram vazios no fim (o rascunho tinha mais compassos que o ritmo pede)
  if (timings.length >= mine.length) {
    const used = new Set(out.voices.flatMap((v) => v.notes.map((n) => n.bar)));
    parts.forEach((bars, k) => {
      const lastNote = placed[k]!.reduce((m, n) => Math.max(m, bars.findIndex((b) => b.id === n.bar) + Math.ceil((n.start + n.dur) / barLen) - 1), 0);
      while (bars.length > Math.max(1, lastNote + 1) && !used.has(bars.at(-1)!.id)) bars.pop();
    });
  }
  if (timings.length >= mine.length) out.rhythmPending = (out.rhythmPending ?? []).filter((p) => !(p.voiceId === voiceId && p.sectionId === sectionId));
  if (out.rhythmPending && !out.rhythmPending.length) delete out.rhythmPending;
  return out;
}

/**
 * Alinha duas sequências de notas (Needleman–Wunsch): igual vale mais, mesma nota em
 * outra oitava vale um pouco. Devolve, para cada nota de `a`, o índice em `b` (ou null).
 */
export function alignPitches(a: Pitch[], b: Pitch[]): (number | null)[] {
  return align(a, b).map;
}

/**
 * Em quantos semitons a fonte está acima do caderno (ex.: partitura em outro tom).
 * Testa de −11 a +11 e fica com o alinhamento de maior pontuação; empate fica com 0.
 */
export function bestShift(a: Pitch[], b: Pitch[]): number {
  let best = 0;
  let top = align(a, b).score;
  for (let s = -11; s <= 11; s++) {
    if (!s) continue;
    const sc = align(
      a,
      b.map((p) => p - s),
    ).score;
    if (sc > top) (top = sc), (best = s);
  }
  return best;
}

/** `free`: a fonte pode começar e terminar em qualquer ponto (acha um trecho dentro dela). */
function align(a: Pitch[], b: Pitch[], free = false): { map: (number | null)[]; score: number } {
  const n = a.length;
  const m = b.length;
  const score = (x: Pitch, y: Pitch) => (x === y ? 2 : (x - y) % 12 === 0 ? 0.5 : -1);
  const S: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i++) S[i]![0] = -i;
  for (let j = 1; j <= m; j++) S[0]![j] = free ? 0 : -j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) S[i]![j] = Math.max(S[i - 1]![j - 1]! + score(a[i - 1]!, b[j - 1]!), S[i - 1]![j]! - 1, S[i]![j - 1]! - 1);
  const out: (number | null)[] = new Array(n).fill(null);
  let i = n;
  let j = m;
  if (free) for (let k = 0; k <= m; k++) if (S[n]![k]! > S[n]![j]!) j = k;
  const total = S[n]![j]!;
  while (i > 0 && j > 0) {
    const sc = score(a[i - 1]!, b[j - 1]!);
    if (S[i]![j] === S[i - 1]![j - 1]! + sc) {
      if (sc > 0) out[i - 1] = j - 1;
      i--;
      j--;
    } else if (S[i]![j] === S[i - 1]![j]! - 1) i--;
    else j--;
  }
  return { map: out, score: total };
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
  o: { minMatch?: number; shift?: number | 'auto'; sections?: string[] } = {},
): { arrangement: Arrangement; shift: number; sections: { name: string; matched: number; total: number; applied: boolean }[] } {
  const voice = draft.voices.find((v) => v.id === voiceId);
  const sv = source.voices.find((v) => v.id === sourceVoiceId);
  if (!voice || !sv) return { arrangement: draft, shift: 0, sections: [] };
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
  // a fonte pode estar em outro tom: compara as alturas já trazidas para o tom do caderno
  const minMatch = o.minMatch ?? 0.7;
  const shift = o.shift ?? 'auto';
  const k = shift === 'auto' ? bestShift(mine.map((n) => n.pitch), src.map((n) => n.pitch)) : shift;
  const map = alignPitches(
    mine.map((n) => n.pitch),
    src.map((n) => n.pitch - k),
  );
  const barAt = (t: Ticks) => bars.find((b) => t >= barStart.get(b.bar.id)! && t < barStart.get(b.bar.id)! + b.length) ?? bars.at(-1)!;

  let out = draft;
  const report: { name: string; matched: number; total: number; applied: boolean }[] = [];
  for (const section of draft.sections) {
    // corpo e casas, na ordem do papel (a fonte, escrita por extenso, segue a mesma ordem)
    const ids = new Set([...section.bars, ...(section.endings ?? []).flatMap((e) => e.bars)].map((b) => b.id));
    const idx = mine.map((n, i) => (ids.has(n.bar) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    // a seção também pode estar em outro lugar da fonte (repetida, fora de ordem): fica com o melhor
    // (e em outro tom: num medley cada música da fonte pode estar num tom)
    if (o.sections && !o.sections.includes(section.name)) continue;
    const pitches = idx.map((i) => mine[i]!.pitch);
    let local = align(pitches, src.map((n) => n.pitch - k), true);
    if (shift === 'auto')
      for (let t = -11; t <= 11; t++) {
        const c = align(pitches, src.map((n) => n.pitch - t), true);
        if (c.score > local.score) local = c;
      }
    if (local.map.filter((j) => j !== null).length > idx.filter((i) => map[i] !== null).length) idx.forEach((i, r) => (map[i] = local.map[r]!));
    const len = ticksPerBar(source.meter);
    // fonte de cada nota da seção; pares isolados nas pontas, longe do resto, são de outra parte da fonte
    const si: (number | null)[] = idx.map((i) => map[i] ?? null);
    const hits = () => si.map((j, k) => (j !== null ? k : -1)).filter((k) => k >= 0);
    const at = (k: number) => src[si[k]!]!.abs;
    for (let h = hits(); h.length >= 2 && at(h[1]!) - at(h[0]!) > 2 * len + (h[1]! - h[0]! - 1) * 480; h = hits()) si[h[0]!] = null;
    for (let h = hits(); h.length >= 2 && at(h.at(-1)!) - at(h.at(-2)!) > 2 * len + (h.at(-1)! - h.at(-2)! - 1) * 480; h = hits()) si[h.at(-1)!] = null;
    // notas repetidas: entre duas iguais da fonte, fica com a primeira que ainda está livre (mais perto da nota anterior)
    // (só quando a nota anterior do caderno também tem par: senão a vaga é dela)
    for (let k = 0, lo = -1; k < si.length; k++) {
      const j = si[k];
      if (j === null || j === undefined) continue;
      let e = j;
      if (k === 0 || si[k - 1] !== null) for (let t = j - 1; t > lo && src[j]!.abs - src[t]!.abs <= len; t--) if (src[t]!.pitch === src[j]!.pitch) e = t;
      si[k] = e;
      lo = e;
    }
    // a fonte repete a mesma nota logo em seguida e o caderno não: a nota do caderno dura as duas
    const last: (number | null)[] = si.map((j, k) => {
      // (só quando a nota seguinte do caderno tem par: senão a nota repetida da fonte é a vaga dela)
      if (j === null || (k + 1 < si.length && si[k + 1] === null)) return j;
      const stop = si.slice(k + 1).find((x) => x !== null) ?? src.length;
      let e = j;
      while (e + 1 < stop && src[e + 1]!.pitch === src[j]!.pitch && src[e + 1]!.abs === src[e]!.abs + src[e]!.dur) e++;
      return e;
    });
    const matched = idx.filter((_, k) => si[k] !== null);
    const ok = matched.length / idx.length >= minMatch && matched.length > 0;
    report.push({ name: section.name, matched: matched.length, total: idx.length, applied: ok });
    if (!ok) continue;
    // nota sem par no lugar de uma nota da fonte (mesmo número de notas entre dois pares): usa a da fonte
    for (let k = 0; k < si.length; k++) {
      if (si[k] !== null) continue;
      let q = k;
      while (q < si.length && si[q] === null) q++;
      const p = k - 1;
      const g = q - p - 1;
      // fonte com notas a mais no vão: se a anterior se repete logo em seguida, ela absorve as repetições
      if (p >= 0 && q < si.length)
        while (si[q]! - last[p]! - 1 > g && src[last[p]! + 1]!.pitch === src[si[p]!]!.pitch && src[last[p]! + 1]!.abs === src[last[p]!]!.abs + src[last[p]!]!.dur) last[p] = last[p]! + 1;
      const from = p >= 0 ? last[p]! + 1 : q < si.length ? si[q]! - g : -1;
      const fits =
        p >= 0 && q < si.length
          ? si[q]! - last[p]! - 1 === g
          : p < 0 && q < si.length
            ? from >= 0 && src[si[q]!]!.abs - src[from]!.abs <= len / 2
            : p >= 0 && from + g - 1 < src.length && src[from + g - 1]!.abs - src[last[p]!]!.abs <= len / 2;
      if (fits && from >= 0) for (let r = 0; r < g; r++) (si[p + 1 + r] = from + r), (last[p + 1 + r] = from + r);
      k = q;
    }
    // tempos absolutos: os com par vêm da fonte; os sem par, distribuídos entre os vizinhos
    const abs: (number | null)[] = si.map((j) => (j !== null ? src[j]!.abs : null));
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
    // nunca duas notas no mesmo instante (interpolação apertada, fonte com notas a mais)
    for (let k = 1; k < abs.length; k++) if (abs[k]! <= abs[k - 1]!) abs[k] = abs[k - 1]! + 30;
    const first = abs[0]!;
    // o compasso vem da 1ª nota com par; notas sem par antes dele viram anacruse
    const anchor = abs[Math.max(0, si.findIndex((j) => j !== null))]!;
    const b = barAt(Math.max(0, anchor));
    const bs = barStart.get(b.bar.id)!;
    const isPickup = !!b.bar.pickup;
    const meterBar = isPickup ? (bars[bars.indexOf(b) + 1] ?? b) : b;
    const barLen = ticksPerBar(meterBar.meter);
    let downbeat = isPickup ? bs + b.length : bs;
    while (downbeat - first >= barLen) downbeat -= barLen;
    const pickup = Math.max(0, downbeat - first);
    const origin = downbeat - pickup;
    const timings = idx.map((_, k) => {
      const start = abs[k]! - origin;
      const next = abs[k + 1];
      const own = si[k] !== null ? src[last[k]!]!.abs + src[last[k]!]!.dur - src[si[k]!]!.abs : 240;
      const dur = next !== undefined && next !== null ? Math.max(30, Math.min(own, next - abs[k]!)) : own;
      return { start, dur };
    });
    out = applyRhythm(out, voiceId, section.id, timings, { meter: meterBar.meter, bpm: meterBar.tempoBpm, ...(pickup ? { pickup } : {}) });
  }
  return { arrangement: trimOverhang(out, voiceId), shift: k, sections: report };
}

/**
 * A última nota de uma seção pode passar do fim dela (ligadura), mas não pode chegar
 * na primeira nota da seção seguinte: corta a duração ali.
 */
function trimOverhang(arr: Arrangement, voiceId: string): Arrangement {
  const out: Arrangement = structuredClone(arr);
  const voice = out.voices.find((v) => v.id === voiceId);
  if (!voice) return arr;
  const bars = resolveBars(out);
  const span = (s: Section) => {
    const off = new Map<string, Ticks>();
    let acc = 0;
    for (const b of s.bars) {
      off.set(b.id, acc);
      acc += bars.get(b.id)?.length ?? 0;
    }
    const notes = voice.notes.filter((n) => off.has(n.bar)).map((n) => ({ n, at: off.get(n.bar)! + n.start }));
    notes.sort((a, b) => a.at - b.at);
    return { length: acc, notes };
  };
  // quem vem depois de quem, na forma tocada (ou na ordem do papel, sem forma)
  const order = out.form.length ? out.form : out.sections.map((s) => s.id);
  const byId = new Map(out.sections.map((s) => [s.id, s]));
  for (let i = 0; i + 1 < order.length; i++) {
    const sa = byId.get(order[i]!);
    const sb = byId.get(order[i + 1]!);
    if (!sa || !sb) continue;
    const a = span(sa);
    const b = span(sb);
    const last = a.notes.at(-1);
    if (!last) continue;
    const room = a.length - last.at + (b.notes[0]?.at ?? 0);
    if (last.n.dur > room) last.n.dur = Math.max(30, room);
  }
  return out;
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

/**
 * Cartão de números que vale para os dois instrumentos: as duas vozes têm as mesmas
 * casas, então o ritmo já marcado numa serve na outra, nota a nota. Só copia nas seções
 * em que `to` ainda está provisória, `from` não está, e as duas têm o mesmo número de notas.
 */
export function copyRhythm(arr: Arrangement, fromVoiceId: string, toVoiceId: string): Arrangement {
  const from = arr.voices.find((v) => v.id === fromVoiceId);
  const to = arr.voices.find((v) => v.id === toVoiceId);
  if (!from || !to) return arr;
  const pending = (vid: string, sid: string) => (arr.rhythmPending ?? []).some((p) => p.voiceId === vid && p.sectionId === sid);
  const bars = resolveBars(arr);
  let out = arr;
  for (const section of arr.sections) {
    if (!pending(toVoiceId, section.id) || pending(fromVoiceId, section.id)) continue;
    // corpo e casas em fila, como no papel
    const offset = new Map<string, Ticks>();
    let acc = 0;
    for (const b of [...section.bars, ...(section.endings ?? []).flatMap((e) => e.bars)]) {
      offset.set(b.id, acc);
      acc += bars.get(b.id)?.length ?? 0;
    }
    const src = from.notes.filter((n) => offset.has(n.bar)).sort((a, b) => offset.get(a.bar)! + a.start - (offset.get(b.bar)! + b.start));
    const mine = to.notes.filter((n) => offset.has(n.bar));
    if (!src.length || src.length !== mine.length) continue;
    const first = section.bars[0]!;
    out = applyRhythm(
      out,
      toVoiceId,
      section.id,
      src.map((n) => ({ start: offset.get(n.bar)! + n.start, dur: n.dur })),
      first.pickup && first.length ? { pickup: first.length } : {},
    );
  }
  return out;
}

/**
 * Importa MusicXML (.musicxml, .xml) e MusicXML comprimido (.mxl) num Arrangement.
 *
 * - Cada parte (instrumento) vira uma voz; trompete/trombone pelo nome da parte
 *   ou pela região das notas.
 * - Alturas ficam em som real: partes transpositoras (<transpose>) são convertidas.
 * - Repetições (‖: :‖) e casas (1ª/2ª) viram seções com casas e a forma.
 * - Marcas de ensaio (A, B, "Refrão"...) viram seções com nome.
 * - Ligaduras de prolongamento viram notas longas; acordes mantêm a nota de cima.
 */
import { PPQ, guessInstrument, range, slugify, ticksPerBar, type Arrangement, type Bar, type ImportIssue, type ImportResult, type Meter, type NoteEvent, type Section, type Voice } from '@pbtab/core';
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';

type XNode = Record<string, unknown>;

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', preserveOrder: true, trimValues: true, parseTagValue: false });

const tagOf = (n: XNode) => Object.keys(n).find((k) => k !== ':@')!;
const kids = (n: XNode | undefined): XNode[] => (n ? ((n[tagOf(n)] as XNode[]) ?? []) : []);
const attr = (n: XNode | undefined, a: string): string | undefined => (n?.[':@'] as Record<string, string> | undefined)?.[a];
const find = (list: XNode[], tag: string) => list.find((k) => tagOf(k) === tag);
const findAll = (list: XNode[], tag: string) => list.filter((k) => tagOf(k) === tag);
const text = (n: XNode | undefined): string => {
  if (!n) return '';
  const t = kids(n).find((k) => '#text' in k);
  return t ? String(t['#text']) : '';
};
const childText = (list: XNode[], tag: string) => text(find(list, tag));
const num = (s: string | undefined, d = 0) => (s === undefined || s === '' ? d : Number(s));

/** Abre .mxl (zip) ou devolve o texto do .musicxml. */
export function readMusicXmlText(input: string | Uint8Array): string {
  if (typeof input === 'string') return input;
  if (input[0] === 0x50 && input[1] === 0x4b) {
    const files = unzipSync(input);
    const container = files['META-INF/container.xml'];
    let path: string | undefined;
    if (container) path = /full-path="([^"]+)"/.exec(strFromU8(container))?.[1];
    path ??= Object.keys(files).find((f) => /\.(musicxml|xml)$/i.test(f) && !f.startsWith('META-INF'));
    if (!path || !files[path]) throw new Error('Arquivo .mxl sem partitura dentro.');
    return strFromU8(files[path]!);
  }
  return new TextDecoder().decode(input);
}

export interface MeasureInfo {
  index: number;
  number: string;
  implicit: boolean;
  length: number;
  meter: Meter;
  tempo?: number;
  rehearsal?: string;
  repeatStart: boolean;
  repeatEnd?: number;
  ending?: number;
  endingStop: boolean;
}

export interface RawNote {
  measure: number;
  start: number;
  dur: number;
  pitch: number;
  tieStart: boolean;
  tieStop: boolean;
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function importMusicXml(input: string | Uint8Array): ImportResult {
  const xml = readMusicXmlText(input);
  const doc = parser.parse(xml) as XNode[];
  const root = doc.find((n) => tagOf(n) === 'score-partwise');
  if (!root) {
    if (doc.some((n) => tagOf(n) === 'score-timewise')) throw new Error('MusicXML "timewise" ainda não é suportado. Exporte como "partwise" (padrão do MuseScore e do Sibelius).');
    throw new Error('Este arquivo não parece ser MusicXML.');
  }
  const top = kids(root);
  const issues: ImportIssue[] = [];

  // metadados
  const work = find(top, 'work');
  const credits = findAll(top, 'credit').flatMap((c) => findAll(kids(c), 'credit-words').map((w) => ({ t: text(w), size: num(attr(w, 'font-size'), 0) })));
  const title = childText(kids(work), 'work-title') || childText(top, 'movement-title') || credits.sort((a, b) => b.size - a.size)[0]?.t || 'Partitura importada';
  const ident = kids(find(top, 'identification'));
  const creators = findAll(ident, 'creator');
  const artist = text(creators.find((c) => attr(c, 'type') === 'composer')) || undefined;
  const arranger = text(creators.find((c) => attr(c, 'type') === 'arranger')) || undefined;

  const partNames = new Map<string, string>();
  for (const sp of findAll(kids(find(top, 'part-list')), 'score-part')) partNames.set(attr(sp, 'id') ?? '', childText(kids(sp), 'part-name') || childText(kids(sp), 'part-abbreviation'));

  const parts = findAll(top, 'part');
  if (!parts.length) throw new Error('A partitura não tem partes (instrumentos).');

  let structure: MeasureInfo[] | null = null;
  const voicesRaw: { name: string; notes: RawNote[]; transposition: number }[] = [];

  for (const part of parts) {
    const pid = attr(part, 'id') ?? '';
    const measures = findAll(kids(part), 'measure');
    const info: MeasureInfo[] = [];
    const notes: RawNote[] = [];
    let divisions = 1;
    let meter: Meter = { beats: 4, unit: 4 };
    let chromatic = 0;
    let firstVoice: string | null = null;
    let warnedVoices = false;
    let warnedChord = false;
    let pendingEnding: number | undefined;

    measures.forEach((m, mi) => {
      const list = kids(m);
      let t = 0;
      let maxT = 0;
      let prevStart = 0;
      const mInfo: MeasureInfo = {
        index: mi,
        number: attr(m, 'number') ?? String(mi + 1),
        implicit: attr(m, 'implicit') === 'yes',
        length: 0,
        meter,
        repeatStart: false,
        endingStop: false,
        ending: pendingEnding,
      };
      const ticks = (d: number) => Math.round((d * PPQ) / divisions);

      for (const el of list) {
        const tag = tagOf(el);
        const c = kids(el);
        if (tag === 'attributes') {
          if (find(c, 'divisions')) divisions = num(childText(c, 'divisions'), 1);
          const time = find(c, 'time');
          if (time) {
            const beats = num(childText(kids(time), 'beats').split('+')[0], 4);
            const unit = num(childText(kids(time), 'beat-type'), 4) as Meter['unit'];
            meter = { beats, unit };
            mInfo.meter = meter;
          }
          const tr = find(c, 'transpose');
          if (tr) chromatic = num(childText(kids(tr), 'chromatic')) + 12 * num(childText(kids(tr), 'octave-change'));
        } else if (tag === 'direction' || tag === 'sound') {
          const sound = tag === 'sound' ? el : find(c, 'sound');
          const tempo = attr(sound, 'tempo');
          if (tempo && !mInfo.tempo) mInfo.tempo = Math.round(Number(tempo));
          for (const dt of findAll(c, 'direction-type')) {
            const reh = find(kids(dt), 'rehearsal');
            if (reh && text(reh)) mInfo.rehearsal = text(reh);
            const words = text(find(kids(dt), 'words'));
            if (/\b(D\.?\s?S\.?|D\.?\s?C\.?|dal segno|da capo|to coda|fine)\b/i.test(words) && pid === attr(parts[0], 'id'))
              issues.push({ bar: mi + 1, message: `Compasso ${mi + 1}: "${words}" (D.S./D.C./Coda) ainda não é seguido; confira a forma no app.` });
          }
        } else if (tag === 'backup') {
          t -= ticks(num(childText(c, 'duration')));
        } else if (tag === 'forward') {
          t += ticks(num(childText(c, 'duration')));
          maxT = Math.max(maxT, t);
        } else if (tag === 'barline') {
          const rep = find(c, 'repeat');
          if (rep && attr(rep, 'direction') === 'forward') mInfo.repeatStart = true;
          if (rep && attr(rep, 'direction') === 'backward') mInfo.repeatEnd = num(attr(rep, 'times'), 2);
          const end = find(c, 'ending');
          if (end) {
            const n = num(String(attr(end, 'number') ?? '1').split(/[,\s]+/)[0], 1);
            const type = attr(end, 'type');
            if (type === 'start') {
              mInfo.ending = n;
              pendingEnding = n;
            } else {
              mInfo.ending ??= n;
              mInfo.endingStop = true;
              pendingEnding = undefined;
            }
          }
        } else if (tag === 'note') {
          if (find(c, 'grace') || find(c, 'cue')) continue;
          const voice = childText(c, 'voice') || '1';
          const dur = ticks(num(childText(c, 'duration')));
          const isChord = !!find(c, 'chord');
          firstVoice ??= voice;
          if (voice !== firstVoice) {
            if (!warnedVoices && !find(c, 'rest')) {
              issues.push({ bar: mi + 1, message: `Parte "${partNames.get(pid) ?? pid}": tem mais de uma voz na mesma pauta; importei só a primeira.` });
              warnedVoices = true;
            }
            if (!isChord) t += dur;
            maxT = Math.max(maxT, t);
            continue;
          }
          const start = isChord ? prevStart : t;
          const pitchEl = find(c, 'pitch');
          if (pitchEl && !find(c, 'rest')) {
            const pc = kids(pitchEl);
            const written = (num(childText(pc, 'octave'), 4) + 1) * 12 + STEP[childText(pc, 'step')]! + num(childText(pc, 'alter'));
            const ties = [...findAll(c, 'tie'), ...findAll(kids(find(c, 'notations')), 'tied')].map((x) => attr(x, 'type'));
            const n: RawNote = { measure: mi, start, dur, pitch: written + chromatic, tieStart: ties.includes('start'), tieStop: ties.includes('stop') };
            if (isChord) {
              const prev = notes.at(-1);
              if (prev && prev.measure === mi && prev.start === start) {
                if (n.pitch > prev.pitch) notes[notes.length - 1] = { ...n, tieStart: prev.tieStart || n.tieStart, tieStop: prev.tieStop || n.tieStop };
                if (!warnedChord) {
                  issues.push({ bar: mi + 1, message: `Parte "${partNames.get(pid) ?? pid}", compasso ${mi + 1}: acordes; mantive a nota de cima (as outras podem virar outra voz).` });
                  warnedChord = true;
                }
              }
            } else notes.push(n);
          }
          if (!isChord) {
            prevStart = t;
            t += dur;
          }
          maxT = Math.max(maxT, t);
        }
      }
      mInfo.length = maxT;
      if (mInfo.endingStop) pendingEnding = undefined;
      info.push(mInfo);
    });

    structure ??= info;
    voicesRaw.push({ name: partNames.get(pid) ?? `Parte ${voicesRaw.length + 1}`, notes, transposition: -chromatic });
  }

  return assemble(structure!, voicesRaw, { title, artist, arranger }, issues);
}

/* ---------------- estrutura: seções, casas e forma ---------------- */

interface Segment {
  name?: string;
  body: number[];
  e1: number[];
  e2: number[];
  times: number;
  closed: boolean;
}

function segments(ms: MeasureInfo[]): Segment[] {
  const out: Segment[] = [];
  const fresh = (): Segment => ({ body: [], e1: [], e2: [], times: 1, closed: false });
  let cur = fresh();
  const push = () => {
    if (cur.body.length || cur.e1.length) out.push(cur);
    cur = fresh();
  };
  for (const m of ms) {
    if (m.ending) {
      if (m.ending === 1) cur.e1.push(m.index);
      else cur.e2.push(m.index);
      if (m.repeatEnd) cur.times = Math.max(cur.times, m.repeatEnd);
      if (m.ending >= 2 && m.endingStop) push();
      continue;
    }
    if (cur.e2.length || cur.closed || (cur.e1.length && !m.ending)) push();
    // anacruse no começo da música fica na seção seguinte
    const onlyPickup = cur.body.length === 1 && cur.body[0] === 0 && ms[0]!.implicit;
    if ((m.repeatStart || m.rehearsal) && cur.body.length && !onlyPickup) push();
    if (m.rehearsal) cur.name = m.rehearsal;
    cur.body.push(m.index);
    if (m.repeatEnd) {
      cur.times = m.repeatEnd;
      cur.closed = true;
    }
  }
  push();
  return out;
}

export function assemble(ms: MeasureInfo[], voicesRaw: { name: string; notes: RawNote[]; transposition: number }[], meta: { title: string; artist?: string; arranger?: string }, issues: ImportIssue[]): ImportResult {
  const segs = segments(ms);
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let auto = 0;
  const sections: Section[] = [];
  const form: string[] = [];
  let prevMeter: Meter | null = null;
  let prevTempo = 0;

  const barFor = (i: number): Bar => {
    const m = ms[i]!;
    const bar: Bar = { id: `m${i + 1}` };
    if (!prevMeter || prevMeter.beats !== m.meter.beats || prevMeter.unit !== m.meter.unit) bar.meter = m.meter;
    prevMeter = m.meter;
    if (m.tempo && m.tempo !== prevTempo) bar.tempoBpm = prevTempo = m.tempo;
    const full = ticksPerBar(m.meter);
    if (m.length > 0 && m.length < full) {
      bar.length = m.length;
      if (i === 0 || m.implicit) bar.pickup = i === 0;
    }
    return bar;
  };

  segs.forEach((seg, k) => {
    const id = `s${k + 1}`;
    const name = seg.name ?? (segs.length === 1 && seg.times === 1 ? 'A' : letters[auto++ % 26]!);
    const section: Section = { id, name, bars: seg.body.map(barFor) };
    if (seg.e1.length) section.endings = [{ number: 1, bars: seg.e1.map(barFor) }, ...(seg.e2.length ? [{ number: 2 as const, bars: seg.e2.map(barFor) }] : [])];
    sections.push(section);
    for (let r = 0; r < Math.max(1, seg.times); r++) form.push(id);
  });

  // notas: ligaduras de prolongamento viram uma nota só
  const starts: number[] = [];
  let acc = 0;
  for (const m of ms) {
    starts.push(acc);
    acc += m.length || ticksPerBar(m.meter);
  }
  const voices: Voice[] = voicesRaw.map((v, vi) => {
    const notes: (NoteEvent & { abs: number })[] = [];
    let open: (NoteEvent & { abs: number }) | null = null;
    let seq = 0;
    for (const n of v.notes) {
      const abs = starts[n.measure]! + n.start;
      if (n.tieStop && open && open.pitch === n.pitch && open.abs + open.dur === abs) {
        open.dur += n.dur;
      } else {
        open = { id: `v${vi + 1}n${++seq}`, bar: `m${n.measure + 1}`, start: n.start, dur: n.dur, pitch: n.pitch, abs };
        notes.push(open);
      }
      if (!n.tieStart) open = null;
    }
    const clean = notes.map(({ abs: _abs, ...n }) => n as NoteEvent);
    const instrument = guessInstrument(v.name, clean.map((n) => n.pitch));
    return { id: `v${vi + 1}`, name: v.name || (instrument === 'trombone' ? 'Trombone' : 'Trompete'), instrument, notes: clean };
  });

  const first = ms[0];
  const arrangement: Arrangement = {
    schemaVersion: 1,
    id: slugify(meta.title),
    title: meta.title,
    ...(meta.artist ? { artist: meta.artist } : {}),
    ...(meta.arranger ? { arranger: meta.arranger } : {}),
    version: 1,
    meter: first?.meter ?? { beats: 4, unit: 4 },
    tempoBpm: ms.find((m) => m.tempo)?.tempo ?? 120,
    sections,
    form,
    voices,
  };
  for (const v of voices) {
    const r = range(v.instrument);
    const out = v.notes.filter((n) => n.pitch < r.low || n.pitch > r.high).length;
    if (out) issues.push({ message: `Voz "${v.name}": ${out} nota(s) fora da extensão da tabela do ${v.instrument}.` });
  }
  return {
    arrangement,
    issues,
    summary: {
      bars: ms.length,
      notes: voices.reduce((a, v) => a + v.notes.length, 0),
      sections: sections.map((s) => s.name),
      instrument: voices[0]?.instrument ?? 'trompete',
      writtenTransposition: voicesRaw[0]?.transposition ?? 0,
      voices: voices.map((v) => `${v.name} (${v.instrument})`),
    },
  };
}

export { importMuseScore, readMuseScoreText } from './mscore';

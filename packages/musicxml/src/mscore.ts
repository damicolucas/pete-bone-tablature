/**
 * MuseScore (.mscz / .mscx): o arquivo do próprio programa, com as durações exatas.
 * As alturas no arquivo já são o som real. Lê as partes de trompete e trombone,
 * a 1ª voz de cada pauta, repetições, casas, marcas de ensaio e andamento.
 */
import { type ImportIssue, type ImportResult, type Meter } from '@pbtab/core';
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { assemble, type MeasureInfo, type RawNote } from './index';

type XNode = Record<string, unknown>;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', preserveOrder: true, trimValues: true, parseTagValue: false });
const tagOf = (n: XNode) => Object.keys(n).find((k) => k !== ':@')!;
const kids = (n: XNode | undefined): XNode[] => (n ? ((n[tagOf(n)] as XNode[]) ?? []) : []);
const attr = (n: XNode | undefined, a: string): string | undefined => (n?.[':@'] as Record<string, string> | undefined)?.[a];
const find = (list: XNode[], tag: string) => list.find((k) => tagOf(k) === tag);
const findAll = (list: XNode[], tag: string) => list.filter((k) => tagOf(k) === tag);
const text = (n: XNode | undefined): string => {
  if (!n) return '';
  return kids(n)
    .map((k) => (tagOf(k) === '#text' ? String(k['#text']) : text(k)))
    .join('');
};
const childText = (list: XNode[], tag: string) => text(find(list, tag));

const DUR: Record<string, number> = { breve: 3840, whole: 1920, half: 960, quarter: 480, eighth: 240, '16th': 120, '32nd': 60, '64th': 30 };
const frac = (s: string | undefined, d = 0) => {
  const m = /^(-?\d+)\/(\d+)$/.exec(s ?? '');
  return m ? (Number(m[1]) / Number(m[2])) * 1920 : d;
};

export function readMuseScoreText(input: string | Uint8Array): string {
  if (typeof input === 'string') return input;
  if (input[0] === 0x50 && input[1] === 0x4b) {
    const files = unzipSync(input);
    const path = Object.keys(files).find((f) => /\.mscx$/i.test(f) && !/Excerpts\//i.test(f));
    if (!path) throw new Error('Arquivo .mscz sem partitura dentro.');
    return strFromU8(files[path]!);
  }
  return new TextDecoder().decode(input);
}

const BRASS = /trompet|trumpet|tromb|bone|flugel|cornet/i;

export function importMuseScore(input: string | Uint8Array): ImportResult {
  const doc = parser.parse(readMuseScoreText(input)) as XNode[];
  const root = doc.find((n) => tagOf(n) === 'museScore');
  const score = find(kids(root), 'Score');
  if (!score) throw new Error('Este arquivo não parece ser do MuseScore.');
  const top = kids(score);
  const issues: ImportIssue[] = [];
  const meta = new Map(findAll(top, 'metaTag').map((m) => [attr(m, 'name') ?? '', text(m)]));
  const vboxTitle = findAll(top, 'Staff')
    .flatMap((st) => findAll(kids(st), 'VBox'))
    .flatMap((vb) => findAll(kids(vb), 'Text'))
    .find((t) => childText(kids(t), 'style') === 'title');
  const title = meta.get('workTitle') || (vboxTitle ? childText(kids(vboxTitle), 'text').replace(/<[^>]+>/g, '') : '') || 'Partitura importada';

  // partes: nome e pauta
  // a pauta de cada parte: pelo id (MuseScore até 4.6) ou pela ordem (4.7+, sem id)
  const topStaves = findAll(top, 'Staff');
  let staffCursor = 0;
  const parts = findAll(top, 'Part').map((p) => {
    const pk = kids(p);
    const own = findAll(pk, 'Staff');
    const first = topStaves[staffCursor];
    staffCursor += Math.max(1, own.length);
    const staffId = attr(own[0], 'id') ?? attr(first, 'id') ?? String(staffCursor);
    const inst = find(pk, 'Instrument');
    const name = childText(pk, 'trackName') || childText(kids(inst), 'longName');
    const drums = !!find(kids(inst), 'useDrumset');
    return { name, staffId, chromatic: Number(childText(kids(inst), 'transposeChromatic') || 0), drums };
  });
  const brass = parts.filter((p) => !p.drums && BRASS.test(p.name));
  const skipped = parts.filter((p) => !brass.includes(p));
  if (skipped.length) issues.push({ message: `Partes que não são trompete nem trombone ficaram de fora: ${skipped.map((p) => p.name).join(', ')}.` });
  if (!brass.length) throw new Error('A partitura não tem parte de trompete nem de trombone.');

  const staves = new Map(findAll(top, 'Staff').map((st) => [attr(st, 'id') ?? '', st]));
  let structure: MeasureInfo[] | null = null;
  const voicesRaw: { name: string; notes: RawNote[]; transposition: number }[] = [];

  // marcas de ensaio, andamento, repetições e casas costumam estar só na 1ª pauta
  const all = [...brass, ...parts.filter((p) => !brass.includes(p))];
  const infos: MeasureInfo[][] = [];
  for (const part of all) {
    const staff = staves.get(part.staffId);
    if (!staff) {
      issues.push({ message: `Parte "${part.name}": não achei a pauta ${part.staffId}.` });
      continue;
    }
    const measures = findAll(kids(staff), 'Measure');
    const info: MeasureInfo[] = [];
    const notes: RawNote[] = [];
    let meter: Meter = { beats: 4, unit: 4 };
    let endingLeft = 0;
    let endingNo: number | undefined;
    let warnedVoices = false;
    let warnedChord = false;

    measures.forEach((m, mi) => {
      const mk = kids(m);
      const voices = findAll(mk, 'voice');
      const mInfo: MeasureInfo = {
        index: mi,
        number: String(mi + 1),
        implicit: !!attr(m, 'len'),
        length: 0,
        meter,
        repeatStart: !!find(mk, 'startRepeat'),
        endingStop: false,
      };
      if (find(mk, 'endRepeat')) mInfo.repeatEnd = Number(childText(mk, 'endRepeat') || 2);
      if (endingLeft > 0) {
        mInfo.ending = endingNo;
        if (--endingLeft === 0) mInfo.endingStop = true;
      }
      if (voices.slice(1).some((v) => find(kids(v), 'Chord')) && !warnedVoices) {
        issues.push({ bar: mi + 1, message: `Parte "${part.name}": tem mais de uma voz na mesma pauta; importei só a primeira.` });
        warnedVoices = true;
      }
      let t = 0;
      let tuplet = 1;
      for (const el of kids(voices[0])) {
        const tag = tagOf(el);
        const c = kids(el);
        if (tag === 'TimeSig') {
          meter = { beats: Number(childText(c, 'sigN') || 4), unit: Number(childText(c, 'sigD') || 4) as Meter['unit'] };
          mInfo.meter = meter;
        } else if (tag === 'Tempo') {
          const qps = Number(childText(c, 'tempo'));
          if (qps && !mInfo.tempo) mInfo.tempo = Math.round(qps * 60);
        } else if (tag === 'RehearsalMark') {
          const r = childText(c, 'text').replace(/<[^>]+>/g, '').trim();
          if (r) mInfo.rehearsal = r;
        } else if (tag === 'Jump' || tag === 'Marker') {
          if (part === brass[0]) issues.push({ bar: mi + 1, message: `Compasso ${mi + 1}: salto (D.S./D.C./Coda/Fine) ainda não é seguido; confira a forma no app.` });
        } else if (tag === 'Spanner' && attr(el, 'type') === 'Volta') {
          const v = find(c, 'Volta');
          if (v) {
            endingNo = Number((childText(kids(v), 'endings') || '1').split(/[,\s]+/)[0]);
            const span = Number(childText(kids(find(kids(find(c, 'next')), 'location')), 'measures') || 1);
            mInfo.ending = endingNo;
            endingLeft = span - 1;
            if (endingLeft === 0) mInfo.endingStop = true;
          }
        } else if (tag === 'location') {
          t += frac(childText(c, 'fractions'));
        } else if (tag === 'Tuplet') {
          tuplet = Number(childText(c, 'normalNotes') || 2) / Number(childText(c, 'actualNotes') || 3);
        } else if (tag === 'endTuplet') {
          tuplet = 1;
        } else if (tag === 'Chord' || tag === 'Rest') {
          if (find(c, 'acciaccatura') || find(c, 'appoggiatura') || c.some((k) => /^grace/.test(tagOf(k)))) continue;
          const type = childText(c, 'durationType');
          const base = type === 'measure' ? frac(childText(c, 'duration'), (meter.beats * 1920) / meter.unit) : (DUR[type] ?? 480);
          const dots = Number(childText(c, 'dots') || 0);
          const dur = Math.round(base * (2 - 1 / 2 ** dots) * tuplet);
          if (tag === 'Chord') {
            const ns = findAll(c, 'Note').map((n) => {
              const nk = kids(n);
              const ties = findAll(nk, 'Spanner').filter((sp) => attr(sp, 'type') === 'Tie');
              return {
                pitch: Number(childText(nk, 'pitch')),
                tieStart: ties.some((sp) => find(kids(sp), 'next')),
                tieStop: ties.some((sp) => find(kids(sp), 'prev')),
              };
            });
            if (ns.length > 1 && !warnedChord) {
              issues.push({ bar: mi + 1, message: `Parte "${part.name}", compasso ${mi + 1}: acordes; mantive a nota de cima.` });
              warnedChord = true;
            }
            const top = ns.sort((a, b) => b.pitch - a.pitch)[0];
            if (top) notes.push({ measure: mi, start: t, dur, pitch: top.pitch, tieStart: top.tieStart, tieStop: top.tieStop });
          }
          t += dur;
        }
      }
      const full = (meter.beats * 1920) / meter.unit;
      mInfo.length = attr(m, 'len') ? frac(attr(m, 'len'), full) : Math.max(t, full);
      info.push(mInfo);
    });
    infos.push(info);
    if (!brass.includes(part)) continue;
    let name = part.name.replace(/\s+(em|in)\s+(B♭|Bb|Si♭)/i, '').replace(/^trumpet$/i, 'Trompete');
    const same = voicesRaw.filter((v) => v.name === name || v.name.startsWith(`${name} `)).length;
    if (same) {
      if (same === 1) voicesRaw.find((v) => v.name === name)!.name = `${name} 1`;
      name = `${name} ${same + 1}`;
    }
    voicesRaw.push({ name, notes, transposition: -part.chromatic });
  }
  structure = infos[0] ?? null;
  if (structure) {
    structure = structure.map((m, i) => {
      const others = infos.map((inf) => inf[i]).filter((x): x is MeasureInfo => !!x);
      const pick = <K extends keyof MeasureInfo>(k: K) => others.map((o) => o[k]).find((v) => v !== undefined && v !== false);
      return { ...m, rehearsal: pick('rehearsal') as string | undefined, tempo: pick('tempo') as number | undefined, repeatStart: !!pick('repeatStart'), repeatEnd: pick('repeatEnd') as number | undefined, ending: pick('ending') as number | undefined, endingStop: !!pick('endingStop') };
    });
  }
  if (!structure) throw new Error('A partitura não tem compassos.');
  return assemble(structure, voicesRaw, { title, ...(meta.get('composer') ? { artist: meta.get('composer') } : {}), ...(meta.get('arranger') ? { arranger: meta.get('arranger') } : {}) }, issues);
}

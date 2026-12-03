/**
 * Operações de edição. Todas são puras: recebem um arranjo e devolvem um novo
 * (o original não muda), o que dá desfazer/refazer de graça no app.
 */
import { cellAt } from './instruments';
import { resolveBars } from './meter';
import { slugify } from './import';
import type { Arrangement, Bar, Fingering, Instrument, Meter, NoteEvent, Pitch, Section, Ticks, Voice } from './types';

const clone = <T>(x: T): T => structuredClone(x);
let counter = 0;
/** Id curto e único o bastante para um arranjo. */
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++ % 1296).toString(36).padStart(2, '0')}`;

export interface NewSong {
  title: string;
  ensemble?: string;
  arranger?: string;
  meter: Meter;
  tempoBpm: number;
  instrument: Instrument;
  voiceName?: string;
  bars?: number;
}

export function createArrangement(o: NewSong): Arrangement {
  const sid = newId('s');
  return {
    schemaVersion: 1,
    id: `${slugify(o.title)}-${Date.now().toString(36)}`,
    title: o.title,
    ...(o.ensemble ? { ensemble: o.ensemble } : {}),
    ...(o.arranger ? { arranger: o.arranger } : {}),
    version: 1,
    meter: o.meter,
    tempoBpm: o.tempoBpm,
    sections: [{ id: sid, name: 'A', bars: Array.from({ length: o.bars ?? 4 }, () => ({ id: newId('b') })) }],
    form: [sid],
    voices: [{ id: newId('v'), name: o.voiceName ?? (o.instrument === 'trombone' ? 'Trombone' : 'Trompete'), instrument: o.instrument, notes: [] }],
  };
}

/* ---------------- localizar compassos ---------------- */

export interface BarRef {
  section: Section;
  /** Lista onde o compasso está (corpo ou casa). */
  list: Bar[];
  index: number;
  ending?: 1 | 2;
}

export function findBar(arr: Arrangement, barId: string): BarRef | undefined {
  for (const section of arr.sections) {
    const i = section.bars.findIndex((b) => b.id === barId);
    if (i >= 0) return { section, list: section.bars, index: i };
    for (const e of section.endings ?? []) {
      const j = e.bars.findIndex((b) => b.id === barId);
      if (j >= 0) return { section, list: e.bars, index: j, ending: e.number };
    }
  }
  return undefined;
}

/** Todos os compassos em ordem de documento. */
export function allBars(arr: Arrangement): Bar[] {
  return arr.sections.flatMap((s) => [...s.bars, ...(s.endings ?? []).flatMap((e) => e.bars)]);
}

/** Compasso seguinte em ordem de documento (para o cursor andar). */
export function nextBarId(arr: Arrangement, barId: string): string | undefined {
  const all = allBars(arr);
  return all[all.findIndex((b) => b.id === barId) + 1]?.id;
}

export function prevBarId(arr: Arrangement, barId: string): string | undefined {
  const all = allBars(arr);
  const i = all.findIndex((b) => b.id === barId);
  return i > 0 ? all[i - 1]!.id : undefined;
}

/* ---------------- compassos ---------------- */

export function insertBars(arr: Arrangement, afterBarId: string, count = 1): { arr: Arrangement; ids: string[] } {
  const a = clone(arr);
  const ref = findBar(a, afterBarId);
  if (!ref) throw new Error('Compasso não encontrado.');
  const ids = Array.from({ length: count }, () => newId('b'));
  ref.list.splice(ref.index + 1, 0, ...ids.map((id) => ({ id })));
  return { arr: a, ids };
}

/** Duplica o compasso logo depois dele, com as notas de todas as vozes. */
export function duplicateBar(arr: Arrangement, barId: string): { arr: Arrangement; id: string } {
  const a = clone(arr);
  const ref = findBar(a, barId);
  if (!ref) throw new Error('Compasso não encontrado.');
  const id = newId('b');
  const src = ref.list[ref.index]!;
  // a cópia herda fórmula/andamento: não repete a marcação de mudança
  ref.list.splice(ref.index + 1, 0, { id, ...(src.length ? { length: src.length } : {}) });
  for (const v of a.voices) for (const n of v.notes.filter((x) => x.bar === barId)) v.notes.push({ ...clone(n), id: newId('n'), bar: id });
  return { arr: a, id };
}

/** Apaga o compasso e as notas dele. Uma seção nunca fica vazia. */
export function deleteBar(arr: Arrangement, barId: string): Arrangement {
  const a = clone(arr);
  const ref = findBar(a, barId);
  if (!ref) return a;
  if (ref.list === ref.section.bars && ref.section.bars.length === 1) throw new Error('A seção precisa de pelo menos um compasso. Apague a seção inteira, se for o caso.');
  const removed = ref.list[ref.index]!;
  ref.list.splice(ref.index, 1);
  // a mudança de fórmula/andamento marcada nele passa para o compasso seguinte
  const next = ref.list[ref.index];
  if (next) {
    if (removed.meter && !next.meter) next.meter = removed.meter;
    if (removed.tempoBpm && !next.tempoBpm) next.tempoBpm = removed.tempoBpm;
  }
  if (ref.section.endings) ref.section.endings = ref.section.endings.filter((e) => e.bars.length);
  if (ref.section.endings && !ref.section.endings.length) delete ref.section.endings;
  for (const v of a.voices) v.notes = v.notes.filter((n) => n.bar !== barId);
  return a;
}

/** Muda a fórmula a partir deste compasso (vale até a próxima mudança). */
export function setMeterFrom(arr: Arrangement, barId: string, meter: Meter): Arrangement {
  const a = clone(arr);
  const ref = findBar(a, barId);
  if (!ref) return a;
  ref.list[ref.index]!.meter = meter;
  delete ref.list[ref.index]!.length;
  if (allBars(a)[0]?.id === barId) a.meter = meter;
  return a;
}

export function setTempoFrom(arr: Arrangement, barId: string, tempoBpm: number): Arrangement {
  const a = clone(arr);
  const ref = findBar(a, barId);
  if (!ref) return a;
  ref.list[ref.index]!.tempoBpm = tempoBpm;
  if (allBars(a)[0]?.id === barId) a.tempoBpm = tempoBpm;
  return a;
}

/** Liga/desliga anacruse no 1º compasso de uma seção (compasso incompleto). */
export function setPickup(arr: Arrangement, barId: string, length: Ticks | null): Arrangement {
  const a = clone(arr);
  const ref = findBar(a, barId);
  if (!ref) return a;
  const bar = ref.list[ref.index]!;
  if (length === null) {
    delete bar.pickup;
    delete bar.length;
  } else {
    bar.pickup = true;
    bar.length = length;
    for (const v of a.voices) v.notes = v.notes.filter((n) => n.bar !== barId || n.start < length);
  }
  return a;
}

/* ---------------- seções, casas e forma ---------------- */

export function addSection(arr: Arrangement, name: string, bars = 4): { arr: Arrangement; id: string } {
  const a = clone(arr);
  const id = newId('s');
  a.sections.push({ id, name, bars: Array.from({ length: bars }, () => ({ id: newId('b') })) });
  a.form.push(id);
  return { arr: a, id };
}

export function updateSection(arr: Arrangement, sectionId: string, patch: Partial<Pick<Section, 'name' | 'cue'>>): Arrangement {
  const a = clone(arr);
  const s = a.sections.find((x) => x.id === sectionId);
  if (s) {
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete (s as unknown as Record<string, unknown>)[k];
      else (s as unknown as Record<string, unknown>)[k] = v;
    }
  }
  return a;
}

export function deleteSection(arr: Arrangement, sectionId: string): Arrangement {
  if (arr.sections.length === 1) throw new Error('A música precisa de pelo menos uma seção.');
  const a = clone(arr);
  const s = a.sections.find((x) => x.id === sectionId);
  if (!s) return a;
  const ids = new Set([...s.bars, ...(s.endings ?? []).flatMap((e) => e.bars)].map((b) => b.id));
  a.sections = a.sections.filter((x) => x.id !== sectionId);
  a.form = a.form.filter((f) => f !== sectionId);
  for (const v of a.voices) v.notes = v.notes.filter((n) => !ids.has(n.bar));
  if (!a.form.length) a.form = [a.sections[0]!.id];
  return a;
}

/** Move a seção na ordem de escrita (não muda a forma). */
export function moveSection(arr: Arrangement, sectionId: string, delta: -1 | 1): Arrangement {
  const a = clone(arr);
  const i = a.sections.findIndex((s) => s.id === sectionId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= a.sections.length) return a;
  [a.sections[i], a.sections[j]] = [a.sections[j]!, a.sections[i]!];
  return a;
}

export function setForm(arr: Arrangement, form: string[]): Arrangement {
  const ids = new Set(arr.sections.map((s) => s.id));
  if (!form.length || form.some((f) => !ids.has(f))) throw new Error('A forma precisa ter ao menos uma seção, e só seções que existem.');
  return { ...clone(arr), form: [...form] };
}

/**
 * Cria 1ª e 2ª casas no fim da seção: os últimos `bars` compassos viram a 1ª casa
 * e uma cópia deles vira a 2ª (para editar o final diferente). A seção passa a
 * aparecer duas vezes seguidas na forma, se ainda não aparecia.
 */
export function addEndings(arr: Arrangement, sectionId: string, bars = 1): Arrangement {
  let a = clone(arr);
  const s = a.sections.find((x) => x.id === sectionId);
  if (!s || s.endings?.length) return a;
  if (s.bars.length <= bars) throw new Error('A seção precisa de mais compassos do que a casa.');
  const e1 = s.bars.splice(s.bars.length - bars, bars);
  const e2 = e1.map((b) => ({ id: newId('b'), ...(b.length ? { length: b.length } : {}) }));
  s.endings = [
    { number: 1, bars: e1 },
    { number: 2, bars: e2 },
  ];
  e1.forEach((b, k) => {
    for (const v of a.voices) for (const n of v.notes.filter((x) => x.bar === b.id)) v.notes.push({ ...clone(n), id: newId('n'), bar: e2[k]!.id });
  });
  const i = a.form.indexOf(sectionId);
  if (a.form[i + 1] !== sectionId) a = { ...a, form: [...a.form.slice(0, i + 1), sectionId, ...a.form.slice(i + 1)] };
  return a;
}

/** Tira as casas: a 1ª volta para o corpo da seção, a 2ª é apagada. */
export function removeEndings(arr: Arrangement, sectionId: string): Arrangement {
  const a = clone(arr);
  const s = a.sections.find((x) => x.id === sectionId);
  if (!s?.endings) return a;
  const e1 = s.endings.find((e) => e.number === 1)?.bars ?? [];
  const gone = new Set(s.endings.filter((e) => e.number !== 1).flatMap((e) => e.bars.map((b) => b.id)));
  s.bars.push(...e1);
  delete s.endings;
  for (const v of a.voices) v.notes = v.notes.filter((n) => !gone.has(n.bar));
  return a;
}

/* ---------------- vozes ---------------- */

export function addVoice(arr: Arrangement, name: string, instrument: Instrument): { arr: Arrangement; id: string } {
  const a = clone(arr);
  const id = newId('v');
  a.voices.push({ id, name, instrument, notes: [] });
  return { arr: a, id };
}

export function updateVoice(arr: Arrangement, voiceId: string, patch: Partial<Pick<Voice, 'name' | 'instrument'>>): Arrangement {
  const a = clone(arr);
  const v = a.voices.find((x) => x.id === voiceId);
  if (v) Object.assign(v, patch);
  if (patch.instrument) for (const n of v?.notes ?? []) delete n.fingering;
  return a;
}

export function deleteVoice(arr: Arrangement, voiceId: string): Arrangement {
  if (arr.voices.length === 1) throw new Error('A música precisa de pelo menos uma voz.');
  return { ...clone(arr), voices: arr.voices.filter((v) => v.id !== voiceId).map(clone) };
}

/* ---------------- notas ---------------- */

/** Altura (som real) de uma posição + embocadura no instrumento. */
export function pitchFor(instrument: Instrument, f: Fingering): Pitch | undefined {
  return cellAt(f, instrument)?.concert;
}

export interface PutNote {
  voiceId: string;
  barId: string;
  start: Ticks;
  dur: Ticks;
  pitch: Pitch;
  /** Guarda a posição escolhida (sem ela, o app escolhe a melhor). */
  fingering?: Fingering;
  alternatives?: Pitch[];
}

/**
 * Escreve uma nota. O que já estava no mesmo tempo daquela voz é substituído
 * (notas que começavam dentro do trecho saem; a que vinha antes e invadia o
 * trecho é encurtada). A nota pode passar do fim do compasso (ligadura).
 */
export function putNote(arr: Arrangement, p: PutNote): { arr: Arrangement; id: string } {
  const a = clone(arr);
  const v = a.voices.find((x) => x.id === p.voiceId);
  if (!v) throw new Error('Voz não encontrada.');
  const order = barOrder(a);
  const abs = (n: { bar: string; start: number }) => (order.get(n.bar)?.start ?? 0) + n.start;
  const s0 = abs({ bar: p.barId, start: p.start });
  const s1 = s0 + p.dur;
  v.notes = v.notes
    .filter((n) => {
      const ns = abs(n);
      return !(ns >= s0 && ns < s1);
    })
    .map((n) => {
      const ns = abs(n);
      if (ns < s0 && ns + n.dur > s0) return { ...n, dur: s0 - ns };
      return n;
    });
  const id = newId('n');
  const note: NoteEvent = { id, bar: p.barId, start: p.start, dur: p.dur, pitch: p.pitch };
  if (p.fingering) note.fingering = p.fingering;
  if (p.alternatives?.length) note.alternatives = p.alternatives;
  v.notes.push(note);
  return { arr: a, id };
}

export function updateNote(arr: Arrangement, voiceId: string, noteId: string, patch: Partial<Omit<NoteEvent, 'id'>>): Arrangement {
  const a = clone(arr);
  const n = a.voices.find((v) => v.id === voiceId)?.notes.find((x) => x.id === noteId);
  if (n) {
    for (const [k, val] of Object.entries(patch)) {
      if (val === undefined) delete (n as unknown as Record<string, unknown>)[k];
      else (n as unknown as Record<string, unknown>)[k] = val;
    }
    if (n.alternatives && !n.alternatives.length) delete n.alternatives;
  }
  return a;
}

export function deleteNote(arr: Arrangement, voiceId: string, noteId: string): Arrangement {
  const a = clone(arr);
  const v = a.voices.find((x) => x.id === voiceId);
  if (v) v.notes = v.notes.filter((n) => n.id !== noteId);
  return a;
}

/**
 * Define a altura de uma nota numa linha a/b (2 = 2ª linha). Para as linhas
 * ficarem completas, as outras notas da mesma seção ganham a 2ª linha igual à
 * 1ª ("2/2"), como no cartão do grupo.
 */
export function setLinePitch(arr: Arrangement, voiceId: string, noteId: string, line: number, pitch: Pitch): Arrangement {
  const a = clone(arr);
  const v = a.voices.find((x) => x.id === voiceId);
  const n = v?.notes.find((x) => x.id === noteId);
  if (!v || !n) return a;
  if (line <= 1) {
    n.pitch = pitch;
    delete n.fingering;
    return a;
  }
  const bars = resolveBars(a);
  const sectionId = bars.get(n.bar)?.sectionId;
  for (const m of v.notes) {
    if (bars.get(m.bar)?.sectionId !== sectionId) continue;
    const alts = m.alternatives ?? [];
    while (alts.length < line - 1) alts.push(m.pitch);
    m.alternatives = alts;
  }
  n.alternatives![line - 2] = pitch;
  if (n.altFingerings) n.altFingerings[line - 2] = null;
  return a;
}

/** Tira as linhas a/b da seção daquela nota (volta a ser uma linha só). */
export function clearLines(arr: Arrangement, voiceId: string, noteId: string): Arrangement {
  const a = clone(arr);
  const v = a.voices.find((x) => x.id === voiceId);
  const n = v?.notes.find((x) => x.id === noteId);
  if (!v || !n) return a;
  const bars = resolveBars(a);
  const sectionId = bars.get(n.bar)?.sectionId;
  for (const m of v.notes)
    if (bars.get(m.bar)?.sectionId === sectionId) {
      delete m.alternatives;
      delete m.altFingerings;
    }
  return a;
}

/** Início absoluto de cada compasso em ordem de documento (para comparar notas de compassos diferentes). */
function barOrder(a: Arrangement): Map<string, { start: number }> {
  const out = new Map<string, { start: number }>();
  let t = 0;
  for (const [id, r] of resolveBars(a)) {
    out.set(id, { start: t });
    t += r.length;
  }
  return out;
}

/** Metadados da música. */
export function updateInfo(arr: Arrangement, patch: Partial<Pick<Arrangement, 'title' | 'artist' | 'ensemble' | 'arranger' | 'version' | 'entry' | 'countIn'>>): Arrangement {
  const a = clone(arr);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete (a as unknown as Record<string, unknown>)[k];
    else (a as unknown as Record<string, unknown>)[k] = v;
  }
  return a;
}

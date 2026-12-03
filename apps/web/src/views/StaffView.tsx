import { toStaff, type Arrangement, type StaffBar, type StaffToken } from '@pbtab/core';
import { useEffect, useRef, useState } from 'react';

type VF = typeof import('vexflow/bravura');

const SYSTEM_H = 130;
const TOP = 34;

/**
 * Partitura tradicional da voz, desenhada com VexFlow, para aprender a ler junto
 * com a tablatura. Cada nota leva data-note: o player destaca aqui e no cartão.
 */
export function StaffView({ song, voiceId }: { song: Arrangement; voiceId: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!el || width < 200) return;
    let alive = true;
    void import('vexflow/bravura')
      .then((vf) => {
        if (!alive) return;
        el.innerHTML = '';
        draw(vf, el, song, voiceId, width);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Não consegui desenhar a partitura.'));
    return () => {
      alive = false;
    };
  }, [song, voiceId, width]);

  return (
    <>
      <div className="staff" ref={host} aria-label="Partitura" />
      {error && <p className="error">{error}</p>}
    </>
  );
}

function minWidth(b: StaffBar, first: boolean) {
  return 34 + b.tokens.reduce((s, t) => s + (t.duration === '16' || t.duration === '32' ? 20 : 26) + (t.accidental ? 10 : 0) + (t.dots ? 6 : 0), 0) + (first ? 46 : 0) + (b.meter ? 26 : 0);
}

function draw(vf: VF, el: HTMLElement, song: Arrangement, voiceId: string, width: number) {
  const { Renderer, Stave, StaveNote, Voice, Formatter, Beam, StaveTie, Tuplet, Accidental, Dot, Barline, VoltaType } = vf;
  const staff = toStaff(song, voiceId);
  const names = new Map(song.sections.map((s) => [s.id, s.name]));
  const repeats = repeatMarks(song, staff.bars);
  const W = width - 6;

  // sistemas: enche a linha com compassos e estica para caber
  const systems: StaffBar[][] = [];
  let cur: StaffBar[] = [];
  let used = 0;
  for (const b of staff.bars) {
    const w = minWidth(b, cur.length === 0);
    if (cur.length && used + w > W) {
      systems.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(b);
    used += minWidth(b, cur.length === 1);
  }
  if (cur.length) systems.push(cur);

  const renderer = new Renderer(el as HTMLDivElement, Renderer.Backends.SVG);
  renderer.resize(width, systems.length * SYSTEM_H + 20);
  const ctx = renderer.getContext();

  let tieFrom: InstanceType<VF['StaveNote']> | null = null;
  systems.forEach((sys, si) => {
    const y = TOP / 2 + si * SYSTEM_H;
    const mins = sys.map((b, i) => minWidth(b, i === 0));
    const total = mins.reduce((a, b) => a + b, 0);
    const last = si === systems.length - 1;
    const scale = last && total < W * 0.6 ? 1.25 : W / total;
    let x = 2;
    sys.forEach((bar, bi) => {
      const w = Math.min(mins[bi]! * scale, W - x + 2);
      const stave = new Stave(x, y, w);
      if (bi === 0) stave.addClef(staff.clef);
      if (bar.meter) stave.addTimeSignature(bar.meter);
      const prev = staff.bars[staff.bars.indexOf(bar) - 1];
      if (!prev || prev.sectionId !== bar.sectionId) stave.setSection(names.get(bar.sectionId) ?? '', 0);
      if (bar.ending) {
        const idx = staff.bars.indexOf(bar);
        const startsHere = staff.bars[idx - 1]?.ending !== bar.ending;
        const endsHere = staff.bars[idx + 1]?.ending !== bar.ending;
        const type = startsHere && endsHere ? VoltaType.BEGIN_END : startsHere ? VoltaType.BEGIN : endsHere ? VoltaType.END : VoltaType.MID;
        stave.setVoltaType(type, `${bar.ending}.`, 0);
      }
      const mark = repeats.get(bar.barId);
      if (mark?.begin) stave.setBegBarType(Barline.type.REPEAT_BEGIN);
      if (mark?.end) stave.setEndBarType(Barline.type.REPEAT_END);
      if (mark?.final) stave.setEndBarType(Barline.type.END);
      stave.setContext(ctx).draw();

      const notes = bar.tokens.map((t) => note(vf, t, staff.clef));
      if (!notes.length) return void (x += w);
      const voice = new Voice({ num_beats: bar.beats, beat_value: bar.unit }).setMode(Voice.Mode.SOFT).addTickables(notes);
      const beams = Beam.generateBeams(notes, { groups: Beam.getDefaultBeamGroups(`${bar.beats}/${bar.unit}`) });
      const tuplets = [...new Set(bar.tokens.map((t) => t.tuplet).filter((t): t is number => t !== undefined))].map(
        (id) => new Tuplet(notes.filter((_, k) => bar.tokens[k]!.tuplet === id), { num_notes: 3, notes_occupied: 2, ratioed: false }),
      );
      new Formatter().joinVoices([voice]).format([voice], Math.max(20, w - (stave.getNoteStartX() - x) - 12));
      voice.draw(ctx, stave);
      beams.forEach((b) => b.setContext(ctx).draw());
      tuplets.forEach((t) => t.setContext(ctx).draw());

      // ligaduras: dentro do compasso e vindas do compasso anterior
      bar.tokens.forEach((t, k) => {
        const n = notes[k]!;
        if (t.noteId) n.getSVGElement()?.setAttribute('data-note', t.noteId);
        if (k === 0 && tieFrom && !t.rest) {
          if (bi === 0) new StaveTie({ first_note: null, last_note: n, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
          else new StaveTie({ first_note: tieFrom, last_note: n, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
          tieFrom = null;
        }
        if (t.tie && !t.rest) {
          const next = notes[k + 1];
          if (next && !bar.tokens[k + 1]!.rest) new StaveTie({ first_note: n, last_note: next, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
          else if (!next) {
            tieFrom = n;
            if (bi === sys.length - 1) new StaveTie({ first_note: n, last_note: null, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
          }
        }
      });
      if (!bar.tokens.at(-1)?.tie) tieFrom = null;
      x += w;
    });
  });

  function note(v: VF, t: StaffToken, clef: 'treble' | 'bass') {
    const n = new v.StaveNote({ clef, keys: [t.rest ? (clef === 'bass' ? 'd/3' : 'b/4') : t.key!], duration: `${t.duration}${t.rest ? 'r' : ''}`, dots: t.dots });
    if (t.dots) Dot.buildAndAttach([n], { all: true });
    if (t.accidental) n.addModifier(new Accidental(t.accidental), 0);
    return n;
  }
  void StaveNote;
}

/** Barras de repetição como no cartão: seção tocada mais de uma vez seguida. */
function repeatMarks(song: Arrangement, bars: StaffBar[]) {
  const out = new Map<string, { begin?: boolean; end?: boolean; final?: boolean }>();
  for (const s of song.sections) {
    let run = 0;
    let best = 0;
    for (const f of song.form) best = Math.max(best, (run = f === s.id ? run + 1 : 0));
    if (best < 2 && !s.endings?.length) continue;
    const first = s.bars.find((b) => !b.pickup);
    if (first) out.set(first.id, { ...out.get(first.id), begin: true });
    const lastBar = s.endings?.find((e) => e.number === 1)?.bars.at(-1) ?? s.bars.at(-1);
    if (lastBar) out.set(lastBar.id, { ...out.get(lastBar.id), end: true });
  }
  const lastBar = bars.at(-1);
  if (lastBar && !out.get(lastBar.barId)?.end) out.set(lastBar.barId, { ...out.get(lastBar.barId), final: true });
  return out;
}

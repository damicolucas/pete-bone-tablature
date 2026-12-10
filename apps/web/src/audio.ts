import { entryPoint, expandForm, expandNotes, pulses, PPQ, voiceOnLine, type Arrangement, type Instrument, type Voice } from '@pbtab/core';

export interface PlayOptions {
  /** 50–100: porcentagem do andamento escrito. */
  tempoPct: number;
  metronome: boolean;
  /** Linha a/b escolhida (1 = principal). */
  line: number;
  /** Tocar só estes itens da forma (índices); vazio = tudo. */
  formIndexes?: number[];
  /** Vozes a tocar junto (para ouvir harmonia). Padrão: só a voz escolhida. */
  voices?: Voice[];
}

interface Highlight {
  t0: number;
  t1: number;
  noteId: string;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Espectro de metal: harmônicos fortes até o 4º–6º e queda suave depois.
 * O oscilador com PeriodicWave já é limitado em banda pelo navegador (sem chiado
 * nas notas agudas), ao contrário de somar dente de serra + onda quadrada.
 */
const SPECTRUM: Record<Instrument, number[]> = {
  trombone: [0, 1, 0.82, 0.62, 0.5, 0.36, 0.26, 0.18, 0.12, 0.08, 0.05, 0.035, 0.025],
  trompete: [0, 1, 0.7, 0.62, 0.5, 0.42, 0.3, 0.22, 0.16, 0.11, 0.08, 0.05, 0.035, 0.025],
};

/** Monta a cadeia de saída: voz → barramento → filtro de corte de agudos → limitador → destino. */
export function createOutput(ctx: BaseAudioContext, destination: AudioNode) {
  const music = ctx.createGain();
  music.gain.value = 0.75;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 6500;
  tone.Q.value = 0.5;
  const limiter = ctx.createDynamicsCompressor();
  // limitador suave: só segura picos, não "bombeia" o volume
  limiter.threshold.value = -6;
  limiter.knee.value = 4;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  music.connect(tone).connect(limiter).connect(destination);
  const clicks = ctx.createGain();
  clicks.gain.value = 0.35;
  clicks.connect(destination);
  // a voz escolhida e as outras vozes em canais separados; metrônomo também:
  // ligar/desligar durante a música só mexe no volume do canal
  const lead = ctx.createGain();
  const others = ctx.createGain();
  others.gain.value = 0;
  lead.connect(music);
  others.connect(music);
  const metro = ctx.createGain();
  metro.connect(clicks);
  return { music, clicks, lead, others, metro, nodes: [music, tone, limiter, clicks, lead, others, metro] as AudioNode[] };
}

const waves = new WeakMap<BaseAudioContext, Map<Instrument, PeriodicWave>>();
function waveFor(ctx: BaseAudioContext, instrument: Instrument): PeriodicWave {
  let m = waves.get(ctx);
  if (!m) waves.set(ctx, (m = new Map()));
  let w = m.get(instrument);
  if (!w) {
    const amp = SPECTRUM[instrument];
    w = ctx.createPeriodicWave(new Float32Array(amp.length), Float32Array.from(amp), { disableNormalization: false });
    m.set(instrument, w);
  }
  return w;
}

/** Uma nota de metal: ataque suave com "brilho" do filtro, vibrato leve nas notas longas, soltura sem estalo. */
export function brassNote(ctx: BaseAudioContext, out: AudioNode, instrument: Instrument, midi: number, t: number, d: number, level = 0.32) {
  const f = hz(midi);
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(waveFor(ctx, instrument));
  osc.frequency.setValueAtTime(f, t);
  const flt = ctx.createBiquadFilter();
  flt.type = 'lowpass';
  flt.Q.value = 0.6;
  const bright = instrument === 'trompete' ? 7 : 5;
  flt.frequency.setValueAtTime(f * 1.8, t);
  flt.frequency.setTargetAtTime(f * bright, t, 0.025);
  flt.frequency.setTargetAtTime(f * (bright - 1.5), t + 0.09, 0.12);
  const amp = ctx.createGain();
  // soltura curta: a nota segura cheia até o fim e some em ~30 ms (como uma língua no bocal)
  const release = Math.min(0.025, d * 0.3);
  amp.gain.setValueAtTime(0, t);
  amp.gain.setTargetAtTime(level, t, 0.012);
  amp.gain.setTargetAtTime(level * 0.82, t + 0.06, 0.08);
  amp.gain.setTargetAtTime(0, t + d - release, release / 2.5);
  // vibrato discreto depois de 0,3 s
  let lfo: OscillatorNode | null = null;
  if (d > 0.45) {
    lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 5.2;
    depth.gain.setValueAtTime(0, t);
    depth.gain.setTargetAtTime(f * 0.004, t + 0.3, 0.15);
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + d + 0.3);
  }
  osc.connect(flt).connect(amp).connect(out);
  osc.start(t);
  osc.stop(t + d + 0.3);
  // solta os nós quando a nota acaba: o grafo fica pequeno durante a música inteira
  osc.onended = () => {
    osc.disconnect();
    flt.disconnect();
    amp.disconnect();
  };
  /** Corta a nota antes (nota segurada: solta quando o dedo sai). */
  return (at: number) => {
    const when = Math.max(at, t + 0.03);
    amp.gain.cancelScheduledValues(when);
    amp.gain.setTargetAtTime(0, when, 0.012);
    for (const o of [osc, lfo]) {
      try {
        o?.stop(when + 0.12);
      } catch {
        /* navegadores antigos não aceitam um 2º stop: a nota some pelo volume */
      }
    }
  };
}

/** Clique do metrônomo: senoide curta com queda exponencial (sem ruído). */
export function tick(ctx: BaseAudioContext, out: AudioNode, t: number, accent: boolean) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = accent ? 1500 : 1000;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(accent ? 0.5 : 0.32, t + 0.003);
  g.gain.setTargetAtTime(0, t + 0.004, 0.012);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.12);
  o.onended = () => (o.disconnect(), g.disconnect());
}

/** Algo a agendar no áudio no instante `t` (o player cria os nós só um pouco antes de tocar). */
export interface AudioEvent {
  t: number;
  run: () => void;
}

/** Palavra da contagem da regente e quando ela é dita. */
export interface CountMark {
  t: number;
  word: string;
}

/**
 * Pausa entre notas: fixa em segundos (não proporcional), para notas longas
 * soarem ligadas como no instrumento e não "travarem" entre um tempo e outro.
 */
export const articulate = (d: number) => d - Math.min(0.03, d * 0.15);

/**
 * Prepara a execução num contexto de áudio (tela ou offline): contagem da regente,
 * metrônomo e notas viram eventos com horário. Devolve também os destaques e o fim.
 */
export function schedule(ctx: BaseAudioContext, out: { music: AudioNode; clicks: AudioNode; lead?: AudioNode; others?: AudioNode; metro?: AudioNode }, arr: Arrangement, voice: Voice, opts: PlayOptions, startAt: number) {
  const scale = 100 / opts.tempoPct;
  const all = expandForm(arr);
  const played = opts.formIndexes?.length ? all.filter((b) => opts.formIndexes!.includes(b.formIndex)) : all;
  const highlights: Highlight[] = [];
  const events: AudioEvent[] = [];
  const counts: CountMark[] = [];
  if (!played.length) return { highlights, events, counts, endAt: startAt };
  const first = played.find((b) => !b.bar.pickup) ?? played[0]!;
  const pulse = pulses(first.meter);
  const pulseSec = (pulse.ticks / PPQ) * (60 / first.tempoBpm) * scale;
  const pickupSec = played[0]!.bar.pickup ? played[0]!.durSec * scale : 0;
  const words = entryPoint(arr).count;
  // o "1" do 1º compasso cheio vem logo depois da última palavra da contagem
  const downbeat = startAt + Math.max(words.length * pulseSec, pickupSec);
  const t0 = downbeat - pickupSec;
  const base = played[0]!.startSec;
  const at = (sec: number) => t0 + (sec - base) * scale;

  words.forEach((word, k) => {
    const t = downbeat - (words.length - k) * pulseSec;
    counts.push({ t, word });
    events.push({ t, run: () => tick(ctx, out.clicks, t, k === 0) });
  });
  {
    for (const b of played) {
      if (b.bar.pickup) continue;
      const p = pulses(b.meter);
      const ps = (p.ticks / PPQ) * (60 / b.tempoBpm);
      for (let k = 0; k < p.count; k++) {
        const t = at(b.startSec + k * ps);
        events.push({ t, run: () => tick(ctx, out.metro ?? out.clicks, t, k === 0) });
      }
    }
  }

  // todas as vozes entram na agenda; as outras ficam no canal "others" (mudo até pedir)
  const voices = [voice, ...(out.others ? arr.voices.filter((v) => v.id !== voice.id) : (opts.voices ?? []).filter((v) => v.id !== voice.id))];
  const level = out.others ? 0.32 : 0.32 / Math.sqrt(voices.length);
  for (const v of voices) {
    const bus = v.id === voice.id ? (out.lead ?? out.music) : (out.others ?? out.music);
    for (const n of expandNotes(arr, voiceOnLine(v, opts.line), played)) {
      const s = at(n.startSec);
      const d = articulate((n.endSec - n.startSec) * scale);
      events.push({ t: s, run: () => brassNote(ctx, bus, v.instrument, n.note.pitch, s, d, level) });
      if (v.id === voice.id) highlights.push({ t0: s, t1: s + d, noteId: n.note.id });
    }
  }
  events.sort((x, y) => x.t - y.t);
  const last = played.at(-1)!;
  return { highlights, events, counts, endAt: at(last.startSec + last.durSec) };
}

/** Player na tela: avisa quais notas estão soando para o cartão destacar. */
export class Player {
  private ctx: AudioContext | null = null;
  private out: ReturnType<typeof createOutput> | null = null;
  private raf = 0;
  private highlights: Highlight[] = [];
  private endAt = 0;

  private events: AudioEvent[] = [];
  private next = 0;
  private timer = 0;
  private counts: CountMark[] = [];
  private countCursor = 0;
  private word: string | null = null;
  private countEnd = 0;

  constructor(
    private onActive: (ids: Set<string>) => void,
    private onEnd: () => void,
    private onCount: (word: string | null) => void = () => {},
  ) {}

  play(arr: Arrangement, voice: Voice, opts: PlayOptions) {
    this.stop();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx ??= new Ctx({ latencyHint: 'playback' });
    void this.ctx.resume();
    this.voiceCount = arr.voices.length;
    this.out = createOutput(this.ctx, this.ctx.destination);
    this.mix({ metronome: opts.metronome, allVoices: !!opts.voices?.length }, true);
    const r = schedule(this.ctx, this.out, arr, voice, opts, this.ctx.currentTime + 0.15);
    this.highlights = r.highlights.sort((a, b) => a.t0 - b.t0);
    this.events = r.events;
    this.next = 0;
    this.counts = r.counts;
    this.countCursor = 0;
    this.countEnd = r.counts.length ? 2 * r.counts.at(-1)!.t - (r.counts.at(-2)?.t ?? r.counts.at(-1)!.t - 0.5) : 0;
    this.pump();
    // agenda em janelas curtas (≈2 s à frente) em vez da música inteira de uma vez
    this.timer = window.setInterval(this.pump, 50);
    this.cursor = 0;
    this.active.clear();
    this.endAt = r.endAt;
    this.loop();
  }

  /** Liga/desliga metrônomo e as outras vozes na hora, sem parar a música. */
  mix(o: { metronome?: boolean; allVoices?: boolean }, instant = false) {
    if (!this.ctx || !this.out) return;
    const at = this.ctx.currentTime;
    const set = (g: GainNode, v: number) => (instant ? (g.gain.value = v) : g.gain.setTargetAtTime(v, at, 0.03));
    if (o.metronome !== undefined) set(this.out.metro, o.metronome ? 1 : 0);
    if (o.allVoices !== undefined) {
      const n = Math.max(1, this.voiceCount);
      const k = o.allVoices ? 1 / Math.sqrt(n) : 1;
      set(this.out.lead, k);
      set(this.out.others, o.allVoices ? k : 0);
    }
  }
  private voiceCount = 1;

  private pump = () => {
    if (!this.ctx) return;
    const horizon = this.ctx.currentTime + 2;
    while (this.next < this.events.length && this.events[this.next]!.t < horizon) this.events[this.next++]!.run();
  };

  stop() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.timer);
    this.events = [];
    if (this.word !== null) this.onCount((this.word = null));
    if (this.out && this.ctx) {
      const { nodes, music, clicks } = this.out;
      const now = this.ctx.currentTime;
      for (const g of [music, clicks] as GainNode[]) g.gain.setTargetAtTime(0, now, 0.02);
      setTimeout(() => nodes.forEach((n) => n.disconnect()), 200);
    }
    this.out = null;
    this.onActive(new Set());
  }

  private cursor = 0;
  private active = new Map<string, number>();

  /** Atualiza o destaque só quando algo muda: percorre as notas em ordem, sem varrer tudo a cada quadro. */
  private loop = () => {
    if (!this.ctx || !this.out) return;
    const now = this.ctx.currentTime;
    let changed = false;
    while (this.cursor < this.highlights.length && this.highlights[this.cursor]!.t0 <= now) {
      const h = this.highlights[this.cursor++]!;
      this.active.set(h.noteId, h.t1);
      changed = true;
    }
    for (const [id, t1] of this.active) if (t1 <= now) (this.active.delete(id), (changed = true));
    if (changed) this.onActive(new Set(this.active.keys()));
    let word = this.word;
    while (this.countCursor < this.counts.length && this.counts[this.countCursor]!.t <= now) word = this.counts[this.countCursor++]!.word;
    if (word !== null && this.countCursor >= this.counts.length && now >= this.countEnd) word = null;
    if (word !== this.word) this.onCount((this.word = word));
    if (now > this.endAt + 0.3) {
      this.stop();
      this.onEnd();
      return;
    }
    this.raf = requestAnimationFrame(this.loop);
  };
}

let preview: { ctx: AudioContext; out: ReturnType<typeof createOutput> } | null = null;

/** Toca algumas notas soltas (tabela de posições, figuras de ritmo, quiz). `midi: null` = pausa. */
export function previewNotes(instrument: Instrument, notes: { midi: number | null; t: number; d: number }[], beats: { t: number; accent: boolean }[] = []) {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (preview) {
    const { music, clicks } = preview.out;
    for (const g of [music, clicks] as GainNode[]) g.gain.setTargetAtTime(0, preview.ctx.currentTime, 0.01);
    const old = preview.out.nodes;
    setTimeout(() => old.forEach((n) => n.disconnect()), 150);
  }
  const ctx = preview?.ctx ?? new Ctx({ latencyHint: 'interactive' });
  void ctx.resume();
  const out = createOutput(ctx, ctx.destination);
  preview = { ctx, out };
  const t0 = ctx.currentTime + 0.06;
  for (const b of beats) tick(ctx, out.clicks, t0 + b.t, b.accent);
  for (const n of notes) if (n.midi !== null) brassNote(ctx, out.music, instrument, n.midi, t0 + n.t, articulate(n.d));
}

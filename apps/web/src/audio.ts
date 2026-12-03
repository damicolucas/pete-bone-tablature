import { expandForm, expandNotes, pulses, PPQ, voiceOnLine, type Arrangement, type Instrument, type Voice } from '@pbtab/core';

export interface PlayOptions {
  /** 50–100: porcentagem do andamento escrito. */
  tempoPct: number;
  metronome: boolean;
  /** Linha a/b escolhida (1 = principal). */
  line: number;
  /** Tocar só estes itens da forma (índices); vazio = tudo. */
  formIndexes?: number[];
}

interface Highlight {
  t0: number;
  t1: number;
  noteId: string;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Player simples com Web Audio: sintetiza um metal (dente de serra filtrado),
 * metrônomo e contagem de um compasso. Avisa quais notas estão soando para o
 * cartão destacar.
 */
export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private raf = 0;
  private highlights: Highlight[] = [];
  private endAt = 0;

  constructor(
    private onActive: (ids: Set<string>) => void,
    private onEnd: () => void,
  ) {}

  get playing() {
    return this.master !== null;
  }

  play(arr: Arrangement, voice: Voice, opts: PlayOptions) {
    this.stop();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx ??= new Ctx();
    void this.ctx.resume();
    const ctx = this.ctx;
    const master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    this.master = master;

    const scale = 100 / opts.tempoPct;
    const all = expandForm(arr);
    const played = opts.formIndexes?.length ? all.filter((b) => opts.formIndexes!.includes(b.formIndex)) : all;
    if (!played.length) return;
    const first = played.find((b) => !b.bar.pickup) ?? played[0]!;
    const pulse = pulses(first.meter);
    const pulseSec = (pulse.ticks / PPQ) * (60 / first.tempoBpm) * scale;

    // contagem: um compasso de cliques, terminando onde começa a música (anacruse incluída)
    const pickupSec = played[0]!.bar.pickup ? played[0]!.durSec * scale : 0;
    const countIn = pulse.count * pulseSec;
    const t0 = ctx.currentTime + 0.15 + countIn - pickupSec;
    const base = played[0]!.startSec;
    const at = (sec: number) => t0 + (sec - base) * scale;

    for (let k = 0; k < pulse.count; k++) this.click(t0 + pickupSec - countIn + k * pulseSec, k === 0);

    if (opts.metronome) {
      for (const b of played) {
        if (b.bar.pickup) continue;
        const p = pulses(b.meter);
        const ps = (p.ticks / PPQ) * (60 / b.tempoBpm);
        for (let k = 0; k < p.count; k++) this.click(at(b.startSec + k * ps), k === 0);
      }
    }

    this.highlights = [];
    const lineVoice = voiceOnLine(voice, opts.line);
    for (const n of expandNotes(arr, lineVoice, played)) {
      const s = at(n.startSec);
      const d = (n.endSec - n.startSec) * scale;
      this.tone(n.note.pitch, s, d * 0.94, voice.instrument);
      this.highlights.push({ t0: s, t1: s + d * 0.94, noteId: n.note.id });
    }
    const last = played.at(-1)!;
    this.endAt = at(last.startSec + last.durSec);
    this.loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    if (this.master && this.ctx) {
      const m = this.master;
      m.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      setTimeout(() => m.disconnect(), 150);
    }
    this.master = null;
    this.onActive(new Set());
  }

  private loop = () => {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.onActive(new Set(this.highlights.filter((h) => now >= h.t0 && now < h.t1).map((h) => h.noteId)));
    if (now > this.endAt + 0.2) {
      this.stop();
      this.onEnd();
      return;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private tone(midi: number, t: number, d: number, instrument: Instrument) {
    const ctx = this.ctx!;
    const f = hz(midi);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const mix = ctx.createGain();
    const flt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o1.type = 'sawtooth';
    o2.type = 'square';
    o1.frequency.value = f;
    o2.frequency.value = f * 1.004;
    mix.gain.value = 0.35;
    const bright = instrument === 'trompete' ? 9 : 6;
    flt.type = 'lowpass';
    flt.Q.value = 0.8;
    flt.frequency.setValueAtTime(f * 1.5, t);
    flt.frequency.linearRampToValueAtTime(f * bright, t + 0.07);
    flt.frequency.linearRampToValueAtTime(f * (bright - 2), t + Math.max(0.08, d));
    const peak = 0.17;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.035);
    g.gain.setValueAtTime(peak * 0.85, t + Math.max(0.045, d - 0.05));
    g.gain.linearRampToValueAtTime(0, t + d);
    o1.connect(flt);
    o2.connect(mix).connect(flt);
    flt.connect(g).connect(this.master!);
    o1.start(t);
    o2.start(t);
    o1.stop(t + d + 0.05);
    o2.stop(t + d + 0.05);
  }

  private click(t: number, accent: boolean) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1700 : 1150;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(accent ? 0.35 : 0.22, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.05);
  }
}

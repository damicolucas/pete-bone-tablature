import { pulses, type Instrument, type Meter } from '@pbtab/core';
import { brassNote, createOutput, tick } from './audio';

/**
 * Metrônomo para marcar ritmo: conta um compasso e segue clicando até parar.
 * Os toques são convertidos para o relógio do áudio já descontando o atraso de saída,
 * então "toque junto com o clique" dá diferença ~0 (fora o atraso do próprio toque).
 */
let shared: AudioContext | null = null;

/**
 * Horário de um evento no relógio de performance.now(). Navegadores antigos (Chrome < 49)
 * mandam `timeStamp` em milissegundos desde 1970: aí vale o agora.
 */
export function eventTime(e: { timeStamp: number }): number {
  const t = e.timeStamp;
  return !t || t > 1e11 || t > performance.now() + 1000 ? performance.now() : t;
}

export class TapClock {
  private ctx: AudioContext;
  private out: ReturnType<typeof createOutput>;
  private timer: number | null = null;
  private next = 0;
  private beat = 0;
  /** Instante (relógio do áudio) do "1" depois da contagem. */
  downbeat = 0;
  /** Segundos por pulso e pulsos por compasso. */
  beatSec = 0.5;
  perBar = 4;
  countBeats = 4;
  /** Cliques já agendados (para calibrar). */
  clicks: number[] = [];

  constructor() {
    // um contexto só para a sessão toda: navegadores antigos limitam quantos podem existir
    // e não têm ctx.close() para liberar
    if (!shared) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      shared = new Ctx({ latencyHint: 'interactive' });
    }
    this.ctx = shared;
    this.out = createOutput(this.ctx, this.ctx.destination);
  }

  private wake() {
    // resume() só existe a partir do Chrome 41
    void this.ctx.resume?.();
  }

  /** Começa: `bpm` em semínimas (o que se ouve, já com a velocidade de estudo). */
  start(bpm: number, meter: Meter, countBars = 1) {
    this.wake();
    const p = pulses(meter);
    this.beatSec = (60 / bpm) * (p.ticks / 480);
    this.perBar = p.count;
    this.countBeats = p.count * countBars;
    this.next = this.ctx.currentTime + 0.25;
    this.downbeat = this.next + this.countBeats * this.beatSec;
    this.beat = 0;
    this.clicks = [];
    this.stopClicks();
    const lookahead = () => {
      while (this.next < this.ctx.currentTime + 0.15) {
        tick(this.ctx, this.out.clicks, this.next, this.beat % this.perBar === 0);
        this.clicks.push(this.next);
        this.beat++;
        this.next += this.beatSec;
      }
    };
    lookahead();
    this.timer = window.setInterval(lookahead, 25);
  }

  stopClicks() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** Converte o horário de um evento (performance.now / event.timeStamp) para o relógio do que se ouve. */
  at(perfMs: number): number {
    const ts = this.ctx.getOutputTimestamp?.();
    if (ts && ts.performanceTime && ts.contextTime !== undefined) return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    const outLat = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency || this.ctx.baseLatency || 0;
    return this.ctx.currentTime - (performance.now() - perfMs) / 1000 - outLat;
  }

  /** Onde estamos agora: na contagem (número negativo de tempos que faltam) ou compasso/tempo. */
  position(): { count: number | null; bar: number; beat: number } {
    const t = this.at(performance.now());
    const beats = Math.floor((t - this.downbeat) / this.beatSec + 1e-6);
    if (beats < 0) return { count: this.countBeats + beats + 1, bar: 0, beat: 0 };
    return { count: null, bar: Math.floor(beats / this.perBar) + 1, beat: (beats % this.perBar) + 1 };
  }

  /** Começa uma nota que dura enquanto o dedo estiver apertado (até 8 s); devolve quem solta. */
  hold(instrument: Instrument, midi: number): () => void {
    this.wake();
    const stop = brassNote(this.ctx, this.out.music, instrument, midi, this.ctx.currentTime + 0.005, 8);
    return () => stop(this.ctx.currentTime);
  }

  close() {
    this.stopClicks();
    const { music, clicks } = this.out;
    for (const g of [music, clicks] as GainNode[]) g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    const nodes = this.out.nodes;
    setTimeout(() => nodes.forEach((n) => n.disconnect()), 200);
  }
}

const LAT_KEY = 'pbtab.tapLatency';
export function savedLatency(): number {
  try {
    const v = Number(localStorage.getItem(LAT_KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}
export function saveLatency(v: number) {
  try {
    localStorage.setItem(LAT_KEY, String(v));
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

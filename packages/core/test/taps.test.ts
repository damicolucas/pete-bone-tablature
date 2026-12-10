import { describe, expect, it } from 'vitest';
import { rhythmFromGridTaps, tapLatency, type Tap } from '../src';

// 120 bpm: 1 semínima = 0,5 s; o "1" do compasso em 2,0 s (depois de 4 cliques de contagem)
const at = (beats: number, holdBeats: number, jitter = 0): Tap => ({ down: 2 + beats * 0.5 + jitter, up: 2 + (beats + holdBeats) * 0.5 + jitter });
const base = { bpm: 120, grid: 120, downbeat: 2 };

describe('rhythmFromGridTaps', () => {
  it('encaixa toques imprecisos na grade de semicolcheia a partir do "1"', () => {
    const taps = [at(0, 0.9, 0.02), at(1, 0.4, -0.03), at(1.5, 0.45, 0.01), at(2, 1.8, 0.02)];
    expect(rhythmFromGridTaps(taps, base)).toEqual({
      timings: [
        { start: 0, dur: 480 },
        { start: 480, dur: 240 },
        { start: 720, dur: 240 },
        { start: 960, dur: 840 },
      ],
      pickup: 0,
    });
  });

  it('soltar bem antes da próxima vira pausa; soltar só um pouco antes, não', () => {
    const { timings } = rhythmFromGridTaps([at(0, 0.5), at(2, 0.85), at(3, 1)], base);
    expect(timings).toEqual([
      { start: 0, dur: 240 }, // pausa de 1 tempo e meio depois
      { start: 960, dur: 480 }, // soltou 1 semicolcheia antes: continua até a próxima
      { start: 1440, dur: 480 },
    ]);
  });

  it('toque durante a contagem vira anacruse', () => {
    const r = rhythmFromGridTaps([at(-1, 0.5), at(-0.5, 0.5), at(0, 2)], { ...base, barLen: 1920 });
    expect(r.pickup).toBe(480);
    expect(r.timings.map((t) => t.start)).toEqual([0, 240, 480]);
  });

  it('começar no 2º tempo deixa a pausa no começo, sem anacruse', () => {
    const r = rhythmFromGridTaps([at(1, 1), at(2, 1)], base);
    expect(r).toEqual({ timings: [{ start: 480, dur: 480 }, { start: 960, dur: 480 }], pickup: 0 });
  });

  it('desconta o atraso do toque e a velocidade de estudo', () => {
    // estudando a 50%: clique a 60 bpm, 1 semínima = 1 s; toques chegam 80 ms atrasados
    const taps: Tap[] = [0, 1, 1.5, 2].map((b) => ({ down: 3 + b + 0.08, up: 3 + b + 0.4 + 0.08 }));
    const { timings } = rhythmFromGridTaps(taps, { bpm: 60, grid: 120, downbeat: 3, latency: 0.08 });
    expect(timings.map((t) => t.start)).toEqual([0, 480, 720, 960]);
  });

  it('dois toques no mesmo lugar da grade não se sobrepõem', () => {
    const { timings } = rhythmFromGridTaps([at(0, 0.1), at(0.05, 0.4)], base);
    expect(timings).toEqual([{ start: 0, dur: 120 }, { start: 120, dur: 120 }]);
  });
});

describe('tapLatency', () => {
  it('mediana do atraso, ignorando toques perdidos', () => {
    const clicks = [0, 0.5, 1, 1.5, 2, 2.5];
    expect(tapLatency([0.06, 0.55, 1.07, 1.56, 2.05, 2.9], clicks)).toBeCloseTo(0.06, 3);
    expect(tapLatency([0.06], clicks)).toBeNull();
  });
});

import {
  applyRhythm,
  cellAt,
  meterLabel,
  quantizeTaps,
  resolveBars,
  rhythmFromGridTaps,
  sectionNotes,
  tapLatency,
  ticksPerBar,
  pulses,
  type Arrangement,
  type Meter,
  type NoteEvent,
  type Tap,
  type Voice,
} from '@pbtab/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { previewNotes } from '../audio';
import { TapClock, eventTime, saveLatency, savedLatency } from '../tapClock';
import { Digit, Field, METERS, parseMeter, Segmented, Switch } from '../ui';

type Commit = (a: Arrangement | (() => Arrangement)) => void;
type Mode = 'metro' | 'audio';
type Phase = 'idle' | 'tapping' | 'review' | 'calib';

const PICKUPS = [
  { ticks: 0, label: 'Sem anacruse (começa no 1)' },
  { ticks: 240, label: 'Anacruse de ½ tempo' },
  { ticks: 480, label: 'Anacruse de 1 tempo' },
  { ticks: 720, label: 'Anacruse de 1 tempo e ½' },
  { ticks: 960, label: 'Anacruse de 2 tempos' },
];
const SPEEDS = [0.5, 0.6, 0.75, 0.85, 1];
const CALIB_TAPS = 12;

const beatsText = (ticks: number) => {
  const b = ticks / 480;
  const s = b === 0.5 ? '½' : b % 1 === 0.5 ? `${Math.floor(b)} e ½` : String(b);
  return `${s} tempo${b > 1 ? 's' : ''}`;
};

/**
 * Ritmo por toque. Com metrônomo: o app conta um compasso e segue clicando; a pessoa
 * segura o dedo (ou a barra de espaço) em cada nota. Com gravação: toca o áudio e o
 * ritmo encaixa a partir do 1º toque.
 */
export function RhythmPanel({ song, voice, commit }: { song: Arrangement; voice: Voice; commit: Commit }) {
  const pendingHere = (song.rhythmPending ?? []).filter((p) => p.voiceId === voice.id).map((p) => p.sectionId);
  const [sectionId, setSectionId] = useState(() => pendingHere[0] ?? song.sections[0]!.id);
  const section = song.sections.find((s) => s.id === sectionId) ?? song.sections[0]!;
  const resolved = useMemo(() => resolveBars(song), [song]);
  const firstBar = resolved.get(section.bars[0]!.id);
  const notes = useMemo(() => sectionNotes(section, voice), [section, voice]);

  const [mode, setMode] = useState<Mode>('metro');
  const [bpm, setBpm] = useState(() => Math.round(firstBar?.tempoBpm ?? song.tempoBpm));
  const [meter, setMeter] = useState<Meter>(() => firstBar?.meter ?? song.meter);
  const [grid, setGrid] = useState(120);
  const [pickup, setPickup] = useState(0);
  const [speed, setSpeed] = useState(0.75);
  const [sound, setSound] = useState(true);
  const [latency, setLatency] = useState(savedLatency);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState('');
  const audio = useRef<HTMLAudioElement>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [taps, setTaps] = useState<Tap[]>([]);
  const [calibTaps, setCalibTaps] = useState<number[]>([]);
  const [calibMsg, setCalibMsg] = useState('');
  const down = useRef<number | null>(null);
  const [held, setHeld] = useState(false);
  const clock = useRef<TapClock | null>(null);
  /** Solta a nota que está soando enquanto o dedo está apertado. */
  const sounding = useRef<(() => void) | null>(null);
  const [pos, setPos] = useState<{ count: number | null; bar: number; beat: number } | null>(null);
  const pulse = useRef<number[]>([]);
  const pad = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (phase === 'tapping' || phase === 'calib') pad.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [phase]);
  const [pulseInfo, setPulseInfo] = useState('');

  useEffect(() => () => void (audioUrl && URL.revokeObjectURL(audioUrl)), [audioUrl]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed, audioUrl]);
  useEffect(() => () => clock.current?.close(), []);

  // contador de compasso/tempo na tela enquanto o metrônomo roda
  useEffect(() => {
    if ((phase !== 'tapping' && phase !== 'calib') || mode !== 'metro') return setPos(null);
    let raf = 0;
    const loop = () => {
      if (clock.current) setPos(clock.current.position());
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [phase, mode]);

  const barLen = ticksPerBar(meter);
  const done = taps.length >= notes.length && notes.length > 0;

  const time = (perfMs: number) => {
    if (mode === 'metro' && clock.current) return clock.current.at(perfMs);
    if (audio.current && audioUrl && !audio.current.paused) return audio.current.currentTime;
    return perfMs / 1000;
  };

  const soundOf = (n: NoteEvent | undefined) => {
    if (!sound || !n) return;
    const cell = n.fingering ? cellAt(n.fingering, voice.instrument) : undefined;
    const midi = cell?.concert ?? n.pitch;
    sounding.current?.();
    sounding.current = clock.current?.hold(voice.instrument, midi) ?? null;
  };
  const silence = () => {
    sounding.current?.();
    sounding.current = null;
  };

  const press = (perfMs: number) => {
    if (phase === 'calib') {
      setCalibTaps((c) => [...c, clock.current ? clock.current.at(perfMs) : perfMs / 1000]);
      return;
    }
    if (phase !== 'tapping' || done || down.current !== null) return;
    down.current = time(perfMs);
    setHeld(true);
    soundOf(notes[taps.length]);
  };
  const release = (perfMs: number) => {
    if (down.current === null) return;
    const d = down.current;
    down.current = null;
    silence();
    setHeld(false);
    setTaps((t) => [...t, { down: d, up: Math.max(d + 0.02, time(perfMs)) }]);
  };

  // terminou de marcar: para o metrônomo e mostra o resultado
  useEffect(() => {
    if (phase === 'tapping' && done) {
      clock.current?.stopClicks();
      audio.current?.pause();
      setPhase('review');
    }
  }, [phase, done]);

  // calibração: terminou os toques → calcula o atraso
  useEffect(() => {
    if (phase !== 'calib' || calibTaps.length < CALIB_TAPS) return;
    const lat = tapLatency(calibTaps, clock.current?.clicks ?? []);
    clock.current?.stopClicks();
    setPhase('idle');
    if (lat === null) setCalibMsg('Não deu para medir: os toques ficaram longe dos cliques. Tente de novo.');
    else {
      const v = Math.round(lat * 1000) / 1000;
      setLatency(v);
      saveLatency(v);
      setCalibMsg(`Atraso do toque: ${Math.round(v * 1000)} ms. Fica guardado neste aparelho.`);
    }
  }, [phase, calibTaps]);

  useEffect(() => {
    if (phase !== 'tapping' && phase !== 'calib') return;
    const kd = (e: KeyboardEvent) => {
      if (e.key !== ' ' || (e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return;
      e.preventDefault();
      if (!e.repeat) press(eventTime(e));
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      e.preventDefault();
      release(eventTime(e));
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  });

  const result = useMemo(() => {
    if (!taps.length) return { timings: [], pickup: 0 };
    if (mode === 'metro' && clock.current)
      return rhythmFromGridTaps(taps, { bpm: bpm * speed, grid, downbeat: clock.current.downbeat, latency, barLen });
    return { timings: quantizeTaps(taps, { bpm, grid, firstAt: 0 }), pickup };
  }, [taps, bpm, grid, speed, latency, barLen, mode, pickup]);
  const total = result.timings.length ? result.timings.at(-1)!.start + result.timings.at(-1)!.dur : 0;
  const bars = Math.ceil(Math.max(0, total - result.pickup) / barLen) + (result.pickup ? 1 : 0);

  const newClock = () => {
    clock.current?.close();
    clock.current = new TapClock();
    return clock.current;
  };
  const start = () => {
    setTaps([]);
    down.current = null;
    setHeld(false);
    silence();
    const c = newClock(); // também dá o som das notas no modo gravação
    if (mode === 'metro') c.start(bpm * speed, meter);
    else if (audio.current && audioUrl) void audio.current.play();
    setPhase('tapping');
  };
  const stopAll = () => {
    silence();
    clock.current?.stopClicks();
    audio.current?.pause();
  };
  const cancel = () => {
    stopAll();
    setTaps([]);
    setPhase('idle');
  };
  const calibrate = () => {
    setCalibTaps([]);
    setCalibMsg('');
    newClock().start(90, { beats: 4, unit: 4 }, 0);
    setPhase('calib');
  };
  const listen = () => {
    // um compasso de contagem; o "1" do trecho cai no fim dela e a anacruse entra antes
    const sec = (t: number) => (t / 480) * (60 / bpm);
    const beatTicks = pulses(meter).ticks;
    const offset = barLen - result.pickup;
    const beats: { t: number; accent: boolean }[] = [];
    for (let t = 0; t < offset + total + beatTicks / 2; t += beatTicks) beats.push({ t: sec(t), accent: t % barLen === 0 });
    previewNotes(
      voice.instrument,
      result.timings.map((tm, i) => ({ midi: notes[i]?.pitch ?? null, t: sec(offset + tm.start), d: sec(tm.dur) })),
      beats,
    );
  };
  const apply = () => {
    stopAll();
    commit(() => applyRhythm(song, voice.id, section.id, result.timings, { meter, bpm, pickup: result.pickup }));
    setPhase('idle');
    setTaps([]);
    const next = pendingHere.find((id) => id !== section.id);
    if (next) setSectionId(next);
  };

  const tapPulse = () => {
    const t = performance.now() / 1000;
    pulse.current = [...pulse.current.filter((x) => t - x < 4), t].slice(-9);
    if (pulse.current.length >= 4) {
      const gaps = pulse.current.slice(1).map((x, i) => x - pulse.current[i]!).sort((a, b) => a - b);
      const med = gaps[Math.floor(gaps.length / 2)]!;
      const b = Math.round(60 / med);
      setBpm(b);
      setPulseInfo(`${b} bpm`);
    } else setPulseInfo(`bata mais ${4 - pulse.current.length}x`);
  };

  // Toque: eventos de ponteiro onde existem (Chrome 55+); nos antigos (Q5), toque e mouse.
  // O toque gera um clique de mouse ~300 ms depois: esse é ignorado.
  const lastTouch = useRef(0);
  const padHandlers =
    typeof window !== 'undefined' && 'PointerEvent' in window
      ? {
          onPointerDown: (e: React.PointerEvent) => (e.preventDefault(), press(eventTime(e))),
          onPointerUp: (e: React.PointerEvent) => release(eventTime(e)),
          onPointerLeave: (e: React.PointerEvent) => release(eventTime(e)),
          onPointerCancel: (e: React.PointerEvent) => release(eventTime(e)),
        }
      : {
          onTouchStart: (e: React.TouchEvent) => ((lastTouch.current = performance.now()), press(eventTime(e))),
          onTouchEnd: (e: React.TouchEvent) => ((lastTouch.current = performance.now()), e.preventDefault(), release(eventTime(e))),
          onTouchCancel: (e: React.TouchEvent) => release(eventTime(e)),
          onMouseDown: (e: React.MouseEvent) => performance.now() - lastTouch.current > 800 && press(eventTime(e)),
          onMouseUp: (e: React.MouseEvent) => performance.now() - lastTouch.current > 800 && release(eventTime(e)),
          onMouseLeave: (e: React.MouseEvent) => release(eventTime(e)),
        };

  const busy = phase !== 'idle';
  const nextNote = notes[taps.length];
  const padLabel =
    phase === 'calib' ? (
      <>
        <span className="tap-next">{CALIB_TAPS - calibTaps.length}</span>
        <small>toque junto com cada clique</small>
      </>
    ) : done ? (
      'Pronto!'
    ) : (
      <>
        {pos && <span className="tap-count">{pos.count !== null ? pos.count : `${pos.bar} · ${pos.beat}`}</span>}
        <span className="tap-next">{nextNote?.fingering ? <Digit f={nextNote.fingering} /> : '•'}</span>
        <small>
          nota {taps.length + 1} de {notes.length} · segure enquanto a nota dura
        </small>
      </>
    );

  return (
    <section className="panel rhythm">
      <h2>Ritmo por toque</h2>
      <p className="hint">
        {mode === 'metro' ? (
          <>
            O app conta um compasso e segue no metrônomo. Em cada nota, <b>aperte e segure</b> a área grande (ou a barra de espaço) enquanto ela dura e solte. Se a música começa antes do “1”,
            toque já na contagem: vira anacruse.
          </>
        ) : (
          <>
            Abra a gravação e aperte <b>espaço</b> (ou a área grande) a cada nota, <b>segurando</b> enquanto ela dura. O ritmo encaixa a partir do 1º toque.
          </>
        )}{' '}
        As notas e posições não mudam; só o tempo delas. Tudo dá para desfazer (Ctrl+Z).
      </p>
      {section.endings?.length ? <p className="hint">{section.name} tem 1ª e 2ª casa: marque o trecho, depois a 1ª casa e depois a 2ª, em seguida, como estão escritas.</p> : null}
      {pendingHere.length > 0 && <p className="warn">Ritmo provisório nesta voz: {pendingHere.map((id) => song.sections.find((s) => s.id === id)?.name).join(', ')}.</p>}

      <fieldset className="rt-settings" disabled={busy}>
        <div className="row">
          <Segmented
            label="Acompanhar"
            value={mode}
            onChange={(m) => setMode(m)}
            options={[
              { value: 'metro', label: 'Metrônomo' },
              { value: 'audio', label: 'Gravação' },
            ]}
          />
        </div>
        <div className="fields">
          <Field label="Trecho" grow>
            <select id="rt-section" value={section.id} onChange={(e) => (setSectionId(e.target.value), setTaps([]))}>
              {song.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {pendingHere.includes(s.id) ? '· provisório' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Fórmula">
            <select id="rt-meter" value={meterLabel(meter)} onChange={(e) => setMeter(parseMeter(e.target.value))}>
              {METERS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label="Andamento (bpm)">
            <input id="rt-bpm" type="number" min={30} max={240} value={bpm} onChange={(e) => setBpm(Math.max(30, Math.min(240, Number(e.target.value) || 100)))} />
          </Field>
          <button type="button" className="btn btn-secondary" onClick={tapPulse} title="Bata no ritmo do pé, 4 vezes ou mais">
            Bater o pulso {pulseInfo && `· ${pulseInfo}`}
          </button>
          <Field label="Menor figura">
            <select id="rt-grid" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
              <option value={120}>Semicolcheia</option>
              <option value={240}>Colcheia</option>
            </select>
          </Field>
          <Field label={mode === 'metro' ? 'Velocidade para marcar' : 'Velocidade da gravação'}>
            <select id="rt-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((r) => (
                <option key={r} value={r}>
                  {Math.round(r * 100)}%{mode === 'metro' ? ` (${Math.round(bpm * r)} bpm)` : ''}
                </option>
              ))}
            </select>
          </Field>
          {mode === 'audio' && (
            <Field label="Começo" grow>
              <select id="rt-pickup" value={pickup} onChange={(e) => setPickup(Number(e.target.value))}>
                {PICKUPS.filter((p) => p.ticks < barLen).map((p) => (
                  <option key={p.ticks} value={p.ticks}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <div className="row center">
          <Switch id="rt-sound" checked={sound} onChange={setSound} label="Soar a nota no toque" />
        </div>
        {mode === 'metro' ? (
          <div className="rt-calib">
            <span>
              Atraso do toque: <b>{Math.round(latency * 1000)} ms</b>
            </span>
            <button type="button" className="btn btn-secondary sm" onClick={calibrate}>
              Calibrar
            </button>
            {calibMsg && <span className="hint rt-calib-msg">{calibMsg}</span>}
          </div>
        ) : (
          <div className="row">
            <label className="file btn btn-secondary">
              <input
                type="file"
                accept="audio/*,video/*,.m4a,.mp3,.mp4,.mpeg,.aac,.ogg,.wav"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setAudioUrl(URL.createObjectURL(f));
                  setAudioName(f.name);
                  e.target.value = '';
                }}
              />
              {audioName ? `Gravação: ${audioName}` : 'Abrir gravação (opcional)'}
            </label>
          </div>
        )}
      </fieldset>
      {mode === 'audio' && audioUrl && <audio ref={audio} src={audioUrl} controls className="rt-audio" />}

      {notes.length === 0 ? (
        <p className="hint">Esta voz não tem notas no trecho {section.name}.</p>
      ) : phase === 'idle' ? (
        <button className="btn btn-primary big" onClick={start}>
          Começar a marcar {notes.length} notas de {section.name}
        </button>
      ) : phase === 'review' ? (
        <div className="rt-review">
          <p>
            <b>
              {bars} compasso{bars === 1 ? '' : 's'} de {meterLabel(meter)}
            </b>
            {result.pickup ? `, com anacruse de ${beatsText(result.pickup)}` : ''}. Ouça antes de aplicar.
          </p>
          <div className="row">
            <button className="btn btn-secondary" onClick={listen}>
              Ouvir o resultado
            </button>
            <button className="btn btn-primary" onClick={apply}>
              Aplicar em {section.name}
            </button>
            <button className="btn btn-ghost" onClick={start}>
              Refazer
            </button>
            <button className="btn btn-ghost" onClick={cancel}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            ref={pad}
            type="button"
            className={`tap-pad${held ? ' on' : ''}`}
            {...padHandlers}
            onContextMenu={(e) => e.preventDefault()}
            disabled={done && phase !== 'calib'}
          >
            {padLabel}
          </button>
          {phase === 'tapping' && (
            <div className="tap-strip" aria-label="Notas do trecho">
              {notes.map((n, i) => (
                <span key={n.id} className={i < taps.length ? 'did' : i === taps.length ? 'cur' : ''}>
                  {n.fingering ? <Digit f={n.fingering} small /> : '?'}
                </span>
              ))}
            </div>
          )}
          <div className="row">
            {phase === 'tapping' && (
              <button className="btn btn-secondary" onClick={() => setTaps((t) => t.slice(0, -1))} disabled={!taps.length}>
                Voltar uma
              </button>
            )}
            {phase === 'tapping' && (
              <button className="btn btn-secondary" onClick={start}>
                Recomeçar
              </button>
            )}
            {phase === 'tapping' && taps.length > 0 && (
              <button className="btn btn-secondary" onClick={() => (stopAll(), setPhase('review'))}>
                Parar aqui ({taps.length} de {notes.length})
              </button>
            )}
            <button className="btn btn-ghost" onClick={cancel}>
              Cancelar
            </button>
          </div>
          {phase === 'tapping' && taps.length > 0 && !done && <p className="hint">Parar antes do fim muda só as notas marcadas; as outras seguem depois delas.</p>}
        </>
      )}
    </section>
  );
}

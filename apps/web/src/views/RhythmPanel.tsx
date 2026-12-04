import { applyRhythm, cellAt, meterLabel, quantizeTaps, resolveBars, sectionNotes, type Arrangement, type Meter, type Tap, type Voice } from '@pbtab/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { previewNotes } from '../audio';
import { Digit, Field, METERS, parseMeter } from '../ui';

type Commit = (a: Arrangement | (() => Arrangement)) => void;

const PICKUPS = [
  { ticks: 0, label: 'Sem anacruse (começa no 1)' },
  { ticks: 240, label: 'Anacruse de ½ tempo' },
  { ticks: 480, label: 'Anacruse de 1 tempo' },
  { ticks: 720, label: 'Anacruse de 1 tempo e ½' },
  { ticks: 960, label: 'Anacruse de 2 tempos' },
];

/**
 * Ritmo por toque: toca a gravação, a pessoa aperta a barra de espaço (ou o botão)
 * a cada nota e segura enquanto a nota dura. O app encaixa na grade do andamento.
 */
export function RhythmPanel({ song, voice, commit }: { song: Arrangement; voice: Voice; commit: Commit }) {
  const pendingHere = (song.rhythmPending ?? []).filter((p) => p.voiceId === voice.id).map((p) => p.sectionId);
  const [sectionId, setSectionId] = useState(() => pendingHere[0] ?? song.sections[0]!.id);
  const section = song.sections.find((s) => s.id === sectionId) ?? song.sections[0]!;
  const resolved = useMemo(() => resolveBars(song), [song]);
  const firstBar = resolved.get(section.bars[0]!.id);
  // corpo e casas, na ordem do papel
  const notes = useMemo(() => sectionNotes(section, voice), [section, voice]);

  const [bpm, setBpm] = useState(() => Math.round(firstBar?.tempoBpm ?? song.tempoBpm));
  const [meter, setMeter] = useState<Meter>(() => firstBar?.meter ?? song.meter);
  const [grid, setGrid] = useState(240);
  const [pickup, setPickup] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState('');
  const [rate, setRate] = useState(1);
  const [sound, setSound] = useState(true);
  const audio = useRef<HTMLAudioElement>(null);
  const [armed, setArmed] = useState(false);
  const [taps, setTaps] = useState<Tap[]>([]);
  const down = useRef<number | null>(null);
  const [held, setHeld] = useState(false);
  const pulse = useRef<number[]>([]);
  const [pulseInfo, setPulseInfo] = useState('');

  useEffect(() => () => void (audioUrl && URL.revokeObjectURL(audioUrl)), [audioUrl]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate, audioUrl]);

  const now = () => (audio.current && audioUrl && !audio.current.paused ? audio.current.currentTime : performance.now() / 1000);
  const done = taps.length >= notes.length && notes.length > 0;

  const press = () => {
    if (!armed || done || down.current !== null) return;
    down.current = now();
    setHeld(true);
    const n = notes[taps.length];
    const cell = n?.fingering ? cellAt(n.fingering, voice.instrument) : undefined;
    if (sound && n) previewNotes(voice.instrument, [{ midi: cell?.concert ?? n.pitch, t: 0, d: 0.25 }]);
  };
  const release = () => {
    if (down.current === null) return;
    const d = down.current;
    down.current = null;
    setHeld(false);
    setTaps((t) => [...t, { down: d, up: Math.max(d + 0.02, now()) }]);
  };

  useEffect(() => {
    if (!armed) return;
    const kd = (e: KeyboardEvent) => {
      if (e.key !== ' ' || (e.target as HTMLElement).closest('input, select, textarea')) return;
      e.preventDefault();
      if (!e.repeat) press();
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      e.preventDefault();
      release();
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  });

  const result = useMemo(() => (taps.length ? quantizeTaps(taps, { bpm, grid, firstAt: 0 }) : []), [taps, bpm, grid]);
  const barLen = (meter.beats * 1920) / meter.unit;
  const total = result.length ? result.at(-1)!.start + result.at(-1)!.dur : 0;
  const bars = Math.ceil(Math.max(0, total - pickup) / barLen) + (pickup ? 1 : 0);

  const start = () => {
    setTaps([]);
    setArmed(true);
    if (audio.current && audioUrl) void audio.current.play();
  };
  const apply = () => {
    commit(() => applyRhythm(song, voice.id, section.id, result, { meter, bpm, pickup }));
    setArmed(false);
    setTaps([]);
    audio.current?.pause();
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

  const nextNote = notes[taps.length];
  return (
    <section className="panel rhythm">
      <h2>Ritmo por toque</h2>
      <p className="hint">
        Escolha o trecho, abra a gravação e aperte <b>espaço</b> (ou o botão grande) a cada nota, <b>segurando</b> enquanto ela dura. O app encaixa no andamento e na grade. Tudo dá para desfazer (Ctrl+Z).
      </p>
      {section.endings?.length ? <p className="hint">{section.name} tem 1ª e 2ª casa: marque o trecho, depois a 1ª casa e depois a 2ª, em seguida, como estão escritas.</p> : null}
      {pendingHere.length > 0 && <p className="warn">Ritmo provisório nesta voz: {pendingHere.map((id) => song.sections.find((s) => s.id === id)?.name).join(', ')}.</p>}
      <div className="row">
        <Field label="Trecho" grow>
          <select id="rt-section" value={section.id} onChange={(e) => (setSectionId(e.target.value), setTaps([]), setArmed(false))}>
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
        <button onClick={tapPulse} title="Bata no ritmo do pé, 4 vezes ou mais">
          Bater o pulso {pulseInfo && `· ${pulseInfo}`}
        </button>
      </div>
      <div className="row">
        <Field label="Menor figura">
          <select id="rt-grid" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
            <option value={240}>Colcheia</option>
            <option value={120}>Semicolcheia</option>
          </select>
        </Field>
        <Field label="Começo" grow>
          <select id="rt-pickup" value={pickup} onChange={(e) => setPickup(Number(e.target.value))}>
            {PICKUPS.filter((p) => p.ticks < barLen).map((p) => (
              <option key={p.ticks} value={p.ticks}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <label className="check">
          <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Soar a nota no toque
        </label>
      </div>
      <div className="row">
        <label className="file">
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
        {audioUrl && (
          <Field label="Velocidade">
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
              {[0.5, 0.6, 0.75, 0.85, 1].map((r) => (
                <option key={r} value={r}>
                  {Math.round(r * 100)}%
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {audioUrl && <audio ref={audio} src={audioUrl} controls className="rt-audio" />}

      {notes.length === 0 ? (
        <p className="hint">Esta voz não tem notas no trecho {section.name}.</p>
      ) : !armed ? (
        <button className="primary big" onClick={start}>
          ● Começar a marcar {notes.length} notas de {section.name}
        </button>
      ) : (
        <>
          <button
            className={`tap-pad${held ? ' on' : ''}`}
            onPointerDown={(e) => (e.preventDefault(), press())}
            onPointerUp={release}
            onPointerLeave={release}
            disabled={done}
          >
            {done ? (
              'Pronto!'
            ) : (
              <>
                <span className="tap-next">{nextNote?.fingering ? <Digit f={nextNote.fingering} /> : '•'}</span>
                <small>
                  nota {taps.length + 1} de {notes.length} · espaço ou toque aqui
                </small>
              </>
            )}
          </button>
          <div className="tap-strip" aria-label="Notas do trecho">
            {notes.map((n, i) => (
              <span key={n.id} className={i < taps.length ? 'did' : i === taps.length ? 'cur' : ''}>
                {n.fingering ? <Digit f={n.fingering} small /> : '?'}
              </span>
            ))}
          </div>
          <div className="row">
            <button onClick={() => setTaps((t) => t.slice(0, -1))} disabled={!taps.length}>
              ↶ Voltar uma
            </button>
            <button onClick={() => (setTaps([]), audio.current && (audio.current.currentTime = Math.max(0, audio.current.currentTime - 5)))}>Recomeçar</button>
            <button onClick={() => (setArmed(false), setTaps([]), audio.current?.pause())}>Cancelar</button>
            {taps.length > 0 && (
              <button className="primary" onClick={apply}>
                Aplicar {done ? '' : `(${taps.length} de ${notes.length})`} · {bars} compasso{bars === 1 ? '' : 's'} de {meterLabel(meter)}
              </button>
            )}
          </div>
          {taps.length > 0 && !done && <p className="hint">Aplicar antes do fim muda só as notas marcadas; as outras ficam como estavam.</p>}
        </>
      )}
    </section>
  );
}

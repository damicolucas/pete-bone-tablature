import { LYRE_CARD, renderCardSvg } from '@pbtab/card';
import {
  addEndings,
  addSection,
  addVoice,
  allBars,
  cellAt,
  cellsFor,
  clearLines,
  deleteBar,
  deleteNote,
  deleteSection,
  deleteVoice,
  duplicateBar,
  findBar,
  insertBars,
  layoutCard,
  meterLabel,
  moveSection,
  nextBarId,
  noteName,
  prevBarId,
  putNote,
  removeEndings,
  resolveBars,
  setForm,
  setLinePitch,
  setMeterFrom,
  setPickup,
  setTempoFrom,
  toFingering,
  updateInfo,
  maxEmbouchure,
  defaultCount,
  entryPoint,
  parseCount,
  updateNote,
  updateSection,
  updateVoice,
  validateBars,
  type Arrangement,
  type Bar,
  type Embouchure,
  type Fingering,
  type Instrument,
  type NoteEvent,
  type Position,
} from '@pbtab/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmButton, CountBubble, Digit, DURATIONS, Field, METERS, parseMeter, Icon, Switch } from '../ui';
import { usePlayer } from '../usePlayer';
import { RhythmPanel } from './RhythmPanel';

type Panel = 'notes' | 'rhythm' | 'bars' | 'sections' | 'voices' | 'info';
interface Cursor {
  barId: string;
  tick: number;
}

const POSITIONS: Position[] = [1, 2, 3, 4, 5, 6, 7];
const embsFor = (i: Instrument): Embouchure[] => (Array.from({ length: maxEmbouchure(i) }, (_, k) => k + 1) as Embouchure[]);
/** Nome da nota escrita na tabela (sem oitava), como o grupo conhece. */
const tableName = (concert: number, instrument: Instrument) => noteName(concert + (instrument === 'trombone' ? 12 : 2)).replace(/\d+$/, '');

export function EditorView({ song, onChange, startPanel }: { song: Arrangement; onChange: (a: Arrangement) => void; startPanel?: 'rhythm' }) {
  const [past, setPast] = useState<Arrangement[]>([]);
  const [future, setFuture] = useState<Arrangement[]>([]);
  const [voiceId, setVoiceId] = useState(song.voices[0]!.id);
  const voice = song.voices.find((v) => v.id === voiceId) ?? song.voices[0]!;
  const [cursor, setCursor] = useState<Cursor>({ barId: allBars(song)[0]!.id, tick: 0 });
  const [selected, setSelected] = useState<string | null>(null);
  const [dur, setDur] = useState(240);
  const [pos, setPos] = useState<Position | null>(null);
  const [line, setLine] = useState(1);
  const [fine, setFine] = useState(false);
  const [panel, setPanel] = useState<Panel>(startPanel ?? 'notes');
  const [preview, setPreview] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const { playing, play, stop, count } = usePlayer(gridRef);

  const resolved = useMemo(() => resolveBars(song), [song]);
  const fingerings = useMemo(() => toFingering(song, voice), [song, voice]);
  const issues = useMemo(() => validateBars(song), [song]);
  const sub = fine ? 120 : 240;

  // cursor sempre num compasso que existe
  useEffect(() => {
    if (!resolved.has(cursor.barId)) setCursor({ barId: allBars(song)[0]!.id, tick: 0 });
  }, [resolved, cursor.barId, song]);

  const commit = useCallback(
    (next: Arrangement | (() => Arrangement)) => {
      try {
        const a = typeof next === 'function' ? next() : next;
        setPast((p) => [...p.slice(-99), song]);
        setFuture([]);
        setError(null);
        onChange(a);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [song, onChange],
  );
  const undo = useCallback(() => {
    const prev = past.at(-1);
    if (!prev) return;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [song, ...f]);
    onChange(prev);
  }, [past, song, onChange]);
  const redo = useCallback(() => {
    const next = future[0];
    if (!next) return;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, song]);
    onChange(next);
  }, [future, song, onChange]);

  const selectedNote = voice.notes.find((n) => n.id === selected) ?? null;
  const curBar = resolved.get(cursor.barId);
  const curRef = findBar(song, cursor.barId);

  /** Anda o cursor `ticks` para frente, passando de compasso quando precisa. */
  const advance = useCallback(
    (from: Cursor, ticks: number): Cursor => {
      let { barId, tick } = from;
      tick += ticks;
      while (tick >= (resolved.get(barId)?.length ?? Infinity)) {
        const len = resolved.get(barId)!.length;
        const nx = nextBarId(song, barId);
        if (!nx) return { barId, tick: Math.max(0, len - sub) };
        tick -= len;
        barId = nx;
      }
      while (tick < 0) {
        const pv = prevBarId(song, barId);
        if (!pv) return { barId, tick: 0 };
        barId = pv;
        tick += resolved.get(barId)!.length;
      }
      return { barId, tick };
    },
    [resolved, song, sub],
  );

  /** Escreve (ou altera) com posição + embocadura. */
  const applyFingering = (f: Fingering) => {
    const cell = cellAt(f, voice.instrument);
    if (!cell) return;
    setPos(null);
    if (selectedNote) {
      if (line > 1) commit(() => setLinePitch(song, voice.id, selectedNote.id, line, cell.concert));
      else commit(() => updateNote(song, voice.id, selectedNote.id, { pitch: cell.concert, fingering: f }));
      return;
    }
    const r = putNote(song, { voiceId: voice.id, barId: cursor.barId, start: cursor.tick, dur, pitch: cell.concert, fingering: f });
    commit(r.arr);
    setCursor(advance(cursor, dur));
  };

  const rest = () => {
    if (selectedNote) {
      commit(() => deleteNote(song, voice.id, selectedNote.id));
      setSelected(null);
      return;
    }
    setCursor(advance(cursor, dur));
  };

  const chooseDur = (t: number) => {
    setDur(t);
    if (selectedNote) commit(() => updateNote(song, voice.id, selectedNote.id, { dur: t }));
  };

  const clickSlot = (barId: string, tick: number) => {
    setCursor({ barId, tick });
    const hit = voice.notes.find((n) => n.bar === barId && n.start <= tick && tick < n.start + Math.max(n.dur, 1) && n.start + n.dur > tick);
    setSelected(hit && hit.start === tick ? hit.id : null);
    setPos(null);
  };

  // teclado: 1–7 posição, depois 1–5 prateleira (1–6 no trompete); q w e r t durações; espaço = pausa; setas; apagar; desfazer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, select, textarea, [contenteditable]') || panel === 'rhythm') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
      if ((e.ctrlKey || e.metaKey) && k === 'y') return e.preventDefault(), redo();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[1-7]$/.test(k) && pos === null) return e.preventDefault(), setPos(Number(k) as Position);
      if (/^[1-6]$/.test(k) && pos !== null && Number(k) <= maxEmbouchure(voice.instrument)) return e.preventDefault(), applyFingering({ position: pos, embouchure: Number(k) as Embouchure });
      const d = DURATIONS.find((x) => x.key === k);
      if (d) return e.preventDefault(), chooseDur(d.ticks);
      if (k === '.') return e.preventDefault(), chooseDur(dur % 3 === 0 && [720, 1440].includes(dur) ? (dur * 2) / 3 : Math.round(dur * 1.5));
      if (k === ' ') return e.preventDefault(), rest();
      if (k === 'escape') return setPos(null), setSelected(null);
      if (k === 'arrowright' || k === 'arrowleft') {
        e.preventDefault();
        setSelected(null);
        return setCursor(advance(cursor, k === 'arrowright' ? sub : -sub));
      }
      if (k === 'backspace' || k === 'delete') {
        e.preventDefault();
        const target = selectedNote ?? [...voice.notes].filter((n) => n.bar === cursor.barId && n.start < cursor.tick).sort((a, b) => b.start - a.start)[0];
        if (target) {
          commit(() => deleteNote(song, voice.id, target.id));
          setCursor({ barId: target.bar, tick: target.start });
          setSelected(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const previewSvg = useMemo(() => (preview ? renderCardSvg(layoutCard(song, voice.id), LYRE_CARD).svg : ''), [preview, song, voice.id]);
  const sectionOf = (barId: string) => resolved.get(barId)?.sectionId;
  const isSectionStart = curRef ? curRef.list === curRef.section.bars && curRef.index === 0 : false;

  return (
    <div className="editor">
      <CountBubble word={count} />
      <div className="ed-top row">
        <Field label="Voz" grow>
          <select id="ed-voice" value={voice.id} onChange={(e) => (setVoiceId(e.target.value), setSelected(null))}>
            {song.voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name.toLowerCase().includes(v.instrument) ? v.name : `${v.name} (${v.instrument})`}
              </option>
            ))}
          </select>
        </Field>
        <div className="ed-history">
          <button className="btn-icon" onClick={undo} disabled={!past.length} aria-label="Desfazer" title="Desfazer (Ctrl+Z)">
            <Icon name="undo" />
          </button>
          <button className="btn-icon" onClick={redo} disabled={!future.length} aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)">
            <Icon name="redo" />
          </button>
        </div>
        <button className={playing ? 'btn btn-secondary' : 'btn btn-primary'} onClick={() => (playing ? stop() : play(song, voice, { tempoPct: 100, metronome: true, line }))}>
          {playing ? <><Icon name="stop" /> Parar</> : <><Icon name="play" /> Ouvir</>}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {issues.length > 0 && (
        <details className="ed-issues">
          <summary>{issues.length} ponto(s) para conferir</summary>
          <ul className="issues">
            {issues.map((i, k) => (
              <li key={k} className={i.severity}>
                <button className="link" onClick={() => i.barId && (setCursor({ barId: i.barId, tick: 0 }), setSelected(i.noteId ?? null))}>
                  {i.message}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="ed-grid" ref={gridRef} style={{ ['--sub' as string]: sub }}>
        {song.sections.map((s) => (
          <section key={s.id} className="ed-sec">
            <h3>
              <span className="sec-box">{s.name}</span>
              {s.cue && <em className="hint">“{s.cue}”</em>}
            </h3>
            <div className="ed-bars">
              {s.bars.map((b) => (
                <BarBox key={b.id} bar={b} />
              ))}
              {(s.endings ?? []).map((e) => (
                <div key={e.number} className="ed-ending">
                  <span className="end-tag">{e.number}ª</span>
                  {e.bars.map((b) => (
                    <BarBox key={b.id} bar={b} />
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <nav className="ed-tabs" aria-label="Painel">
        {(
          [
            ['notes', 'Notas'],
            ['rhythm', 'Ritmo por toque'],
            ['bars', 'Compasso'],
            ['sections', 'Seções e forma'],
            ['voices', 'Vozes'],
            ['info', 'Dados'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-current={panel === id ? 'true' : undefined} className={panel === id ? 'on' : ''} onClick={() => setPanel(id)}>
            {label}
          </button>
        ))}
      </nav>

      {panel === 'notes' && (
        <section className="palette" aria-label="Escrever notas">
          <p className="hint">
            {curBar ? `${curBar.label} · tempo ${(cursor.tick / 480 + 1).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}` : ''}
            {selectedNote ? ` · nota selecionada: ${tableName(selectedNote.pitch, voice.instrument)}` : ' · toque numa casa da grade para posicionar'}
          </p>
          <div className="pal-row durs" role="group" aria-label="Duração em tempos">
            {DURATIONS.map((d) => (
              <button key={d.ticks} className={dur === d.ticks ? 'on' : ''} onClick={() => chooseDur(d.ticks)} title={`${d.name}${d.key ? ` (tecla ${d.key.toUpperCase()})` : ''}`} aria-label={d.name}>
                <b>{d.short}</b>
                <small>{d.abbr}</small>
              </button>
            ))}
          </div>
          <div className="pal-row poss" role="group" aria-label="Posição">
            {POSITIONS.map((p) => (
              <button key={p} className={`pos ${pos === p ? 'on' : ''}`} onClick={() => setPos(pos === p ? null : p)}>
                {p}
              </button>
            ))}
          </div>
          {pos !== null && (
            <div className="pal-row embs" role="group" aria-label="Prateleira">
              {embsFor(voice.instrument).map((e) => {
                const c = cellAt({ position: pos, embouchure: e }, voice.instrument);
                return (
                  <button key={e} disabled={!c} onClick={() => applyFingering({ position: pos, embouchure: e })} className={c?.alt ? 'alt' : ''} title={c?.alt ? 'Posição alternativa (cinza na tabela)' : undefined}>
                    <Digit f={{ position: pos, embouchure: e }} />
                    <small>{c ? tableName(c.concert, voice.instrument) : '—'}</small>
                  </button>
                );
              })}
            </div>
          )}
          <div className="row">
            <button className="btn btn-secondary" onClick={rest}>{selectedNote ? 'Apagar nota' : 'Pausa (avança)'}</button>
            {pos !== null && (
              <button className="btn btn-ghost" onClick={() => setPos(null)}>
                Cancelar posição
              </button>
            )}
          </div>
          <details className="more">
            <summary>Mais opções</summary>
          <div className="row">
            <Switch id="ed-fine" checked={fine} onChange={setFine} label="Grade fina (semicolcheia)" />
            <Field label="Escrevendo na">
              <select id="ed-line" value={line} onChange={(e) => setLine(Number(e.target.value))}>
                <option value={1}>1ª linha</option>
                <option value={2}>2ª linha (a/b)</option>
              </select>
            </Field>
            {selectedNote?.alternatives && (
              <button className="btn btn-secondary" onClick={() => commit(() => clearLines(song, voice.id, selectedNote.id))}>
                Tirar linhas a/b desta seção
              </button>
            )}
          </div>
          {line > 1 && <p className="hint">2ª linha: selecione uma nota e escolha posição + prateleira. A seção inteira ganha a 2ª linha (igual à 1ª onde você não mudar).</p>}
          <p className="hint">Teclado: 1–7 posição, depois 1–5 prateleira (1–6 no trompete) · Q W E R T durações · . pontua · espaço = pausa · ← → anda · Apagar · Ctrl+Z.</p>
          </details>
        </section>
      )}

      {panel === 'bars' && curBar && curRef && (
        <section className="panel">
          <h2>
            Compasso {curBar.label} · {meterLabel(curBar.meter)} · {Math.round(curBar.tempoBpm)} bpm
          </h2>
          <div className="row">
            <button className="btn btn-secondary" onClick={() => commit(() => insertBars(song, cursor.barId).arr)}>
              Inserir compasso depois
            </button>
            <button className="btn btn-secondary" onClick={() => commit(() => duplicateBar(song, cursor.barId).arr)}>
              Duplicar
            </button>
            <ConfirmButton label="Apagar compasso" confirm="Apagar o compasso e as notas dele?" danger onConfirm={() => commit(() => deleteBar(song, cursor.barId))} />
          </div>
          <div className="fields">
            <Field label="Fórmula a partir daqui">
              <select id="ed-meter" value={meterLabel(curBar.meter)} onChange={(e) => commit(() => setMeterFrom(song, cursor.barId, parseMeter(e.target.value)))}>
                {[...new Set([meterLabel(curBar.meter), ...METERS])].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Andamento a partir daqui (bpm)">
              <input
                id="ed-tempo"
                type="number"
                min={30}
                max={260}
                defaultValue={Math.round(curBar.tempoBpm)}
                key={cursor.barId + curBar.tempoBpm}
                onBlur={(e) => Number(e.target.value) !== Math.round(curBar.tempoBpm) && commit(() => setTempoFrom(song, cursor.barId, Number(e.target.value)))}
              />
            </Field>
            {isSectionStart && (
              <Field label="Anacruse (compasso incompleto)">
                <select
                  id="ed-pickup"
                  value={curBar.bar.pickup ? String(curBar.length) : ''}
                  onChange={(e) => commit(() => setPickup(song, cursor.barId, e.target.value ? Number(e.target.value) : null))}
                >
                  <option value="">Não</option>
                  {[240, 480, 720, 960].filter((t) => t < (curBar.bar.pickup ? Infinity : curBar.length)).map((t) => (
                    <option key={t} value={t}>
                      {DURATIONS.find((d) => d.ticks === t)?.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        </section>
      )}

      {panel === 'sections' && <SectionsPanel song={song} commit={commit} onGo={(barId) => setCursor({ barId, tick: 0 })} current={sectionOf(cursor.barId)} />}
      {panel === 'voices' && <VoicesPanel song={song} commit={commit} onSelect={setVoiceId} />}
      {panel === 'info' && <InfoPanel song={song} commit={commit} />}
      {panel === 'rhythm' && <RhythmPanel song={song} voice={voice} commit={commit} />}

      <section className="stage">
        <Switch id="ed-preview" checked={preview} onChange={setPreview} label="Mostrar o cartão" />
        {preview && <div className="card small" dangerouslySetInnerHTML={{ __html: previewSvg }} />}
      </section>
    </div>
  );

  function BarBox({ bar }: { bar: Bar }) {
    const r = resolved.get(bar.id);
    if (!r) return null;
    const slots = Math.max(1, Math.round(r.length / sub));
    const notes = voice.notes.filter((n) => n.bar === bar.id);
    const isCur = cursor.barId === bar.id;
    return (
      <div className={`ed-bar${isCur ? ' cur' : ''}${bar.pickup ? ' pickup' : ''}`} style={{ flexGrow: slots, flexBasis: slots * 28, minWidth: slots * 22, maxWidth: slots * 46, ['--slots' as string]: slots }}>
        <span className="bar-no">
          {r.number || 'anac.'}
          {r.meterChanged ? ` · ${meterLabel(r.meter)}` : ''}
        </span>
        <div className="slots" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}>
          {Array.from({ length: slots }, (_, i) => {
            const t = i * sub;
            const beat = t % 480 === 0;
            return (
              <button
                key={i}
                className={`slot${beat ? ' beat' : ''}${isCur && cursor.tick === t ? ' here' : ''}`}
                aria-label={`${r.label}, ${t / 480 + 1}º tempo`}
                onClick={() => clickSlot(bar.id, t)}
              />
            );
          })}
          {notes.map((n) => (
            <NoteChip key={n.id} n={n} barLen={r.length} />
          ))}
        </div>
      </div>
    );
  }

  function NoteChip({ n, barLen }: { n: NoteEvent; barLen: number }) {
    const f = fingerings.get(n.id)?.cell ?? null;
    // célula da 2ª linha: a mais perto da principal, evitando as cinzas (como no cartão)
    const alts = (n.alternatives ?? []).map((p) => cellsFor(p, voice.instrument).sort((x, y) => Number(x.alt) - Number(y.alt) || Math.abs(x.position - (f?.position ?? 0)) - Math.abs(y.position - (f?.position ?? 0)))[0] ?? null);
    const left = (n.start / barLen) * 100;
    const width = (Math.min(n.dur, barLen - n.start) / barLen) * 100;
    return (
      <button
        data-note={n.id}
        className={`chip${selected === n.id ? ' sel' : ''}${n.start + n.dur > barLen ? ' cont' : ''}`}
        style={{ left: `${left}%`, width: `${width}%` }}
        onClick={(e) => {
          e.stopPropagation();
          setCursor({ barId: n.bar, tick: n.start });
          setSelected(n.id);
          setPos(null);
        }}
        aria-label={`Nota ${tableName(n.pitch, voice.instrument)}`}
      >
        <Digit f={f} small />
        {alts.map((a, i) => (
          <span key={i}>
            /<Digit f={a} small />
          </span>
        ))}
      </button>
    );
  }
}

/* ---------------- seções e forma ---------------- */

function SectionsPanel({ song, commit, onGo, current }: { song: Arrangement; commit: (a: Arrangement | (() => Arrangement)) => void; onGo: (barId: string) => void; current?: string }) {
  const [add, setAdd] = useState(song.sections[0]!.id);
  const nextLetter = String.fromCharCode(65 + song.sections.length);
  const names = new Map(song.sections.map((s) => [s.id, s.name]));
  return (
    <section className="panel">
      <h2>Seções</h2>
      {song.sections.map((s, i) => (
        <div key={s.id} className={`sec-row${current === s.id ? ' cur' : ''}`}>
          <div className="sec-head">
            <span className="sec-box">{s.name}</span>
            <span className="hint">
              {s.bars.length} compasso{s.bars.length === 1 ? '' : 's'}
              {s.endings ? ' + casas' : ''}
            </span>
            <span className="grow-space" />
            <button className="btn-icon" onClick={() => onGo(s.bars[0]!.id)} aria-label={`Ir para ${s.name}`} title="Ir para a seção">
              <Icon name="target" />
            </button>
            <button className="btn-icon" disabled={i === 0} onClick={() => commit(() => moveSection(song, s.id, -1))} aria-label="Subir">
              <Icon name="up" />
            </button>
            <button className="btn-icon" disabled={i === song.sections.length - 1} onClick={() => commit(() => moveSection(song, s.id, 1))} aria-label="Descer">
              <Icon name="down" />
            </button>
          </div>
          <div className="fields">
          <Field label="Nome">
            <input defaultValue={s.name} key={s.name} onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && commit(() => updateSection(song, s.id, { name: e.target.value.trim() }))} />
          </Field>
          <Field label="Frase da letra (fim da seção)" grow>
            <input defaultValue={s.cue ?? ''} key={s.cue ?? ''} placeholder="Ex.: Chegou a turma do funil…" onBlur={(e) => e.target.value !== (s.cue ?? '') && commit(() => updateSection(song, s.id, { cue: e.target.value.trim() }))} />
          </Field>
          </div>
          <div className="row">
            {s.endings ? (
              <button className="btn btn-secondary" onClick={() => commit(() => removeEndings(song, s.id))}>
                Tirar casas
              </button>
            ) : (
              <button className="btn btn-secondary" onClick={() => commit(() => addEndings(song, s.id, 1))} title="O último compasso vira 1ª casa e uma cópia dele vira a 2ª">
                Criar 1ª/2ª casa
              </button>
            )}
            <ConfirmButton label="Apagar" confirm={`Apagar a seção ${s.name} e as notas dela?`} danger onConfirm={() => commit(() => deleteSection(song, s.id))} />
          </div>
        </div>
      ))}
      <div className="row">
        <button className="btn btn-secondary" onClick={() => commit(() => addSection(song, nextLetter).arr)}>
          <Icon name="plus" /> Nova seção {nextLetter}
        </button>
      </div>

      <h2>Forma (ordem em que se toca)</h2>
      <ol className="form-list">
        {song.form.map((id, i) => (
          <li key={i}>
            <span className="sec-box">{names.get(id)}</span>
            <button className="btn-icon sm" disabled={i === 0} aria-label="Antes" onClick={() => commit(() => setForm(song, swap(song.form, i, i - 1)))}>
              <Icon name="back" size={16} />
            </button>
            <button className="btn-icon sm" disabled={i === song.form.length - 1} aria-label="Depois" onClick={() => commit(() => setForm(song, swap(song.form, i, i + 1)))}>
              <Icon name="fwd" size={16} />
            </button>
            <button className="btn-icon sm" disabled={song.form.length === 1} aria-label="Tirar da forma" onClick={() => commit(() => setForm(song, song.form.filter((_, k) => k !== i)))}>
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ol>
      <div className="row">
        <select className="form-add" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Seção para acrescentar">
          {song.sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button className="btn btn-secondary" onClick={() => commit(() => setForm(song, [...song.form, add]))}>
          Pôr no fim da forma
        </button>
      </div>
      <p className="hint">Com casas, a seção aparece duas vezes seguidas na forma: a 1ª vez toca a 1ª casa, a 2ª vez toca a 2ª.</p>
    </section>
  );
}
const swap = (xs: string[], i: number, j: number) => {
  const a = [...xs];
  [a[i], a[j]] = [a[j]!, a[i]!];
  return a;
};

/* ---------------- vozes ---------------- */

function VoicesPanel({ song, commit, onSelect }: { song: Arrangement; commit: (a: Arrangement | (() => Arrangement)) => void; onSelect: (id: string) => void }) {
  const [name, setName] = useState('');
  const [inst, setInst] = useState<Instrument>('trombone');
  return (
    <section className="panel">
      <h2>Vozes</h2>
      {song.voices.map((v) => (
        <div key={v.id} className="sub-card">
          <div className="fields">
          <Field label="Nome" grow>
            <input defaultValue={v.name} key={v.name} onBlur={(e) => e.target.value.trim() && e.target.value !== v.name && commit(() => updateVoice(song, v.id, { name: e.target.value.trim() }))} />
          </Field>
          <Field label="Instrumento">
            <select value={v.instrument} onChange={(e) => commit(() => updateVoice(song, v.id, { instrument: e.target.value as Instrument }))}>
              <option value="trompete">Trompete</option>
              <option value="trombone">Trombone</option>
            </select>
          </Field>
          </div>
          <div className="row center">
            <span className="hint grow-space">{v.notes.length} notas</span>
            <ConfirmButton label="Apagar voz" confirm={`Apagar a voz ${v.name}?`} danger onConfirm={() => commit(() => deleteVoice(song, v.id))} />
          </div>
        </div>
      ))}
      <div className="sub-card">
        <div className="fields">
        <Field label="Nova voz" grow>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Trompete 2 (harmonia)" />
        </Field>
        <Field label="Instrumento">
          <select value={inst} onChange={(e) => setInst(e.target.value as Instrument)}>
            <option value="trompete">Trompete</option>
            <option value="trombone">Trombone</option>
          </select>
        </Field>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => {
            const r = addVoice(song, name.trim() || (inst === 'trombone' ? 'Trombone 2' : 'Trompete 2'), inst);
            commit(r.arr);
            onSelect(r.id);
            setName('');
          }}
        >
          <Icon name="plus" /> Adicionar voz
        </button>
      </div>
      <p className="hint">Cada voz vira um cartão próprio, com a mesma numeração de compassos das outras.</p>
    </section>
  );
}

/* ---------------- dados da música ---------------- */

function InfoPanel({ song, commit }: { song: Arrangement; commit: (a: Arrangement | (() => Arrangement)) => void }) {
  const field = (key: 'title' | 'ensemble' | 'arranger' | 'artist' | 'entry', label: string, placeholder = '') => (
    <Field label={label} grow>
      <input
        defaultValue={(song[key] as string | undefined) ?? ''}
        key={(song[key] as string | undefined) ?? ''}
        placeholder={placeholder}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v === ((song[key] as string | undefined) ?? '')) return;
          if (key === 'title' && !v) return;
          commit(() => updateInfo(song, { [key]: v }));
        }}
      />
    </Field>
  );
  return (
    <section className="panel">
      <h2>Dados da música</h2>
      <div className="fields">{field('title', 'Título')}</div>
      <div className="fields">
        {field('ensemble', 'Fanfarra', 'Bocas Malditas')}
        {field('arranger', 'Arranjo')}
      </div>
      <div className="fields">
        {field('artist', 'Artista original')}
        <Field label="Versão">
          <input type="number" min={1} defaultValue={song.version} key={song.version} onBlur={(e) => Number(e.target.value) !== song.version && commit(() => updateInfo(song, { version: Math.max(1, Number(e.target.value)) }))} />
        </Field>
      </div>
      <h2>Entrada</h2>
      <div className="fields">
        {field('entry', 'No cartão (Ent:)', 'Ex.: 3/4 - 5')}
        <Field label="Contagem da regente (uma palavra por tempo)" grow>
          <input
            id="count-in"
            defaultValue={(song.countIn ?? []).join(' ')}
            key={(song.countIn ?? []).join(' ')}
            placeholder={defaultCount(song).join(' ')}
            onBlur={(e) => {
              const words = parseCount(e.target.value);
              if (words.join(' ') !== (song.countIn ?? []).join(' ')) commit(() => updateInfo(song, { countIn: words }));
            }}
          />
        </Field>
      </div>
      <p className="hint">{entryPoint(song).text} O player conta assim antes de começar. Para entrar no contratempo ou mais cedo, ajuste a anacruse no painel Compasso.</p>
    </section>
  );
}

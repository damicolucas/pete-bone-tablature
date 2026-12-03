import { A4, LYRE_CARD, renderCardSvg } from '@pbtab/card';
import { layoutCard, lineCount, splitBySections, validateBars, type Arrangement, type ImportResult } from '@pbtab/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadArrangement } from '../library';
import type { Library } from '../store';
import { CountBubble, Field } from '../ui';
import { formOptions, usePlayer } from '../usePlayer';
import { EditorView } from './EditorView';
import { StaffView } from './StaffView';

type Tab = 'card' | 'edit';
type Size = 'lyre' | 'a4';

export interface SongViewProps {
  song: Arrangement;
  startInEditor?: boolean;
  lib: Library;
  report: (ImportResult & { file: string }) | null;
  onOpen: (id: string) => void;
  onPrint: (songIds: string[], voiceName: string, size: Size, names?: boolean) => void;
  onShare: (song: Arrangement) => void;
}

export function SongView({ song, startInEditor, lib, report, onOpen, onPrint, onShare }: SongViewProps) {
  const [tab, setTab] = useState<Tab>(startInEditor ? 'edit' : 'card');
  const [voiceId, setVoiceId] = useState(song.voices[0]!.id);
  const voice = song.voices.find((v) => v.id === voiceId) ?? song.voices[0]!;
  const [line, setLine] = useState(1);
  const [tempoPct, setTempoPct] = useState(100);
  const [metronome, setMetronome] = useState(true);
  const [allVoices, setAllVoices] = useState(false);
  const [part, setPart] = useState('all');
  const [added, setAdded] = useState<string | null>(null);
  const [editPanel, setEditPanel] = useState<'rhythm' | undefined>(undefined);
  const [editKey, setEditKey] = useState(0);
  const pending = song.rhythmPending ?? [];
  const [names, setNames] = useState(() => pref('pbtab.names'));
  const [showStaff, setShowStaff] = useState(() => pref('pbtab.staff'));
  const cardRef = useRef<HTMLDivElement>(null);
  const { playing, play, stop, count } = usePlayer(cardRef);

  useEffect(() => {
    stop();
    setVoiceId((id) => (song.voices.some((v) => v.id === id) ? id : song.voices[0]!.id));
  }, [song.id, song.voices, stop]);

  const layout = useMemo(() => layoutCard(song, voice.id), [song, voice.id]);
  const lyre = useMemo(() => renderCardSvg(layout, LYRE_CARD, { names }), [layout, names]);
  const [size, setSize] = useState<Size>(() => (lyre.fits ? 'lyre' : 'a4'));
  useEffect(() => setSize(renderCardSvg(layoutCard(song, song.voices[0]!.id), LYRE_CARD).fits ? 'lyre' : 'a4'), [song.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = size === 'lyre' ? lyre : renderCardSvg(layout, A4, { names });
  const issues = useMemo(() => validateBars(song), [song]);
  const lines = lineCount(voice);
  const parts = useMemo(() => formOptions(song), [song]);
  const sec = layout.blocks.find((b) => b.kind === 'section' && b.name !== 'Intro');
  const bpm = sec && sec.kind === 'section' ? Math.round((sec.tempoBpm * tempoPct) / 100) : null;

  const start = () => play(song, voice, { tempoPct, metronome, line, formIndexes: part === 'all' ? [] : [Number(part)], voices: allVoices ? song.voices : undefined });
  const split = () => {
    stop();
    const pieces = splitBySections(song);
    lib.upsertMany(pieces);
    lib.remove(song.id);
    onOpen(pieces[0]!.id);
  };

  return (
    <div className="song">
      <CountBubble word={count} />
      <header className="song-head">
        <div>
          <h1>{song.title}</h1>
          <p className="hint">
            {[song.ensemble, song.arranger && `Arranjo: ${song.arranger}`, `v${song.version}`].filter(Boolean).join(' · ')} · {song.voices.length} voz{song.voices.length > 1 ? 'es' : ''}
          </p>
        </div>
        <nav className="tabs" aria-label="Modo">
          <button className={tab === 'card' ? 'on' : ''} onClick={() => setTab('card')}>
            Cartão
          </button>
          <button className={tab === 'edit' ? 'on' : ''} onClick={() => (stop(), setTab('edit'))}>
            Editar
          </button>
        </nav>
      </header>

      {pending.length > 0 && (
        <div className="warn-box row">
          <span className="grow">
            <b>Ritmo provisório</b> (veio do caderno, cada número vale uma colcheia):{' '}
            {pending.map((p) => `${song.sections.find((s) => s.id === p.sectionId)?.name ?? '?'} · ${song.voices.find((v) => v.id === p.voiceId)?.name ?? '?'}`).join(', ')}.
          </span>
          <button className="primary" onClick={() => (stop(), setEditPanel('rhythm'), setEditKey((k) => k + 1), setTab('edit'))}>
            Marcar o ritmo
          </button>
        </div>
      )}
      {song.remarks?.length ? (
        <details className="remarks">
          <summary>Anotações do cartão</summary>
          <ul>
            {song.remarks.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {tab === 'edit' ? (
        <EditorView key={editKey} song={song} onChange={lib.upsert} startPanel={editPanel} />
      ) : (
        <>
          <section className="player" aria-label="Tocar">
            <div className="row">
              <button id="play" className={`primary ${playing ? 'stop' : ''}`} onClick={playing ? stop : start}>
                {playing ? '■ Parar' : '▶ Tocar'}
              </button>
              <Field label="Voz" grow>
                <select id="voice" value={voice.id} onChange={(e) => (stop(), setVoiceId(e.target.value))}>
                  {song.voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Trecho" grow>
                <select id="part" value={part} onChange={(e) => setPart(e.target.value)}>
                  <option value="all">Música inteira</option>
                  {parts.map((p) => (
                    <option key={p.index} value={p.index}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="row">
              <Field label={`Andamento ${tempoPct}%${bpm ? ` · ${bpm} bpm` : ''}`} grow>
                <input id="tempo" type="range" min={50} max={100} step={5} value={tempoPct} onChange={(e) => setTempoPct(Number(e.target.value))} />
              </Field>
              <label className="check">
                <input id="metro" type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} />
                Metrônomo
              </label>
              {song.voices.length > 1 && (
                <label className="check">
                  <input id="allv" type="checkbox" checked={allVoices} onChange={(e) => setAllVoices(e.target.checked)} />
                  Todas as vozes
                </label>
              )}
              {lines > 1 && (
                <Field label="Linha a/b">
                  <select id="line" value={line} onChange={(e) => setLine(Number(e.target.value))}>
                    {Array.from({ length: lines }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}ª linha
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <p className="hint">Mudanças no andamento e no metrônomo valem a partir do próximo ▶.</p>
          </section>

          <div className="row sizes" role="group" aria-label="Tamanho">
            <button className={size === 'lyre' ? 'on' : ''} onClick={() => setSize('lyre')}>
              Cartão de lira
            </button>
            <button className={size === 'a4' ? 'on' : ''} onClick={() => setSize('a4')}>
              A4 inteiro
            </button>
            <button onClick={() => onPrint([song.id], voice.name, size, names)}>Imprimir</button>
          </div>
          <div className="row learn" role="group" aria-label="Aprender">
            <label className="check">
              <input id="names" type="checkbox" checked={names} onChange={(e) => (setNames(e.target.checked), savePref('pbtab.names', e.target.checked))} />
              Nomes das notas
            </label>
            <label className="check">
              <input id="show-staff" type="checkbox" checked={showStaff} onChange={(e) => (setShowStaff(e.target.checked), savePref('pbtab.staff', e.target.checked))} />
              Partitura junto
            </label>
          </div>
          {size === 'lyre' && !lyre.fits && <p className="warn">Não cabe legível no cartão de lira (números com menos de 2,6 mm). Use A4 inteiro ou divida em partes.</p>}

          <section className="stage" ref={cardRef}>
            <div className="card" dangerouslySetInnerHTML={{ __html: card.svg }} />
            <p className="meta">
              {size === 'a4' ? 'A4 inteiro' : `Cartão de lira ${LYRE_CARD.widthMm.toFixed(1).replace('.', ',')} × 10 cm`} · números com {card.noteMm.toFixed(1).replace('.', ',')} mm
            </p>
            {showStaff && (
              <>
                <h2 className="staff-title">
                  Partitura · {voice.name} {voice.instrument === 'trombone' ? '(clave de fá, som real)' : '(clave de sol, como o trompetista lê)'}
                </h2>
                <StaffView song={song} voiceId={voice.id} />
                {lines > 1 && <p className="hint">A partitura mostra a 1ª linha das notas a/b.</p>}
              </>
            )}
          </section>

          {report && report.arrangement.id === song.id && (
            <section className="panel">
              <h2>Partitura importada</h2>
              <p className="hint">
                {report.file}: {report.summary.bars} compassos, {report.summary.notes} notas.{' '}
                {report.summary.voices?.length ? `Vozes: ${report.summary.voices.join(', ')}.` : `${report.summary.instrument}${report.summary.writtenTransposition ? ' em Si♭ (convertido para a tabela)' : ''}.`} Seções:{' '}
                {report.summary.sections.join(', ')}.
              </p>
              {song.sections.length > 1 && (
                <div className="row">
                  <button onClick={split}>Dividir em {song.sections.length} músicas (uma por seção)</button>
                  <span className="hint">Use quando o arquivo traz várias músicas, como um medley.</span>
                </div>
              )}
              {report.issues.length === 0 ? (
                <p className="ok">Todos os compassos fecharam. Confira as notas com a partitura antes de imprimir.</p>
              ) : (
                <ul className="issues">
                  {report.issues.map((i, k) => (
                    <li key={k} className="warning">
                      {i.message}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="panel">
            <h2>Conferência</h2>
            {issues.length === 0 ? (
              <p className="ok">Tudo certo: todos os compassos fecham e as notas estão na extensão.</p>
            ) : (
              <ul className="issues">
                {issues.map((i, k) => (
                  <li key={k} className={i.severity}>
                    {i.message}
                  </li>
                ))}
              </ul>
            )}
            <div className="row">
              <button onClick={() => downloadArrangement(song)}>Exportar .pbtab.json</button>
              <button onClick={() => onShare(song)}>Copiar link para compartilhar</button>
              {lib.setlists.length > 0 && (
                <select
                  id="to-setlist"
                  aria-label="Adicionar ao repertório"
                  value=""
                  onChange={(e) => {
                    const id = e.target.value;
                    lib.setSetlists((ls) => ls.map((l) => (l.id === id ? { ...l, items: [...l.items, { arrangementId: song.id }] } : l)));
                    setAdded(lib.setlists.find((l) => l.id === id)?.name ?? null);
                  }}
                >
                  <option value="">+ Adicionar ao repertório…</option>
                  {lib.setlists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.items.some((i) => i.arrangementId === song.id) ? ' (já está)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {added && <p className="ok">Adicionada ao fim de “{added}”.</p>}
          </section>
        </>
      )}
    </div>
  );
}

function pref(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function savePref(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* sem armazenamento */
  }
}

import { LYRE_CARD, renderCardSvg } from '@pbtab/card';
import { layoutCard, lineCount, screenBarsPerLine, mainMeter, meterLabel, splitBySections, validateBars, type Arrangement, type ImportResult } from '@pbtab/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadArrangement } from '../library';
import type { Library } from '../store';
import { CountBubble, Icon, Menu, MenuItem, Segmented, Switch, useWidth } from '../ui';
import { useSun, useWakeLock } from '../sun';
import { formOptions, usePlayer } from '../usePlayer';
import { EditorView } from './EditorView';
import { StaffView } from './StaffView';

type Tab = 'card' | 'edit';

export interface SongViewProps {
  song: Arrangement;
  startInEditor?: boolean;
  lib: Library;
  report: (ImportResult & { file: string }) | null;
  onOpen: (id: string) => void;
  onShare: (song: Arrangement) => void;
  onBack: () => void;
  onToast: (msg: string) => void;
  /** Aberta de um repertório: anterior, próxima e posição. */
  nav?: SongNav;
  onGo?: (id: string) => void;
}

export interface SongNav {
  listName: string;
  index: number;
  total: number;
  prev?: Arrangement;
  next?: Arrangement;
}

type CardStyle = 'full' | 'compact';

export function SongView({ song, startInEditor, lib, report, onOpen, onShare, onBack, onToast, nav, onGo }: SongViewProps) {
  const [tab, setTab] = useState<Tab>(startInEditor ? 'edit' : 'card');
  // a voz do instrumento que a pessoa escolheu por último (trocar de música não volta para o trompete)
  const [voiceId, setVoiceId] = useState(() => (song.voices.find((v) => v.instrument === prefStr('pbtab.instrument')) ?? song.voices[0]!).id);
  const [sun, setSun] = useSun();
  useWakeLock(tab === 'card');
  // tela cheia: só o cartão (ou a partitura) e os controles de tocar
  const [fs, setFs] = useState(false);
  const [fsView, setFsView] = useState<'tab' | 'staff'>('tab');
  useEffect(() => {
    document.documentElement.classList.toggle('fs', fs);
    if (!fs) return;
    const left = () => !document.fullscreenElement && setFs(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setFs(false);
    document.addEventListener('fullscreenchange', left);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      window.removeEventListener('keydown', esc);
      document.documentElement.classList.remove('fs');
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    };
  }, [fs]);
  const enterFs = (view: 'tab' | 'staff') => {
    setFsView(view);
    setFs(true);
    // tela cheia de verdade onde o navegador deixa; no iPhone fica só sem a moldura do app
    void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  };
  const voice = song.voices.find((v) => v.id === voiceId) ?? song.voices[0]!;
  const [line, setLine] = useState(1);
  const [tempoPct, setTempoPct] = useState(100);
  const [metronome, setMetronome] = useState(true);
  const [allVoices, setAllVoices] = useState(false);
  const [part, setPart] = useState('all');
  const [options, setOptions] = useState(false);
  const [editPanel, setEditPanel] = useState<'rhythm' | undefined>(undefined);
  const [editKey, setEditKey] = useState(0);
  const pending = song.rhythmPending ?? [];
  const [names, setNames] = useState(() => pref('pbtab.names'));
  const [showStaff, setShowStaff] = useState(() => pref('pbtab.staff'));
  const [style, setStyle] = useState<CardStyle>(() => (prefStr('pbtab.style') === 'compact' ? 'compact' : 'full'));
  const cardRef = useRef<HTMLDivElement>(null);
  const { playing, play, stop, count, mix } = usePlayer(cardRef);

  useEffect(() => {
    stop();
    setVoiceId((id) => (song.voices.some((v) => v.id === id) ? id : song.voices[0]!.id));
  }, [song.id, song.voices, stop]);

  const layout = useMemo(() => layoutCard(song, voice.id), [song, voice.id]);
  // Na tela o cartão é para ler e tocar: corre na largura disponível (menos compassos por linha
  // em tela estreita) e cresce para baixo, em vez de encolher a letra para caber numa folha.
  // Cartão de lira e A4 ficam para a impressão (Repertório).
  const stageW = useWidth(cardRef, 360);
  const screenLayout = useMemo(() => {
    // casa de colcheia com pelo menos ~18 px (24 px no modo sol): quantos ticks cabem numa linha
    const maxTicks = Math.round((240 * Math.min(stageW, 520) * 0.92) / (sun ? 24 : 18));
    return layoutCard(song, voice.id, { barsPerLine: screenBarsPerLine(song, maxTicks) });
  }, [song, voice.id, stageW, sun]);
  const card = useMemo(() => renderCardSvg(style === 'compact' ? layout : screenLayout, { widthMm: LYRE_CARD.widthMm, heightMm: 2000 }, { names, style, fitHeight: true }), [layout, screenLayout, names, style]);
  const size = 'screen';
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
  const changeStyle = (v: CardStyle) => (setStyle(v), savePrefStr('pbtab.style', v));
  const addTo = (id: string) => {
    const l = lib.setlists.find((x) => x.id === id);
    if (!l) return;
    lib.setSetlists((ls) => ls.map((x) => (x.id === id ? { ...x, items: [...x.items, { arrangementId: song.id }] } : x)));
    onToast(`“${song.title}” entrou no fim de “${l.name}”.`);
  };
  const exportFile = async () => {
    const err = await downloadArrangement(song);
    if (err) onToast(err);
  };
  const main = useMemo(() => mainMeter(song), [song]);
  const meta = [song.artist, song.ensemble, song.arranger && `arranjo de ${song.arranger}`].filter(Boolean).join(', ');

  return (
    <div className={`song page${fs ? ` fs-song fs-${fsView}` : ''}`}>
      <CountBubble word={count} />
      <button className="btn-icon back" onClick={onBack} aria-label="Voltar para Músicas" title="Voltar">
        <Icon name="back" />
      </button>
      <header className="song-hero">
        <p className="song-kind">Música · versão {song.version}</p>
        <h1>{song.title}</h1>
        <p className="page-sub">
          {meta && <span>{meta}</span>}
          <span>{meterLabel(main.meter)}</span>
          <span>{Math.round(main.tempoBpm)} bpm</span>
          <span>{song.voices.map((v) => v.name).join(' e ')}</span>
        </p>
      </header>

      <div className="action-row">
        {tab === 'card' && (
          <button className={`play-big${playing ? ' playing' : ''}`} onClick={playing ? stop : start} aria-label={playing ? 'Parar' : 'Tocar'} title={playing ? 'Parar' : 'Tocar'}>
            <Icon name={playing ? 'stop' : 'play'} size={28} />
          </button>
        )}
        <label className="select-pill">
          <span className="sr-only">Voz</span>
          <select
            id="voice"
            value={voice.id}
            onChange={(e) => {
              stop();
              setVoiceId(e.target.value);
              const inst = song.voices.find((v) => v.id === e.target.value)?.instrument;
              if (inst) savePrefStr('pbtab.instrument', inst);
            }}
          >
            {song.voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        {tab === 'card' && (
          <Segmented
            label="Jeito da tablatura"
            value={style}
            onChange={changeStyle}
            options={[
              { value: 'full', label: 'Com compassos' },
              { value: 'compact', label: 'Resumida' },
            ]}
          />
        )}
        {tab === 'card' && (
          <Menu label="O que mostrar no cartão" icon="sliders" text="Exibir">
            <div className="menu-switches">
              <Switch id="names" checked={names} onChange={(on) => (setNames(on), savePref('pbtab.names', on))} label="Nome das notas acima dos números" />
              <Switch id="show-staff" checked={showStaff} onChange={(on) => (setShowStaff(on), savePref('pbtab.staff', on))} label="Partitura embaixo do cartão" />
              <Switch id="sun" checked={sun} onChange={setSun} label="Modo sol: claro, alto contraste e números maiores" />
              <button className="btn btn-secondary sm" onClick={() => enterFs('tab')}>
                <Icon name="expand" size={18} /> Tablatura em tela cheia
              </button>
              <button className="btn btn-secondary sm" onClick={() => enterFs('staff')}>
                <Icon name="expand" size={18} /> Partitura em tela cheia
              </button>
            </div>
          </Menu>
        )}
        <span className="grow-space" />
        {tab === 'card' ? (
          <button className="btn btn-secondary" aria-label="Editar" onClick={() => (stop(), setTab('edit'))}>
            <Icon name="edit" />
            <span className="label-text">Editar</span>
          </button>
        ) : (
          <button className="btn btn-secondary" onClick={() => setTab('card')}>
            Ver o cartão
          </button>
        )}
        <Menu label="Mais ações">
          <MenuItem icon="metronome" onClick={() => (stop(), setEditPanel('rhythm'), setEditKey((k) => k + 1), setTab('edit'))}>
            Marcar o ritmo tocando
          </MenuItem>
          <MenuItem icon="download" onClick={() => void exportFile()}>
            Salvar arquivo da música
          </MenuItem>
          <MenuItem icon="link" onClick={() => onShare(song)}>
            Copiar link para compartilhar
          </MenuItem>
          {lib.setlists.map((l) => (
            <MenuItem key={l.id} icon="addTo" onClick={() => addTo(l.id)}>
              Pôr no repertório “{l.name}”
            </MenuItem>
          ))}
        </Menu>
      </div>

      {pending.length > 0 && (
        <div className="callout">
          <p>
            <b>Ritmo provisório em {pending.length} trecho{pending.length > 1 ? 's' : ''}.</b> Veio do caderno e cada número vale uma colcheia até alguém marcar o ritmo.
          </p>
          <button className="btn btn-secondary" onClick={() => (stop(), setEditPanel('rhythm'), setEditKey((k) => k + 1), setTab('edit'))}>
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
          {fs && (
            <div className="fs-bar" role="toolbar" aria-label="Tela cheia">
              <button className="btn-icon" onClick={() => setFs(false)} aria-label="Sair da tela cheia" title="Sair da tela cheia (Esc)">
                <Icon name="close" />
              </button>
              <Segmented
                label="O que mostrar"
                value={fsView}
                onChange={(v) => setFsView(v)}
                options={[
                  { value: 'tab', label: 'Tablatura' },
                  { value: 'staff', label: 'Partitura' },
                ]}
              />
              {fsView === 'tab' && (
                <Segmented
                  label="Jeito da tablatura"
                  value={style}
                  onChange={changeStyle}
                  options={[
                    { value: 'full', label: 'Compassos' },
                    { value: 'compact', label: 'Resumida' },
                  ]}
                />
              )}
              <span className="fs-title">{song.title}</span>
            </div>
          )}
          {nav && <ListNav nav={nav} onGo={(id) => (stop(), onGo?.(id))} />}
          {sun && playing && (
            <button className="play-round playing sun-stop" onClick={stop} aria-label="Parar">
              <Icon name="stop" size={22} />
            </button>
          )}
          <section className={`stage ${size}`} ref={cardRef}>
            <div className="card" dangerouslySetInnerHTML={{ __html: card.svg }} />
            {nav?.next && (
              <button className="btn btn-secondary next-song" onClick={() => (stop(), onGo?.(nav.next!.id))}>
                Próxima: {nav.next.title}
                <Icon name="fwd" />
              </button>
            )}
            {(fs ? fsView === 'staff' : showStaff) && (
              <>
                <h2 className="staff-title">
                  Partitura da voz {voice.name.toLowerCase()} {voice.instrument === 'trombone' ? '(clave de fá, som real)' : '(clave de sol, como o trompetista lê)'}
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
                {report.summary.voices?.length
                  ? `Vozes: ${report.summary.voices.join(', ')}.`
                  : `${report.summary.instrument}${report.summary.writtenTransposition ? ' em Si♭ (convertido para a tabela)' : ''}.`}{' '}
                Seções: {report.summary.sections.join(', ')}.
              </p>
              {song.sections.length > 1 && (
                <div className="row">
                  <button className="btn btn-secondary" onClick={split}>
                    Dividir em {song.sections.length} músicas
                  </button>
                  <span className="hint">Uma música por seção, para quando o arquivo traz um medley.</span>
                </div>
              )}
              {report.issues.length > 0 && (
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

          {issues.length > 0 && (
            <section className="panel">
              <h2>Para conferir</h2>
              <ul className="issues">
                {issues.map((i, k) => (
                  <li key={k} className={i.severity}>
                    {i.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* barra do player: fixa embaixo, como num tocador de música */}
          <section className={`playbar${options ? ' open' : ''}`} aria-label="Tocar">
            <div className="pb-now">
              <strong>{song.title}</strong>
              <span>
                {voice.name}
                {bpm ? `, ${bpm} bpm` : ''}
              </span>
            </div>
            <div className="pb-center">
              <button id="play" className={`play-round${playing ? ' playing' : ''}`} onClick={playing ? stop : start} aria-label={playing ? 'Parar' : 'Tocar'} title={playing ? 'Parar' : 'Tocar'}>
                <Icon name={playing ? 'stop' : 'play'} size={20} />
              </button>
              <label className="pb-select">
                <span className="sr-only">Trecho</span>
                <select id="part" value={part} onChange={(e) => setPart(e.target.value)}>
                  <option value="all">Música inteira</option>
                  {parts.map((p) => (
                    <option key={p.index} value={p.index}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button className={`btn-icon pb-toggle${options ? ' on' : ''}`} aria-expanded={options} aria-label="Opções do player" onClick={() => setOptions((o) => !o)}>
              <Icon name="sliders" />
            </button>
            <div className="pb-opts">
              <button id="metro" className={`pb-tog${metronome ? ' on' : ''}`} aria-pressed={metronome} title="Metrônomo" onClick={() => (setMetronome(!metronome), mix({ metronome: !metronome }))}>
                <Icon name="metronome" />
                <span className="pb-label">Metrônomo</span>
              </button>
              {song.voices.length > 1 && (
                <button id="allv" className={`pb-tog${allVoices ? ' on' : ''}`} aria-pressed={allVoices} title="Todas as vozes" onClick={() => (setAllVoices(!allVoices), mix({ allVoices: !allVoices }))}>
                  <Icon name="voices" />
                  <span className="pb-label">Todas as vozes</span>
                </button>
              )}
              {lines > 1 && (
                <label className="pb-select" title="Qual linha do a/b tocar">
                  <span className="sr-only">Linha a/b</span>
                  <select id="line" value={line} onChange={(e) => setLine(Number(e.target.value))}>
                    {Array.from({ length: lines }, (_, i) => (
                      <option key={i} value={i + 1}>
                        Linha {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="pb-tempo" title="Andamento">
                <span className="pb-label">Andamento</span>
                <input id="tempo" type="range" min={50} max={100} step={5} value={tempoPct} onChange={(e) => setTempoPct(Number(e.target.value))} style={{ ['--fill' as string]: `${((tempoPct - 50) / 50) * 100}%` }} aria-label="Andamento" />
                <output htmlFor="tempo">{tempoPct}%</output>
              </label>
            </div>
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
function prefStr(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function savePrefStr(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* sem armazenamento */
  }
}

/**
 * Repertório aberto: posição, anterior e próxima, e faixas grandes nas laterais da tela
 * (toque à direita = próxima, à esquerda = anterior) para trocar de música sem mirar.
 * No computador, as setas ← → do teclado também trocam.
 */
function ListNav({ nav, onGo }: { nav: SongNav; onGo: (id: string) => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight' && nav.next) onGo(nav.next.id);
      if (e.key === 'ArrowLeft' && nav.prev) onGo(nav.prev.id);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [nav, onGo]);
  return (
    <>
      <nav className="list-nav" aria-label={`Repertório ${nav.listName}`}>
        <button className="btn-icon" disabled={!nav.prev} onClick={() => nav.prev && onGo(nav.prev.id)} aria-label={nav.prev ? `Anterior: ${nav.prev.title}` : 'Sem anterior'}>
          <Icon name="back" />
        </button>
        <span className="list-pos">
          <b>
            {nav.index + 1} de {nav.total}
          </b>{' '}
          · {nav.listName}
        </span>
        <button className="btn-icon" disabled={!nav.next} onClick={() => nav.next && onGo(nav.next.id)} aria-label={nav.next ? `Próxima: ${nav.next.title}` : 'Sem próxima'}>
          <Icon name="fwd" />
        </button>
      </nav>
      {nav.prev && (
        <button className="edge-tap prev" onClick={() => onGo(nav.prev!.id)} aria-label={`Anterior: ${nav.prev.title}`}>
          <Icon name="back" size={28} />
        </button>
      )}
      {nav.next && (
        <button className="edge-tap next" onClick={() => onGo(nav.next!.id)} aria-label={`Próxima: ${nav.next.title}`}>
          <Icon name="fwd" size={28} />
        </button>
      )}
    </>
  );
}

import { A4, LYRE_CARD, renderCardSvg, renderSheetSvg } from '@pbtab/card';
import { layoutCard, lineCount, splitBySections, validateBars, type Arrangement } from '@pbtab/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Player } from './audio';
import { downloadArrangement, loadLibrary, readArrangementFile, saveLibrary } from './library';
import { importMusicXmlFile, importPdfFile, kindOf } from './pdf';
import type { ImportResult } from '@pbtab/core';

type View = 'card' | 'sheet';
type Size = 'lyre' | 'a4';

/** "A (2ª vez)" para cada item da forma. */
function formOptions(arr: Arrangement) {
  const names = new Map(arr.sections.map((s) => [s.id, s.name]));
  const total = new Map<string, number>();
  arr.form.forEach((id) => total.set(id, (total.get(id) ?? 0) + 1));
  const seen = new Map<string, number>();
  return arr.form.map((id, i) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    const name = names.get(id) ?? id;
    return { index: i, label: total.get(id)! > 1 ? `${name} (${n}ª vez)` : name };
  });
}

export function App() {
  const [library, setLibrary] = useState<Arrangement[]>(loadLibrary);
  const [songId, setSongId] = useState(library[0]!.id);
  const arr = library.find((a) => a.id === songId) ?? library[0]!;
  const [voiceId, setVoiceId] = useState(arr.voices[0]!.id);
  const voice = arr.voices.find((v) => v.id === voiceId) ?? arr.voices[0]!;
  const [line, setLine] = useState(1);
  const [tempoPct, setTempoPct] = useState(100);
  const [metronome, setMetronome] = useState(true);
  const [part, setPart] = useState('all');
  const [view, setView] = useState<View>('card');
  const [copies, setCopies] = useState(4);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState<Size>('lyre');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<(ImportResult & { file: string }) | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<Set<string>>(new Set());

  const player = useMemo(
    () =>
      new Player(
        (ids) => {
          const root = cardRef.current;
          if (!root) return;
          for (const id of activeRef.current) if (!ids.has(id)) root.querySelectorAll(`[data-note="${CSS.escape(id)}"]`).forEach((e) => e.classList.remove('on'));
          for (const id of ids) if (!activeRef.current.has(id)) root.querySelectorAll(`[data-note="${CSS.escape(id)}"]`).forEach((e) => e.classList.add('on'));
          activeRef.current = ids;
        },
        () => setPlaying(false),
      ),
    [],
  );
  useEffect(() => () => player.stop(), [player]);

  const layout = useMemo(() => layoutCard(arr, voice.id), [arr, voice.id]);
  const card = useMemo(() => renderCardSvg(layout, size === 'a4' ? A4 : LYRE_CARD), [layout, size]);
  const lyreFits = useMemo(() => (size === 'lyre' ? card.fits : renderCardSvg(layout, LYRE_CARD).fits), [card, layout, size]);
  const sheet = useMemo(() => (view === 'sheet' ? (size === 'a4' ? { svg: card.svg } : renderSheetSvg(Array(copies).fill(layout))) : null), [view, copies, layout, size, card]);
  const issues = useMemo(() => validateBars(arr), [arr]);
  const lines = lineCount(voice);
  const parts = useMemo(() => formOptions(arr), [arr]);
  const firstTempo = layout.blocks.find((b) => b.kind === 'section' && b.name !== 'Intro');
  const bpm = firstTempo && firstTempo.kind === 'section' ? Math.round((firstTempo.tempoBpm * tempoPct) / 100) : null;

  const play = () => {
    player.play(arr, voice, { tempoPct, metronome, line, formIndexes: part === 'all' ? [] : [Number(part)] });
    setPlaying(true);
  };
  const stop = () => {
    player.stop();
    setPlaying(false);
  };

  const pick = (id: string) => {
    stop();
    const next = library.find((a) => a.id === id)!;
    setSongId(id);
    setVoiceId(next.voices[0]!.id);
    setPart('all');
    setLine(1);
  };

  /** Um PDF/MusicXML com várias músicas vira uma música por seção. */
  const split = () => {
    stop();
    const parts = splitBySections(arr);
    const next = [...library.filter((a) => a.id !== arr.id), ...parts];
    setLibrary(next);
    saveLibrary(next);
    setReport(null);
    setSongId(parts[0]!.id);
    setVoiceId(parts[0]!.voices[0]!.id);
    setPart('all');
    setSize(renderCardSvg(layoutCard(parts[0]!, parts[0]!.voices[0]!.id), LYRE_CARD).fits ? 'lyre' : 'a4');
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const kind = kindOf(file);
      let imported: Arrangement;
      if (kind !== 'pbtab') {
        const r = kind === 'pdf' ? await importPdfFile(file) : await importMusicXmlFile(file);
        imported = r.arrangement;
        setReport({ ...r, file: file.name });
      } else {
        imported = await readArrangementFile(file);
        setReport(null);
      }
      const next = [...library.filter((a) => a.id !== imported.id), imported];
      setLibrary(next);
      saveLibrary(next);
      setError(null);
      stop();
      setSongId(imported.id);
      setVoiceId(imported.voices[0]!.id);
      setPart('all');
      setLine(1);
      if (!renderCardSvg(layoutCard(imported, imported.voices[0]!.id), LYRE_CARD).fits) setSize('a4');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não consegui ler esse arquivo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <strong>Tablatura Pete Bone</strong>
          <span>versão de testes</span>
        </div>
        <div className="row">
          <label className="field grow">
            <span>Música</span>
            <select id="song" value={arr.id} onChange={(e) => pick(e.target.value)}>
              {library.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Voz</span>
            <select id="voice" value={voice.id} onChange={(e) => (stop(), setVoiceId(e.target.value))}>
              {arr.voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <section className="player" aria-label="Tocar">
        <div className="row">
          <button id="play" className={`primary ${playing ? 'stop' : ''}`} onClick={playing ? stop : play}>
            {playing ? '■ Parar' : '▶ Tocar'}
          </button>
          <label className="field grow">
            <span>Trecho</span>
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
        <div className="row">
          <label className="field grow">
            <span>
              Andamento {tempoPct}% {bpm ? `· ${bpm} bpm` : ''}
            </span>
            <input id="tempo" type="range" min={50} max={100} step={5} value={tempoPct} onChange={(e) => setTempoPct(Number(e.target.value))} />
          </label>
          <label className="check">
            <input id="metro" type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} />
            Metrônomo
          </label>
          {lines > 1 && (
            <label className="field">
              <span>Linha a/b</span>
              <select id="line" value={line} onChange={(e) => setLine(Number(e.target.value))}>
                {Array.from({ length: lines }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}ª linha
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="hint">Mudanças no andamento e no metrônomo valem a partir do próximo ▶.</p>
      </section>

      <nav className="tabs" aria-label="Visualização">
        <button className={view === 'card' ? 'on' : ''} onClick={() => setView('card')}>
          Cartão
        </button>
        <button className={view === 'sheet' ? 'on' : ''} onClick={() => setView('sheet')}>
          Folha A4
        </button>
      </nav>

      <div className="row sizes" role="group" aria-label="Tamanho">
        <button className={size === 'lyre' ? 'on' : ''} onClick={() => setSize('lyre')}>
          Cartão de lira
        </button>
        <button className={size === 'a4' ? 'on' : ''} onClick={() => setSize('a4')}>
          A4 inteiro
        </button>
      </div>
      {size === 'lyre' && !lyreFits && (
        <p className="warn">Esta música não cabe legível no cartão de lira (números com menos de 2,6 mm). Use A4 inteiro ou divida em partes.</p>
      )}

      {view === 'card' ? (
        <section className="stage">
          <div className="card" ref={cardRef} dangerouslySetInnerHTML={{ __html: card.svg }} />
          <p className="meta">
            {size === 'a4' ? 'A4 inteiro' : `Cartão de lira ${LYRE_CARD.widthMm.toFixed(1).replace('.', ',')} × 10 cm`} · números com {card.noteMm.toFixed(1).replace('.', ',')} mm
          </p>
        </section>
      ) : (
        <section className="stage">
          <div className="row" hidden={size === 'a4'}>
            <label className="field">
              <span>Cópias por folha</span>
              <select id="copies" value={copies} onChange={(e) => setCopies(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="sheet" dangerouslySetInnerHTML={{ __html: sheet?.svg ?? '' }} />
          <p className="meta">{size === 'a4' ? 'Uma página A4 por voz.' : '4 cartões por A4, com marcas de corte.'} Para imprimir, use o app publicado no GitHub Pages.</p>
        </section>
      )}

      {report && report.arrangement.id === arr.id && (
        <section className="panel">
          <h2>Partitura importada</h2>
          <p className="hint">
            {report.file}: {report.summary.bars} compassos, {report.summary.notes} notas.{' '}
            {report.summary.voices?.length ? `Vozes: ${report.summary.voices.join(', ')}.` : `${report.summary.instrument}${report.summary.writtenTransposition ? ' em Si♭ (convertido para a tabela do trompete)' : ''}.`} Seções: {report.summary.sections.join(', ')}.
          </p>
          {report.arrangement.sections.length > 1 && (
            <div className="row">
              <button onClick={split}>Dividir em {report.arrangement.sections.length} músicas (uma por seção)</button>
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
      </section>

      <section className="panel">
        <h2>Arquivos</h2>
        <div className="row">
          <label className="file">
            <input id="import" type="file" accept=".pdf,application/pdf,.musicxml,.mxl,.xml,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml,.json,application/json" disabled={busy} onChange={(e) => void onImport(e.target.files?.[0])} />
            {busy ? 'Lendo partitura…' : 'Importar PDF, MusicXML ou .pbtab.json'}
          </label>
          <button onClick={() => downloadArrangement(arr)}>Exportar esta música</button>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="hint">PDF: só os gerados por programa de partitura (Sibelius, MuseScore, Finale); foto ou PDF escaneado ainda não. MusicXML: .musicxml, .xml ou .mxl, exportados pelo MuseScore, Sibelius, Finale ou baixados da internet.</p>
      </section>
    </div>
  );
}

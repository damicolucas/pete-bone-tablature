import { createArrangement, meterLabel, type Arrangement, type ImportResult, type Instrument } from '@pbtab/core';
import { useState } from 'react';
import { importAnyFile } from '../importer';
import type { Library } from '../store';
import { ConfirmButton, Field, METERS, parseMeter } from '../ui';
import { SourcesPanel } from './SourcesPanel';

export function LibraryView({ lib, onOpen, onImported }: { lib: Library; onOpen: (id: string, edit?: boolean) => void; onImported: (r: (ImportResult & { file: string }) | null, a: Arrangement) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const songs = [...lib.songs].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')).filter((s) => !q || `${s.title} ${s.ensemble ?? ''} ${s.artist ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    let last: { r: (ImportResult & { file: string }) | null; a: Arrangement } | null = null;
    const problems: string[] = [];
    const imported: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const got = await importAnyFile(file);
        lib.addImported(got.songs);
        const sls = got.setlists ?? [];
        if (sls.length) {
          lib.setSetlists((ls) => [...ls.filter((l) => !sls.some((n) => n.id === l.id)), ...sls]);
          imported.push(sls.length === 1 ? `Repertório “${sls[0]!.name}” com ${got.songs.length} música(s) — veja em Repertórios.` : `${got.songs.length} músicas e ${sls.length} repertórios — veja em Repertórios.`);
        } else if (got.songs.length > 1) imported.push(`${got.songs.length} músicas importadas.`);
        else last = { r: got.report ?? null, a: got.songs[0]! };
      } catch (e) {
        problems.push(`${file.name}: ${e instanceof Error ? e.message : 'não consegui ler.'}`);
      }
    }
    setBusy(false);
    setNotice(imported.length ? imported.join('\n') : null);
    if (problems.length) setError(problems.join('\n'));
    if (last && files.length === 1) onImported(last.r, last.a);
  };

  return (
    <div className="library">
      <header className="row lib-head">
        <h1>Músicas</h1>
        <span className="hint">{lib.songs.length} na biblioteca deste aparelho</span>
      </header>
      <div className="row">
        <button className="primary" onClick={() => setCreating((c) => !c)}>
          + Nova música
        </button>
        <label className="file">
          <input id="import" type="file" multiple accept=".pdf,application/pdf,.musicxml,.mxl,.xml,.mscz,.mscx,.json,application/json" disabled={busy} onChange={(e) => void onFiles(e.target.files)} />
          {busy ? 'Lendo…' : 'Importar caderno, partitura ou .pbtab.json'}
        </label>
        <Field label="Buscar" grow>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, fanfarra, artista" />
        </Field>
      </div>
      {error && <p className="error pre">{error}</p>}
      {notice && <p className="ok pre">{notice}</p>}
      <SourcesPanel lib={lib} />
      {creating && <NewSong onCreate={(a) => (lib.upsert(a), setCreating(false), onOpen(a.id, true))} defaultEnsemble={lib.songs.find((s) => s.ensemble)?.ensemble} />}
      <ul className="song-list">
        {songs.map((s) => (
          <li key={s.id}>
            <button className="song-item" onClick={() => onOpen(s.id)}>
              <strong>{s.title}</strong>
              <span className="hint">
                {[s.ensemble, meterLabel(s.meter), `${Math.round(s.tempoBpm)} bpm`, s.voices.map((v) => v.name).join(', ')].filter(Boolean).join(' · ')}
              </span>
            </button>
            <ConfirmButton label="Apagar" confirm={`Apagar "${s.title}" deste aparelho?`} danger onConfirm={() => lib.remove(s.id)} />
          </li>
        ))}
      </ul>
      {!songs.length && <p className="hint">Nenhuma música encontrada.</p>}
      <p className="hint">
        Cadernos da fanfarra em PDF (trBone/trPete, números ou nomes): entram com ritmo provisório — marque depois em Editar → Ritmo por toque. Partitura: PDF gerado por programa (Sibelius, MuseScore, Finale), MusicXML (.musicxml, .xml, .mxl) ou o arquivo do MuseScore (.mscz). Foto ou PDF escaneado ainda não.
      </p>
    </div>
  );
}

function NewSong({ onCreate, defaultEnsemble }: { onCreate: (a: Arrangement) => void; defaultEnsemble?: string }) {
  const [title, setTitle] = useState('');
  const [inst, setInst] = useState<Instrument>('trombone');
  const [meter, setMeter] = useState('2/4');
  const [tempo, setTempo] = useState(120);
  const [ensemble, setEnsemble] = useState(defaultEnsemble ?? '');
  const [err, setErr] = useState('');
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return setErr('Dê um título para a música.');
        onCreate(createArrangement({ title: title.trim(), ensemble: ensemble.trim() || undefined, meter: parseMeter(meter), tempoBpm: tempo, instrument: inst, bars: 8 }));
      }}
    >
      <h2>Nova música</h2>
      <div className="row">
        <Field label="Título" grow>
          <input id="new-title" value={title} onChange={(e) => (setTitle(e.target.value), setErr(''))} autoFocus />
        </Field>
        <Field label="Fanfarra" grow>
          <input id="new-ens" value={ensemble} onChange={(e) => setEnsemble(e.target.value)} placeholder="Bocas Malditas" />
        </Field>
      </div>
      <div className="row">
        <Field label="1ª voz">
          <select id="new-inst" value={inst} onChange={(e) => setInst(e.target.value as Instrument)}>
            <option value="trombone">Trombone</option>
            <option value="trompete">Trompete</option>
          </select>
        </Field>
        <Field label="Fórmula">
          <select id="new-meter" value={meter} onChange={(e) => setMeter(e.target.value)}>
            {METERS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="Andamento (bpm)">
          <input id="new-tempo" type="number" min={30} max={260} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} />
        </Field>
        <button className="primary" type="submit">
          Criar e editar
        </button>
      </div>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

import { createArrangement, mainMeter, meterLabel, type Arrangement, type ImportResult, type Instrument } from '@pbtab/core';
import { useState } from 'react';
import { importAnyFile } from '../importer';
import type { Library } from '../store';
import { Field, Icon, METERS, Menu, MenuItem, parseMeter } from '../ui';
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

  const [del, setDel] = useState<Arrangement | null>(null);

  return (
    <div className="library page">
      <header className="page-head">
        <h1>Músicas</h1>
        <p className="page-sub">{lib.songs.length} músicas neste aparelho</p>
      </header>
      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => setCreating((c) => !c)} aria-expanded={creating}>
          <Icon name="note" />
          Nova música
        </button>
        <label className="btn btn-secondary file">
          <input id="import" type="file" multiple accept=".pdf,application/pdf,.musicxml,.mxl,.xml,.mscz,.mscx,.json,application/json" disabled={busy} onChange={(e) => void onFiles(e.target.files)} />
          <Icon name="upload" />
          {busy ? 'Lendo…' : 'Importar'}
        </label>
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por título ou artista" aria-label="Buscar música" />
        </label>
      </div>
      {error && <p className="error pre">{error}</p>}
      {notice && <p className="ok pre">{notice}</p>}
      {creating && <NewSong onCreate={(a) => (lib.upsert(a), setCreating(false), onOpen(a.id, true))} onCancel={() => setCreating(false)} defaultEnsemble={lib.songs.find((s) => s.ensemble)?.ensemble} />}
      <div className="tracks" role="table" aria-label="Músicas">
        {songs.length > 0 && (
        <div className="track track-head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">Título</span>
          <span role="columnheader" className="c-meter">Compasso</span>
          <span role="columnheader" className="c-bpm">Andamento</span>
          <span role="columnheader" className="c-voices">Vozes</span>
          <span role="columnheader" aria-label="Ações" />
        </div>
        )}
        {songs.map((s, i) => (
          <div className="track" role="row" key={s.id}>
            <span className="c-num">{i + 1}</span>
            <button className="track-main" onClick={() => onOpen(s.id)}>
              <strong>{s.title}</strong>
              <span>{[s.artist, s.ensemble].filter(Boolean).join(', ') || 'Sem artista'}</span>
            </button>
            <span className="c-meter">{meterLabel(mainMeter(s).meter)}</span>
            <span className="c-bpm">{Math.round(mainMeter(s).tempoBpm)} bpm</span>
            <span className="c-voices">{s.voices.map((v) => v.name).join(', ')}</span>
            <Menu label={`Ações de ${s.title}`}>
              <MenuItem icon="edit" onClick={() => onOpen(s.id, true)}>
                Editar
              </MenuItem>
              <MenuItem icon="trash" danger onClick={() => setDel(s)}>
                Apagar deste aparelho
              </MenuItem>
            </Menu>
            {del?.id === s.id && (
              <div className="confirm-bar" role="alert">
                <span>Apagar “{s.title}” deste aparelho?</span>
                <button className="btn btn-ghost" onClick={() => setDel(null)}>
                  Cancelar
                </button>
                <button className="btn btn-danger" onClick={() => (lib.remove(s.id), setDel(null))}>
                  Apagar
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {!songs.length &&
        (lib.songs.length ? (
          <p className="empty">Nenhuma música com “{q}”. Confira a grafia ou importe o caderno.</p>
        ) : (
          <p className="empty">Nenhuma música neste aparelho ainda. Toque em Importar e escolha o arquivo da biblioteca da fanfarra (.pbtab.json), ou crie uma música nova.</p>
        ))}
      <SourcesPanel lib={lib} />
      <p className="hint foot-note">
        Importa cadernos da fanfarra em PDF (trBone/trPete), partituras em PDF gerado por programa, MusicXML ou MuseScore (.mscz) e arquivos .pbtab.json. Caderno entra com ritmo provisório: marque depois em Editar. Foto ou PDF escaneado ainda não.
      </p>
    </div>
  );
}

function NewSong({ onCreate, onCancel, defaultEnsemble }: { onCreate: (a: Arrangement) => void; onCancel: () => void; defaultEnsemble?: string }) {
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
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancelar
        </button>
        <button className="btn btn-primary" type="submit">
          Criar e editar
        </button>
      </div>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

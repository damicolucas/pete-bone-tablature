import { meterLabel, pickVoice, type Arrangement } from '@pbtab/core';
import { useState } from 'react';
import { downloadSetlist, moveItem } from '../library';
import type { Library, Setlist } from '../store';
import { ConfirmButton, Field } from '../ui';
import type { PrintJob } from './PrintView';
import type { SheetLayout } from '@pbtab/card';

/** Repertórios: listas com nome e a ordem em que a fanfarra toca. */
export function SetlistsView({ lib, onOpen, onPrint }: { lib: Library; onOpen: (id: string) => void; onPrint: (job: PrintJob) => void }) {
  const [selId, setSelId] = useState<string | null>(() => lib.setlists[0]?.id ?? null);
  const sel = lib.setlists.find((s) => s.id === selId) ?? null;
  const [newName, setNewName] = useState('');

  const update = (s: Setlist) => lib.setSetlists((ls) => ls.map((l) => (l.id === s.id ? s : l)));
  const create = () => {
    const name = newName.trim() || `Repertório ${lib.setlists.length + 1}`;
    const s: Setlist = { id: `rep-${Date.now().toString(36)}`, name, items: [] };
    lib.setSetlists((ls) => [...ls, s]);
    setSelId(s.id);
    setNewName('');
  };

  return (
    <div className="setlists">
      <header className="row lib-head">
        <h1>Repertórios</h1>
        <span className="hint">A ordem das músicas numa apresentação. Imprime os cartões de uma voz já numerados.</span>
      </header>

      {lib.setlists.length > 0 && (
        <Field label="Repertório" grow>
          <select id="setlist-pick" value={selId ?? ''} onChange={(e) => setSelId(e.target.value)}>
            {lib.setlists.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.items.length})
              </option>
            ))}
          </select>
        </Field>
      )}
      {!lib.setlists.length && <p className="hint">Nenhum repertório ainda. Crie um e adicione as músicas na ordem do show. Para receber o de outra pessoa, importe o arquivo dele em Músicas.</p>}

      <details className="new-setlist" open={!lib.setlists.length || undefined}>
        <summary>+ Novo repertório</summary>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Field label="Nome" grow>
          <input id="new-setlist" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Carnaval 2027, HONK, ensaio…" />
        </Field>
        <button className="primary" type="submit">
          Criar
        </button>
      </form>
      </details>

      {sel && <SetlistEditor key={sel.id} setlist={sel} songs={lib.songs} onChange={update} onOpen={onOpen} onPrint={onPrint} onDelete={() => (lib.setSetlists((ls) => ls.filter((l) => l.id !== sel.id)), setSelId(lib.setlists.find((l) => l.id !== sel.id)?.id ?? null))} />}
    </div>
  );
}

function SetlistEditor({ setlist, songs, onChange, onOpen, onPrint, onDelete }: { setlist: Setlist; songs: Arrangement[]; onChange: (s: Setlist) => void; onOpen: (id: string) => void; onPrint: (job: PrintJob) => void; onDelete: () => void }) {
  const [add, setAdd] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const items = setlist.items.map((i) => ({ ...i, song: songs.find((s) => s.id === i.arrangementId) })).filter((i): i is typeof i & { song: Arrangement } => !!i.song);
  const voiceNames = [...new Set(items.flatMap((i) => i.song.voices.map((v) => v.name)))];
  const [voiceName, setVoiceName] = useState(voiceNames[0] ?? '');
  const voice = voiceNames.includes(voiceName) ? voiceName : (voiceNames[0] ?? '');
  const [size, setSize] = useState<'lyre' | 'a4'>('lyre');
  const [perSheet, setPerSheet] = useState<SheetLayout>(6);
  const available = [...songs].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));

  const setItems = (list: { arrangementId: string }[]) => onChange({ ...setlist, items: list.map((i) => ({ arrangementId: i.arrangementId })) });
  const move = (from: number, to: number) => setItems(moveItem(setlist.items, from, to));
  const inst = items.flatMap((i) => i.song.voices).find((v) => v.name === voice)?.instrument;
  const swaps = items.map((i) => ({ title: i.song.title, v: pickVoice(i.song, voice, inst) })).filter((x) => x.v?.name !== voice);

  return (
    <section className="panel">
      <div className="row">
        <Field label="Nome" grow>
          <input id="setlist-name" value={setlist.name} onChange={(e) => onChange({ ...setlist, name: e.target.value })} />
        </Field>
        <ConfirmButton label="Apagar repertório" confirm={`Apagar “${setlist.name}”? As músicas continuam na biblioteca.`} danger onConfirm={onDelete} />
      </div>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!add) return;
          setItems([...setlist.items, { arrangementId: add }]);
          setAdd('');
        }}
      >
        <Field label="Adicionar música" grow>
          <select id="setlist-add" value={add} onChange={(e) => setAdd(e.target.value)}>
            <option value="">Escolha…</option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
                {setlist.items.some((i) => i.arrangementId === s.id) ? ' (já está)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <button type="submit" disabled={!add}>
          Adicionar
        </button>
      </form>
      <ol className="set-items" onDragLeave={() => setOver(null)}>
        {items.map((it, i) => (
          <li
            key={`${it.arrangementId}-${i}`}
            className={`${drag === i ? 'dragging' : ''} ${over === i && drag !== null && drag !== i ? 'over' : ''}`}
            draggable
            onDragStart={(e) => (setDrag(i), e.dataTransfer.setData('text/plain', String(i)), (e.dataTransfer.effectAllowed = 'move'))}
            onDragOver={(e) => (e.preventDefault(), setOver(i))}
            onDrop={(e) => {
              e.preventDefault();
              if (drag !== null) move(drag, i);
              setDrag(null);
              setOver(null);
            }}
            onDragEnd={() => (setDrag(null), setOver(null))}
          >
            <span
              className="grip"
              aria-hidden
              // no celular não existe arrastar do HTML: a alça segue o dedo
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse') return;
                e.preventDefault();
                try {
                  (e.target as HTMLElement).setPointerCapture(e.pointerId);
                } catch {
                  /* sem captura: segue funcionando enquanto o dedo estiver na alça */
                }
                setDrag(i);
              }}
              onPointerMove={(e) => {
                if (drag === null || e.pointerType === 'mouse') return;
                const li = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.matches('.set-items > li'));
                const k = li ? [...li.parentElement!.children].indexOf(li) : -1;
                if (k >= 0) setOver(k);
              }}
              onPointerUp={(e) => {
                if (e.pointerType === 'mouse') return;
                if (drag !== null && over !== null) move(drag, over);
                setDrag(null);
                setOver(null);
              }}
              onPointerCancel={() => (setDrag(null), setOver(null))}
            >
              ⋮⋮
            </span>
            <b className="num">{i + 1}</b>
            <button className="link grow" onClick={() => onOpen(it.song.id)}>
              <strong>{it.song.title}</strong>
              <span className="hint">
                {meterLabel(it.song.meter)} · {Math.round(it.song.tempoBpm)} bpm · {it.song.voices.map((v) => v.name).join(', ')}
              </span>
            </button>
            <button aria-label={`Subir ${it.song.title}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
              ↑
            </button>
            <button aria-label={`Descer ${it.song.title}`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
              ↓
            </button>
            <button aria-label={`Tirar ${it.song.title} do repertório`} onClick={() => setItems(setlist.items.filter((_, k) => k !== i))}>
              ✕
            </button>
          </li>
        ))}
      </ol>
      {!items.length && <p className="hint">Lista vazia. Adicione as músicas acima, na ordem do show; depois é só arrastar (ou usar ↑ ↓) para reorganizar.</p>}


      {items.length > 0 && (
        <>
          <h2>Imprimir</h2>
          <div className="row">
            <Field label="Voz">
              <select id="setlist-voice" value={voice} onChange={(e) => setVoiceName(e.target.value)}>
                {voiceNames.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            <Field label="Por folha A4">
              <select id="setlist-sheet" value={size === 'a4' ? 'a4' : String(perSheet)} onChange={(e) => (e.target.value === 'a4' ? setSize('a4') : (setSize('lyre'), setPerSheet(Number(e.target.value) as SheetLayout)))}>
                <option value="6">6 cartões (folha deitada)</option>
                <option value="8">8 cartões (folha deitada, margem de 5 mm)</option>
                <option value="4">4 cartões (folha em pé)</option>
                <option value="a4">1 música por folha (A4 inteiro)</option>
              </select>
            </Field>
            <button className="primary" onClick={() => onPrint({ songs: items.map((i) => i.song), voiceName: voice, size, perSheet, numbered: true, title: setlist.name })}>
              Imprimir {items.length} cartão(ões) numerados
            </button>
          </div>
          {swaps.length > 0 && (
            <p className="hint">
              Sem a voz “{voice}”: {swaps.map((x) => `${x.title} → ${x.v ? x.v.name : 'fica de fora'}`).join(' · ')}.
            </p>
          )}
          <div className="row">
            <button onClick={() => downloadSetlist(setlist, songs)}>Exportar repertório (com as músicas)</button>
            <span className="hint">Quem receber importa o arquivo em Músicas e ganha a lista e as músicas.</span>
          </div>
        </>
      )}
    </section>
  );
}

import { mainMeter, meterLabel, pickVoice, type Arrangement } from '@pbtab/core';
import { useState } from 'react';
import { downloadSetlist, fileSlug, moveItem, saveFile } from '../library';
import { setlistPdf } from '../setlistPdf';
import type { Library, Setlist } from '../store';
import { Field, Icon, Menu, MenuItem, Segmented } from '../ui';
import type { PrintJob } from './PrintView';
import type { SheetLayout } from '@pbtab/card';

type CardStyle = 'full' | 'compact';
const stylePref = (): CardStyle => {
  try {
    return localStorage.getItem('pbtab.style') === 'compact' ? 'compact' : 'full';
  } catch {
    return 'full';
  }
};

/** Repertórios: listas com nome e a ordem em que a fanfarra toca. */
export function SetlistsView({ lib, initialId, onOpen, onPrint, onToast }: { lib: Library; initialId?: string; onOpen: (id: string, list: string) => void; onPrint: (job: PrintJob) => void; onToast: (msg: string) => void }) {
  const [selId, setSelId] = useState<string | null>(() => initialId ?? lib.setlists[0]?.id ?? null);
  const sel = lib.setlists.find((s) => s.id === selId) ?? null;
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(!lib.setlists.length);

  const update = (s: Setlist) => lib.setSetlists((ls) => ls.map((l) => (l.id === s.id ? s : l)));
  const create = () => {
    const name = newName.trim() || `Repertório ${lib.setlists.length + 1}`;
    const s: Setlist = { id: `rep-${Date.now().toString(36)}`, name, items: [] };
    lib.setSetlists((ls) => [...ls, s]);
    setSelId(s.id);
    setNewName('');
    setCreating(false);
  };

  return (
    <div className="setlists page">
      <div className="toolbar">
        {lib.setlists.length > 1 && (
          <label className="select-pill mobile-only">
            <span className="sr-only">Repertório</span>
            <select id="setlist-pick" value={selId ?? ''} onChange={(e) => setSelId(e.target.value)}>
              {lib.setlists.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.items.length})
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="grow-space" />
        <button className="btn btn-secondary" onClick={() => setCreating((c) => !c)} aria-expanded={creating}>
          <Icon name="list" />
          Novo repertório
        </button>
      </div>

      {creating && (
        <form
          className="panel inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <Field label="Nome do repertório" grow>
            <input id="new-setlist" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Carnaval 2027, HONK, ensaio de sábado" />
          </Field>
          {lib.setlists.length > 0 && (
            <button className="btn btn-ghost" type="button" onClick={() => setCreating(false)}>
              Cancelar
            </button>
          )}
          <button className="btn btn-primary" type="submit">
            Criar
          </button>
        </form>
      )}
      {!lib.setlists.length && <p className="empty">Nenhum repertório ainda. Crie um e ponha as músicas na ordem do show. Recebeu o arquivo de alguém? Importe em Músicas.</p>}

      {sel && <SetlistEditor key={sel.id} setlist={sel} songs={lib.songs} onChange={update} onOpen={(id) => onOpen(id, sel.id)} onPrint={onPrint} onToast={onToast} onDelete={() => (lib.setSetlists((ls) => ls.filter((l) => l.id !== sel.id)), setSelId(lib.setlists.find((l) => l.id !== sel.id)?.id ?? null))} />}
    </div>
  );
}

function SetlistEditor({ setlist, songs, onChange, onOpen, onPrint, onDelete, onToast }: { setlist: Setlist; songs: Arrangement[]; onChange: (s: Setlist) => void; onOpen: (id: string) => void; onPrint: (job: PrintJob) => void; onDelete: () => void; onToast: (msg: string) => void }) {
  const [add, setAdd] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const items = setlist.items.map((i) => ({ ...i, song: songs.find((s) => s.id === i.arrangementId) })).filter((i): i is typeof i & { song: Arrangement } => !!i.song);
  const voiceNames = [...new Set(items.flatMap((i) => i.song.voices.map((v) => v.name)))];
  const [voiceName, setVoiceName] = useState(voiceNames[0] ?? '');
  const voice = voiceNames.includes(voiceName) ? voiceName : (voiceNames[0] ?? '');
  const [size, setSize] = useState<'lyre' | 'a4'>('lyre');
  const [perSheet, setPerSheet] = useState<SheetLayout>(6);
  const [style, setStyle] = useState<CardStyle>(stylePref);
  const [printing, setPrinting] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const available = [...songs].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));

  const setItems = (list: { arrangementId: string }[]) => onChange({ ...setlist, items: list.map((i) => ({ arrangementId: i.arrangementId })) });
  const move = (from: number, to: number) => setItems(moveItem(setlist.items, from, to));
  const inst = items.flatMap((i) => i.song.voices).find((v) => v.name === voice)?.instrument;
  const swaps = items.map((i) => ({ title: i.song.title, v: pickVoice(i.song, voice, inst) })).filter((x) => x.v?.name !== voice);
  const minutes = items.length;

  const makePdf = async () => {
    setPdfBusy('Preparando…');
    try {
      const r = await setlistPdf({ songs: items.map((i) => i.song), voiceName: voice, title: setlist.name, style }, (d, t) => setPdfBusy(`Desenhando ${d} de ${t}…`));
      setPdfBusy(null);
      const err = await saveFile(`${fileSlug(setlist.name)}-${fileSlug(voice)}.pdf`, r.blob, 'application/pdf');
      if (err) onToast(err);
      else if (r.skipped.length) onToast(`PDF pronto. Sem a voz “${voice}”, ficaram de fora: ${r.skipped.join(', ')}.`);
    } catch (e) {
      setPdfBusy(null);
      onToast(e instanceof Error ? e.message : 'Não consegui montar o PDF.');
    }
  };
  const exportFile = async () => {
    const err = await downloadSetlist(setlist, songs);
    if (err) onToast(err);
  };

  return (
    <section className="setlist">
      <header className="song-hero">
        <p className="song-kind">Repertório · {minutes} música{minutes === 1 ? '' : 's'}</p>
        <input className="title-input" id="setlist-name" aria-label="Nome do repertório" value={setlist.name} onChange={(e) => onChange({ ...setlist, name: e.target.value })} />
      </header>

      <div className="action-row">
        <button className="btn btn-primary" disabled={!items.length || !!pdfBusy} onClick={() => void makePdf()}>
          <Icon name="pdf" />
          {pdfBusy ?? 'PDF para tocar'}
        </button>
        <button className="btn btn-secondary" disabled={!items.length} onClick={() => setPrinting((p) => !p)} aria-expanded={printing}>
          <Icon name="print" />
          Imprimir cartões
        </button>
        {voiceNames.length > 0 && (
          <label className="select-pill">
            <span className="sr-only">Voz</span>
            <select id="setlist-voice" value={voice} onChange={(e) => setVoiceName(e.target.value)}>
              {voiceNames.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
        <Segmented
          label="Jeito da tablatura"
          value={style}
          onChange={setStyle}
          options={[
            { value: 'full', label: 'Com compassos' },
            { value: 'compact', label: 'Resumida' },
          ]}
        />
        <span className="grow-space" />
        <Menu label="Mais ações do repertório">
          <MenuItem icon="download" onClick={() => void exportFile()}>
            Salvar arquivo do repertório
          </MenuItem>
          <MenuItem icon="trash" danger onClick={() => setConfirmDel(true)}>
            Apagar repertório
          </MenuItem>
        </Menu>
      </div>
      {confirmDel && (
        <div className="confirm-bar" role="alert">
          <span>Apagar “{setlist.name}”? As músicas continuam na biblioteca.</span>
          <button className="btn btn-ghost" onClick={() => setConfirmDel(false)}>
            Cancelar
          </button>
          <button className="btn btn-danger" onClick={onDelete}>
            Apagar
          </button>
        </div>
      )}
      <p className="hint">O PDF para tocar traz um cartão por página, na ordem do show, para abrir no celular ou no tablet.</p>

      {printing && items.length > 0 && (
        <div className="panel print-opts">
          <Field label="Cartões por folha A4">
            <select id="setlist-sheet" value={size === 'a4' ? 'a4' : String(perSheet)} onChange={(e) => (e.target.value === 'a4' ? setSize('a4') : (setSize('lyre'), setPerSheet(Number(e.target.value) as SheetLayout)))}>
              <option value="6">6 cartões, folha deitada</option>
              <option value="8">8 cartões, folha deitada, margem de 5 mm</option>
              <option value="4">4 cartões, folha em pé</option>
              <option value="a4">Uma música por folha</option>
            </select>
          </Field>
          <button className="btn btn-primary" onClick={() => onPrint({ songs: items.map((i) => i.song), voiceName: voice, size, perSheet, numbered: true, title: setlist.name, style })}>
            Ver as folhas
          </button>
        </div>
      )}
      {swaps.length > 0 && (
        <p className="hint">
          Sem a voz “{voice}”: {swaps.map((x) => `${x.title} usa ${x.v ? x.v.name : 'nenhuma e fica de fora'}`).join('; ')}.
        </p>
      )}

      <form
        className="add-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!add) return;
          setItems([...setlist.items, { arrangementId: add }]);
          setAdd('');
        }}
      >
        <label className="select-pill grow">
          <span className="sr-only">Música para pôr no repertório</span>
          <select id="setlist-add" value={add} onChange={(e) => setAdd(e.target.value)}>
            <option value="">Escolha uma música para pôr no fim…</option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
                {setlist.items.some((i) => i.arrangementId === s.id) ? ' (já está)' : ''}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-secondary" type="submit" disabled={!add}>
          <Icon name="addTo" />
          Pôr no fim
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
              <Icon name="grip" size={18} />
            </span>
            <b className="num">{i + 1}</b>
            <button className="link grow" onClick={() => onOpen(it.song.id)}>
              <strong>{it.song.title}</strong>
              <span className="hint">
                {meterLabel(mainMeter(it.song).meter)}, {Math.round(mainMeter(it.song).tempoBpm)} bpm, {it.song.voices.map((v) => v.name).join(' e ')}
              </span>
            </button>
            <button className="btn-icon" aria-label={`Subir ${it.song.title}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
              <Icon name="up" size={18} />
            </button>
            <button className="btn-icon" aria-label={`Descer ${it.song.title}`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
              <Icon name="down" size={18} />
            </button>
            <button className="btn-icon" aria-label={`Tirar ${it.song.title} do repertório`} title="Tirar do repertório" onClick={() => setItems(setlist.items.filter((_, k) => k !== i))}>
              <Icon name="close" size={18} />
            </button>
          </li>
        ))}
      </ol>
      {!items.length && <p className="empty">Lista vazia. Escolha as músicas acima na ordem do show; depois arraste pela alça (ou use as setas) para mudar a ordem.</p>}
    </section>
  );
}

import { useRef, useState } from 'react';
import {
  canPickFolder,
  driveFolderId,
  driveFolderName,
  entriesFromFileList,
  googleClientId,
  listSource,
  pickFolder,
  setGoogleClientId,
  syncEntries,
  type Source,
  type SourceEntry,
  normalizeUrl,
} from '../sources';
import type { Library } from '../store';
import { ConfirmButton, Field, Icon } from '../ui';

type Adding = null | 'url' | 'drive';

/** Fontes de músicas: pasta do computador, endereço (URL) ou pasta do Google Drive. */
export function SourcesPanel({ lib }: { lib: Library }) {
  const [adding, setAdding] = useState<Adding>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirInput = useRef<HTMLInputElement>(null);

  const apply = (r: Awaited<ReturnType<typeof syncEntries>>, label: string) => {
    if (r.songs.length) lib.addImported(r.songs);
    if (r.setlists.length) lib.setSetlists((ls) => [...ls.filter((l) => !r.setlists.some((n) => n.id === l.id)), ...r.setlists]);
    const added = [...new Set(r.added)];
    const parts = [
      added.length ? `${added.length} música(s) nova(s) ou atualizada(s): ${added.slice(0, 8).join(', ')}${added.length > 8 ? '…' : ''}.` : 'Nada novo.',
      r.skipped ? `${r.skipped} sem mudança.` : '',
      r.setlists.length ? `${r.setlists.length} repertório(s).` : '',
      ...r.errors,
    ].filter(Boolean);
    setMsg({ ok: r.errors.length === 0, text: `${label}: ${parts.join('\n')}` });
  };

  const run = async (label: string, entries: () => Promise<SourceEntry[]>, seen: Record<string, string> = {}) => {
    setBusy(`${label}: listando arquivos…`);
    setMsg(null);
    try {
      const list = await entries();
      const r = await syncEntries(list, seen, (d, t, p) => setBusy(`${label}: ${d}/${t} ${p ? `· ${p.split('/').pop()}` : ''}`));
      apply(r, label);
      return r;
    } catch (e) {
      setMsg({ ok: false, text: `${label}: ${e instanceof Error ? e.message : 'falhou.'}` });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const sync = async (s: Source) => {
    const r = await run(s.name, () => listSource(s), s.seen);
    if (r) lib.setSources((ls) => ls.map((x) => (x.id === s.id ? { ...x, seen: r.seen, lastSync: Date.now() } : x)));
  };

  const add = async (s: Omit<Source, 'id'>) => {
    const src: Source = { ...s, id: `src-${Date.now().toString(36)}` };
    lib.setSources((ls) => [...ls, src]);
    setAdding(null);
    await sync(src);
  };

  const addFolder = async () => {
    try {
      const handle = await pickFolder();
      await add({ kind: 'folder', name: handle.name, handle });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Não consegui abrir a pasta.' });
    }
  };

  return (
    <details className="panel sources" open={lib.sources.length > 0 || undefined}>
      <summary>
        <h2>Fontes de músicas</h2>
        <span className="hint">Traga músicas de um link (gist), de uma pasta ou do Google Drive e atualize quando quiser.</span>
      </summary>

      {lib.sources.length > 0 && (
        <ul className="src-list">
          {lib.sources.map((s) => (
            <li key={s.id}>
              <span className="src-kind" aria-hidden="true">
                <Icon name={s.kind === 'folder' ? 'folder' : s.kind === 'url' ? 'link' : 'cloud'} />
              </span>
              <span className="grow">
                <strong>{s.name}</strong>
                <span className="hint">
                  {Object.keys(s.seen ?? {}).length} arquivo(s) · {s.lastSync ? `sincronizada ${new Date(s.lastSync).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'nunca sincronizada'}
                </span>
              </span>
              <span className="src-actions">
                <button className="btn btn-secondary sm" disabled={!!busy} onClick={() => void sync(s)}>
                  <Icon name="sync" size={18} /> Sincronizar
                </button>
                <ConfirmButton label="Tirar" confirm="Tirar esta fonte? As músicas já importadas ficam." danger onConfirm={() => lib.setSources((ls) => ls.filter((x) => x.id !== s.id))} />
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="src-add" role="group" aria-label="Adicionar fonte">
        {canPickFolder() ? (
          <button className="btn btn-secondary" disabled={!!busy} onClick={() => void addFolder()}>
            <Icon name="folder" size={18} /> Pasta do computador
          </button>
        ) : (
          <label className="file btn btn-secondary">
            <input
              ref={dirInput}
              type="file"
              multiple
              {...({ webkitdirectory: '' } as object)}
              disabled={!!busy}
              onChange={(e) => {
                const files = e.target.files;
                if (files?.length) void run('Pasta', async () => entriesFromFileList(files));
                e.target.value = '';
              }}
            />
            <Icon name="folder" size={18} /> Importar uma pasta
          </label>
        )}
        <button className={`btn btn-secondary${adding === 'url' ? ' on' : ''}`} aria-expanded={adding === 'url'} disabled={!!busy} onClick={() => setAdding(adding === 'url' ? null : 'url')}>
          <Icon name="link" size={18} /> Endereço (URL)
        </button>
        <button className={`btn btn-secondary${adding === 'drive' ? ' on' : ''}`} aria-expanded={adding === 'drive'} disabled={!!busy} onClick={() => setAdding(adding === 'drive' ? null : 'drive')}>
          <Icon name="cloud" size={18} /> Google Drive
        </button>
      </div>
      {!canPickFolder() && <p className="hint">Neste navegador a pasta é lida uma vez (sem sincronizar depois). No Chrome ou Edge do computador ela fica salva.</p>}

      {adding === 'url' && <UrlForm onAdd={(url) => void add({ kind: 'url', name: url.replace(/^https?:\/\//, ''), url })} />}
      {adding === 'drive' && <DriveForm onAdd={(folderId, name) => void add({ kind: 'drive', name, folderId })} onError={(text) => setMsg({ ok: false, text })} />}

      {busy && (
        <p className="hint" role="status">
          {busy}
        </p>
      )}
      {msg && <p className={`${msg.ok ? 'ok' : 'error'} pre`}>{msg.text}</p>}
    </details>
  );
}

function UrlForm({ onAdd }: { onAdd: (url: string) => void }) {
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  return (
    <form
      className="sub-form"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const u = new URL(normalizeUrl(url));
          if (!/^https?:$/.test(u.protocol)) throw new Error();
          onAdd(u.href);
        } catch {
          setErr('Endereço inválido. Confira o que foi digitado (ex.: gist.github.com/usuario/código).');
        }
      }}
    >
      <Field label="Endereço" grow>
        <input id="src-url" type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={url} onChange={(e) => (setUrl(e.target.value), setErr(''))} placeholder="gist.github.com/…" />
      </Field>
      <button className="btn btn-primary" type="submit">
        Adicionar e sincronizar
      </button>
      {err && <p className="error">{err}</p>}
      <p className="hint">Aceita um link de gist, de um arquivo (.pbtab.json, PDF ou MusicXML), de uma página que lista arquivos ou de um índice JSON. Pode digitar sem o https://.</p>
      <details className="help">
        <summary>Usar uma pasta do computador por link</summary>
        <p className="hint">
          Abra um terminal dentro da pasta e rode <code>npx http-server --cors</code>. Depois use o endereço <code>http://localhost:8080/</code>.
        </p>
      </details>
    </form>
  );
}

function DriveForm({ onAdd, onError }: { onAdd: (folderId: string, name: string) => void; onError: (m: string) => void }) {
  const [link, setLink] = useState('');
  const [clientId, setClientId] = useState(googleClientId);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="sub-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const id = driveFolderId(link);
        if (!id) return onError('Cole o link da pasta do Drive (drive.google.com/drive/folders/…).');
        setGoogleClientId(clientId);
        setBusy(true);
        try {
          onAdd(id, `Drive: ${await driveFolderName(id)}`);
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Não consegui abrir a pasta do Drive.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Link da pasta" grow>
        <input id="src-drive" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" />
      </Field>
      <Field label="Client ID do Google" grow>
        <input id="src-client" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="…apps.googleusercontent.com" />
      </Field>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Entrando no Google…' : 'Entrar e sincronizar'}
      </button>
      <details className="help">
        <summary>Como conseguir o Client ID (uma vez, para a fanfarra toda)</summary>
        <ol>
          <li>
            Em <code>console.cloud.google.com</code>, crie um projeto e ative a <b>Google Drive API</b>.
          </li>
          <li>Em “Tela de consentimento OAuth”, escolha “Externo”, preencha o nome do app e adicione os e-mails da fanfarra como usuários de teste.</li>
          <li>
            Em “Credenciais → Criar credenciais → ID do cliente OAuth”, tipo <b>Aplicativo da Web</b>, com a origem autorizada onde o app roda (ex.: <code>https://damicolucas.github.io</code>).
          </li>
          <li>Copie o ID (termina em .apps.googleusercontent.com) e cole aqui. O app só lê arquivos; nada é alterado no Drive.</li>
        </ol>
      </details>
    </form>
  );
}

/**
 * Fontes de músicas: uma pasta do computador, um endereço (URL) ou uma pasta do
 * Google Drive de onde o app puxa arranjos (.pbtab.json, repertórios) e partituras
 * (PDF, MusicXML). "Sincronizar" importa só o que é novo ou mudou.
 */

export type SourceKind = 'folder' | 'url' | 'drive';

export interface Source {
  id: string;
  kind: SourceKind;
  name: string;
  /** Pasta do computador (File System Access API). Fica salva no IndexedDB. */
  handle?: FileSystemDirectoryHandle;
  /** Endereço da lista (página de pasta, JSON de índice ou um arquivo). */
  url?: string;
  /** ID da pasta do Google Drive. */
  folderId?: string;
  lastSync?: number;
  /** Arquivo → versão já importada (data/tamanho). Evita reconverter o que não mudou. */
  seen?: Record<string, string>;
}

export interface SourceEntry {
  path: string;
  /** Versão conhecida sem baixar (pasta, Drive); na URL vem do download. */
  version?: string;
  load: () => Promise<{ file: File; version: string }>;
}

const SUPPORTED = /\.(pbtab\.json|json|pdf|musicxml|mxl|xml|mscz|mscx)$/i;

/** Arquivo que o app sabe ler? */
export const isSupported = (name: string) => SUPPORTED.test(name) && !/(^|\/)\./.test(name);

/** Links para arquivos suportados numa página de pasta (ex.: `npx http-server`, `python -m http.server`). */
export function linksFromHtml(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#?]+)[^"']*["']/gi)) {
    const href = decodeEntities(m[1]!);
    if (!isSupported(decodeURIComponent(href))) continue;
    try {
      out.add(new URL(href, base).href);
    } catch {
      /* link inválido */
    }
  }
  return [...out];
}

const decodeEntities = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');

/**
 * Índice em JSON: `["a.pbtab.json", "b.pdf"]` ou `{ "files": [...] }` (ou "songs").
 * Devolve null quando o JSON é uma música ou repertório (e não um índice).
 */
export function urlsFromIndex(data: unknown, base: string): string[] | null {
  const list = Array.isArray(data) ? data : data && typeof data === 'object' ? ((data as { files?: unknown }).files ?? (data as { songs?: unknown }).songs) : undefined;
  if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) return null;
  return (list as string[]).filter((x) => isSupported(x.split('?')[0]!)).map((x) => new URL(x, base).href);
}

/** ID da pasta a partir do link do Drive (ou o próprio ID colado). */
export function driveFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) ?? s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1]!;
  return /^[\w-]{10,}$/.test(s) ? s : null;
}

export const fileName = (path: string) => decodeURIComponent(path.split('/').pop()!.split('?')[0]!);

/* ---------- pasta do computador ---------- */

type PermHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
  values: () => AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
};

export const canPickFolder = () => typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

export async function pickFolder(): Promise<FileSystemDirectoryHandle> {
  return (window as unknown as { showDirectoryPicker: (o: { mode: 'read'; id?: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: 'read', id: 'pbtab-musicas' });
}

/** Pede de novo a permissão de leitura (o navegador esquece ao fechar). Precisa de clique. */
export async function ensureFolderPermission(h: FileSystemDirectoryHandle): Promise<boolean> {
  const p = h as PermHandle;
  if (!p.queryPermission) return true;
  if ((await p.queryPermission({ mode: 'read' })) === 'granted') return true;
  return (await p.requestPermission?.({ mode: 'read' })) === 'granted';
}

export async function listFolder(h: FileSystemDirectoryHandle, prefix = '', depth = 0): Promise<SourceEntry[]> {
  const out: SourceEntry[] = [];
  for await (const e of (h as PermHandle).values()) {
    const path = prefix + e.name;
    if (e.kind === 'directory') {
      if (depth < 3 && !e.name.startsWith('.')) out.push(...(await listFolder(e as FileSystemDirectoryHandle, `${path}/`, depth + 1)));
    } else if (isSupported(e.name)) {
      const fh = e as FileSystemFileHandle;
      const f = await fh.getFile();
      const version = `${f.lastModified}:${f.size}`;
      out.push({ path, version, load: async () => ({ file: f, version }) });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path, 'pt-BR'));
}

/** Pastas escolhidas por `<input webkitdirectory>` (navegadores sem a API de pastas). */
export function entriesFromFileList(files: FileList): SourceEntry[] {
  return Array.from(files)
    .filter((f) => isSupported(f.name))
    .map((f) => {
      const version = `${f.lastModified}:${f.size}`;
      return { path: f.webkitRelativePath || f.name, version, load: async () => ({ file: f, version }) };
    });
}

/* ---------- endereço (URL) ---------- */

export const stripBom = (t: string) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);

/** Resumo do que chegou, para a mensagem de erro dizer algo útil. */
export function describeText(t: string): string {
  const head = t.slice(0, 40).replace(/\s+/g, ' ');
  return `recebi ${t.length} caracteres${t.length ? `, começando com “${head}”` : ''}`;
}

function xhrText(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(x.responseText) : reject(new Error(String(x.status))));
    x.onerror = () => reject(new Error('rede'));
    x.send();
  });
}

/** `new File` só existe a partir do Chrome 38: nos antigos, um Blob com nome. */
export function makeFile(parts: BlobPart[], name: string, type: string): File {
  try {
    return withText(new File(parts, name, { type }), parts);
  } catch {
    const b = new Blob(parts, { type }) as Blob & { name: string; lastModified: number };
    b.name = name;
    b.lastModified = Date.now();
    return withText(b as File, parts);
  }
}

function withText(f: File, parts: BlobPart[]): File {
  if (parts.length === 1 && typeof parts[0] === 'string') (f as File & { pbtabText?: string }).pbtabText = parts[0];
  return f;
}

/**
 * Deixa o endereço digitável num aparelho pequeno: aceita sem "https://" e troca a
 * página de um gist (gist.github.com/usuario/id) pelo conteúdo bruto mais recente.
 */
export function normalizeUrl(input: string): string {
  let u = input.trim();
  if (!u) return u;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `https://${u}`;
  const gist = /^https?:\/\/gist\.github\.com\/([^/?#]+)\/([0-9a-f]{20,})\/?(?:[?#].*)?$/i.exec(u);
  if (gist) return `https://gist.githubusercontent.com/${gist[1]}/${gist[2]}/raw/`;
  return u;
}

async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch {
    throw new Error(
      `Não consegui acessar ${url}. Se for uma pasta do seu computador, sirva com CORS liberado (ex.: “npx http-server --cors” dentro da pasta) e use o endereço http://localhost:8080/.`,
    );
  }
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}.`);
  return r;
}

const versionOf = (r: Response, size: number) => r.headers.get('etag') ?? r.headers.get('last-modified') ?? `size:${size}`;

function urlEntry(url: string, first?: Response): SourceEntry {
  return {
    path: url,
    load: async () => {
      const r = first ?? (await fetchOk(url));
      first = undefined;
      const blob = await r.blob();
      return { file: makeFile([blob], fileName(url), blob.type), version: versionOf(r, blob.size) };
    },
  };
}

/** Lê o endereço: página de pasta, índice JSON ou um arquivo só. */
export async function listUrl(url: string): Promise<SourceEntry[]> {
  const r = await fetchOk(url, { cache: 'no-cache' });
  const type = r.headers.get('content-type') ?? '';
  const base = r.url || url;
  if (type.includes('html')) {
    const links = linksFromHtml(await r.text(), base);
    if (!links.length) throw new Error('A página não tem links para .pbtab.json, PDF ou MusicXML.');
    return links.map((u) => urlEntry(u));
  }
  let sniff = !type.includes('json') && !/\.json(\?|$)/i.test(url) && type.includes('text/plain') ? stripBom(await r.text()) : null;
  if (sniff !== null && !/^\s*[[{]/.test(sniff)) {
    const again = stripBom(await xhrText(base).catch(() => ''));
    if (!/^\s*[[{]/.test(again)) throw new Error(`Não reconheci o conteúdo desse endereço (${describeText(sniff)}).`);
    sniff = again;
  }
  if (sniff !== null || type.includes('json') || /\.json(\?|$)/i.test(url)) {
    let text = stripBom(sniff ?? (await r.text()));
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      // navegadores antigos: o fetch emulado às vezes devolve o texto torto; o XHR puro é o mais confiável
      try {
        text = stripBom(await xhrText(base));
        data = JSON.parse(text);
      } catch {
        throw new Error(`${url} não é um JSON válido (${describeText(text)}).`);
      }
    }
    const urls = urlsFromIndex(data, base);
    if (urls) return urls.map((u) => urlEntry(u));
    const version = versionOf(r, text.length);
    return [{ path: url, load: async () => ({ file: makeFile([text], fileName(url).endsWith('.json') ? fileName(url) : 'musica.pbtab.json', 'application/json'), version }) }];
  }
  if (isSupported(fileName(url))) return [urlEntry(url, r)];
  throw new Error('Não reconheci o conteúdo desse endereço.');
}

/* ---------- Google Drive ---------- */

const GIS = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const CLIENT_KEY = 'pbtab.googleClientId';
let token: { value: string; until: number } | null = null;

export function googleClientId(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID;
  try {
    return localStorage.getItem(CLIENT_KEY) || env || '';
  } catch {
    return env || '';
  }
}
export function setGoogleClientId(id: string) {
  try {
    localStorage.setItem(CLIENT_KEY, id.trim());
  } catch {
    /* sem armazenamento */
  }
}

interface Gis {
  accounts: { oauth2: { initTokenClient: (o: { client_id: string; scope: string; callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void; error_callback?: (e: { type: string }) => void }) => { requestAccessToken: () => void } } };
}

function loadGis(): Promise<Gis> {
  const g = (window as unknown as { google?: Gis }).google;
  if (g?.accounts) return Promise.resolve(g);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS;
    s.async = true;
    s.onload = () => resolve((window as unknown as { google: Gis }).google);
    s.onerror = () => reject(new Error('Não consegui carregar o login do Google (sem internet ou bloqueado).'));
    document.head.appendChild(s);
  });
}

async function driveToken(): Promise<string> {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const clientId = googleClientId();
  if (!clientId) throw new Error('Falta o “Client ID” do Google. Veja como criar em Fontes → Google Drive.');
  const gis = await loadGis();
  return new Promise((resolve, reject) => {
    gis.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (r) => {
          if (!r.access_token) return reject(new Error(`O Google não liberou o acesso (${r.error ?? 'cancelado'}).`));
          token = { value: r.access_token, until: Date.now() + (r.expires_in ?? 3600) * 1000 };
          resolve(r.access_token);
        },
        error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'Janela do Google fechada antes de liberar.' : `Login do Google falhou (${e.type}).`)),
      })
      .requestAccessToken();
  });
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
}

async function driveGet(path: string, t: string): Promise<Response> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/${path}`, { headers: { Authorization: `Bearer ${t}` } });
  if (r.status === 401) token = null;
  if (!r.ok) throw new Error(r.status === 404 ? 'Pasta não encontrada no Drive (confira o link e se sua conta tem acesso).' : `O Drive respondeu ${r.status}.`);
  return r;
}

export async function listDrive(folderId: string, prefix = '', depth = 0): Promise<SourceEntry[]> {
  const t = await driveToken();
  const out: SourceEntry[] = [];
  let page: string | undefined;
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const r = await driveGet(`files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${page}` : ''}`, t);
    const body = (await r.json()) as { files: DriveFile[]; nextPageToken?: string };
    for (const f of body.files) {
      const path = prefix + f.name;
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        if (depth < 3) out.push(...(await listDrive(f.id, `${path}/`, depth + 1)));
      } else if (isSupported(f.name)) {
        const version = `${f.modifiedTime ?? ''}:${f.size ?? ''}`;
        out.push({
          path,
          version,
          load: async () => {
            const res = await driveGet(`files/${f.id}?alt=media&supportsAllDrives=true`, await driveToken());
            return { file: makeFile([await res.blob()], f.name, f.mimeType), version };
          },
        });
      }
    }
    page = body.nextPageToken;
  } while (page);
  return out.sort((a, b) => a.path.localeCompare(b.path, 'pt-BR'));
}

/** Nome da pasta no Drive (para mostrar na lista de fontes). */
export async function driveFolderName(folderId: string): Promise<string> {
  const r = await driveGet(`files/${folderId}?fields=name&supportsAllDrives=true`, await driveToken());
  return ((await r.json()) as { name: string }).name;
}

export async function listSource(s: Source): Promise<SourceEntry[]> {
  if (s.kind === 'folder') {
    if (!s.handle) throw new Error('Pasta sem permissão salva. Remova e adicione de novo.');
    if (!(await ensureFolderPermission(s.handle))) throw new Error('Sem permissão para ler a pasta.');
    return listFolder(s.handle);
  }
  if (s.kind === 'url') return listUrl(s.url!);
  return listDrive(s.folderId!);
}

/* ---------- sincronizar ---------- */

export interface SyncResult {
  songs: import('@pbtab/core').Arrangement[];
  setlists: import('./store').Setlist[];
  seen: Record<string, string>;
  added: string[];
  skipped: number;
  errors: string[];
}

/** Importa o que é novo ou mudou desde a última vez (pelo `seen`). */
export async function syncEntries(entries: SourceEntry[], seen: Record<string, string>, progress?: (done: number, total: number, path: string) => void): Promise<SyncResult> {
  const { importAnyFile } = await import('./importer');
  const res: SyncResult = { songs: [], setlists: [], seen: { ...seen }, added: [], skipped: 0, errors: [] };
  let i = 0;
  for (const e of entries) {
    progress?.(i++, entries.length, e.path);
    if (e.version && seen[e.path] === e.version) {
      res.skipped++;
      continue;
    }
    try {
      const { file, version } = await e.load();
      if (seen[e.path] === version) {
        res.skipped++;
        continue;
      }
      const got = await importAnyFile(file);
      res.songs.push(...got.songs);
      res.setlists.push(...(got.setlists ?? []));
      res.added.push(...got.songs.map((s) => s.title));
      res.seen[e.path] = version;
    } catch (err) {
      res.errors.push(`${fileName(e.path)}: ${err instanceof Error ? err.message : 'não consegui ler.'}`);
    }
  }
  progress?.(entries.length, entries.length, '');
  return res;
}

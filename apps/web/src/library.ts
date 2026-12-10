import { parseArrangement, stringifyArrangement, type Arrangement } from '@pbtab/core';
import type { Setlist } from './store';
import { describeText, stripBom } from './sources';

/** Arquivo de repertório: a lista e as músicas dela juntas, para mandar a outra pessoa. */
export interface SetlistBundle {
  kind: 'pbtab-setlist';
  version: 1;
  setlist: Setlist;
  songs: unknown[];
}

/** Biblioteca inteira: várias músicas e vários repertórios (ex.: a base da fanfarra). */
export interface LibraryBundle {
  kind: 'pbtab-library';
  version: 1;
  name?: string;
  /** Impressões (songHash) de versões anteriores de cada música: se a do aparelho for uma delas, pode atualizar. */
  previous?: Record<string, string[]>;
  setlists: Setlist[];
  songs: unknown[];
}

export interface LibraryFile {
  songs: Arrangement[];
  setlists: Setlist[];
}

function cleanSetlist(s: Setlist, ids: Set<string>): Setlist {
  const items = (Array.isArray(s.items) ? s.items : []).filter((i) => typeof i?.arrangementId === 'string' && ids.has(i.arrangementId)).map((i) => ({ arrangementId: i.arrangementId }));
  return { id: String(s.id || `rep-${Date.now().toString(36)}`), name: String(s.name || 'Repertório'), items };
}

/** Texto do arquivo; os criados a partir de texto (links) já o trazem pronto. */
const fileText = (file: File) => (file as File & { pbtabText?: string }).pbtabText ?? file.text();

/** Lê um .pbtab.json (uma música) ou um arquivo de repertório. */
export function parseLibraryJson(text: string): LibraryFile {
  let data: unknown;
  try {
    data = JSON.parse(stripBom(text));
  } catch {
    throw new Error(`O arquivo não é um JSON válido (${describeText(text)}).`);
  }
  const kind = data && typeof data === 'object' ? (data as { kind?: unknown }).kind : undefined;
  if (kind === 'pbtab-setlist') {
    const b = data as SetlistBundle;
    if (!b.setlist || !Array.isArray(b.setlist.items) || !Array.isArray(b.songs)) throw new Error('Arquivo de repertório incompleto.');
    const songs = b.songs.map((s) => parseArrangement(s));
    return { songs, setlists: [cleanSetlist(b.setlist, new Set(songs.map((s) => s.id)))] };
  }
  if (kind === 'pbtab-library') {
    const b = data as LibraryBundle;
    if (!Array.isArray(b.songs)) throw new Error('Arquivo de biblioteca incompleto.');
    const songs = b.songs.map((s) => parseArrangement(s));
    const ids = new Set(songs.map((s) => s.id));
    return { songs, setlists: (Array.isArray(b.setlists) ? b.setlists : []).map((s) => cleanSetlist(s, ids)) };
  }
  return { songs: [parseArrangement(data)], setlists: [] };
}

export async function readLibraryFile(file: File): Promise<LibraryFile> {
  return parseLibraryJson(await fileText(file));
}

export async function readArrangementFile(file: File): Promise<Arrangement> {
  return parseArrangement(await fileText(file));
}

type Downloads = { save: (r: { filename: string; data: string | Blob }) => Promise<unknown> };
let downloads: Promise<Downloads | null> | null = null;
/** Dentro do Claude o arquivo sai pelo "salvar" da página; fora dele, pelo download do navegador. */
function claudeDownloads(): Promise<Downloads | null> {
  const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (!c?.use) return Promise.resolve(null);
  downloads ??= c.use('downloads').then((d) => (d as Downloads | null) ?? null, () => null);
  return downloads;
}

/** Salva um arquivo no aparelho. Devolve uma mensagem de erro, ou null se deu certo. */
export async function saveFile(name: string, data: string | Blob, type = 'application/json'): Promise<string | null> {
  const d = await claudeDownloads();
  if (d) {
    try {
      await d.save({ filename: name, data });
      return null;
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'declined') return null;
      if (code === 'host_unavailable') return 'Este app não consegue salvar arquivos. Abra no navegador ou no computador para salvar.';
      if (code === 'rate_limited') return 'Já tem um arquivo esperando confirmação. Confirme ou feche e tente de novo.';
      return 'Não deu para salvar o arquivo aqui.';
    }
  }
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return null;
}

function download(name: string, text: string) {
  return saveFile(name, text);
}

/** Baixa o arranjo como .pbtab.json. */
export function downloadArrangement(arr: Arrangement) {
  return download(`${arr.id}.pbtab.json`, stringifyArrangement(arr));
}

/** Baixa o repertório com todas as músicas dele. */
export function downloadSetlist(setlist: Setlist, songs: Arrangement[]) {
  const used = setlist.items.map((i) => songs.find((s) => s.id === i.arrangementId)).filter((s): s is Arrangement => !!s);
  const unique = [...new Map(used.map((s) => [s.id, s])).values()];
  const bundle: SetlistBundle = { kind: 'pbtab-setlist', version: 1, setlist, songs: unique.map((s) => JSON.parse(stringifyArrangement(s)) as unknown) };
  const slug = fileSlug(setlist.name);
  return download(`${slug}.repertorio.pbtab.json`, JSON.stringify(bundle, null, 1));
}

/** Move o item `from` para a posição `to` (pura, para arrastar e para ↑/↓). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x!);
  return out;
}

/** Impressão curta e estável de uma música (FNV-1a do JSON canônico). */
export function songHash(a: Arrangement): string {
  const text = stringifyArrangement(a);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Nome de arquivo sem acento nem espaço ("Carnaval 2027" → "carnaval-2027"). */
export function fileSlug(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'repertorio';
}

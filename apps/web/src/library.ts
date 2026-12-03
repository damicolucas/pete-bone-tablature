import { parseArrangement, stringifyArrangement, type Arrangement } from '@pbtab/core';
import type { Setlist } from './store';

/** Arquivo de repertório: a lista e as músicas dela juntas, para mandar a outra pessoa. */
export interface SetlistBundle {
  kind: 'pbtab-setlist';
  version: 1;
  setlist: Setlist;
  songs: unknown[];
}

export interface LibraryFile {
  songs: Arrangement[];
  setlist?: Setlist;
}

/** Lê um .pbtab.json (uma música) ou um arquivo de repertório. */
export function parseLibraryJson(text: string): LibraryFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (data && typeof data === 'object' && (data as { kind?: unknown }).kind === 'pbtab-setlist') {
    const b = data as SetlistBundle;
    if (!b.setlist || !Array.isArray(b.setlist.items) || !Array.isArray(b.songs)) throw new Error('Arquivo de repertório incompleto.');
    const songs = b.songs.map((s) => parseArrangement(s));
    const ids = new Set(songs.map((s) => s.id));
    const items = b.setlist.items.filter((i) => typeof i?.arrangementId === 'string' && ids.has(i.arrangementId)).map((i) => ({ arrangementId: i.arrangementId }));
    return { songs, setlist: { id: String(b.setlist.id || `rep-${Date.now().toString(36)}`), name: String(b.setlist.name || 'Repertório'), items } };
  }
  return { songs: [parseArrangement(data)] };
}

export async function readLibraryFile(file: File): Promise<LibraryFile> {
  return parseLibraryJson(await file.text());
}

export async function readArrangementFile(file: File): Promise<Arrangement> {
  return parseArrangement(await file.text());
}

function download(name: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Baixa o arranjo como .pbtab.json. */
export function downloadArrangement(arr: Arrangement) {
  download(`${arr.id}.pbtab.json`, stringifyArrangement(arr));
}

/** Baixa o repertório com todas as músicas dele. */
export function downloadSetlist(setlist: Setlist, songs: Arrangement[]) {
  const used = setlist.items.map((i) => songs.find((s) => s.id === i.arrangementId)).filter((s): s is Arrangement => !!s);
  const unique = [...new Map(used.map((s) => [s.id, s])).values()];
  const bundle: SetlistBundle = { kind: 'pbtab-setlist', version: 1, setlist, songs: unique.map((s) => JSON.parse(stringifyArrangement(s)) as unknown) };
  const slug = setlist.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'repertorio';
  download(`${slug}.repertorio.pbtab.json`, JSON.stringify(bundle, null, 1));
}

/** Move o item `from` para a posição `to` (pura, para arrastar e para ↑/↓). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x!);
  return out;
}

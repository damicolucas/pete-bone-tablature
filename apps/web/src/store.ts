import { parseArrangement, type Arrangement } from '@pbtab/core';
import turma from '@pbtab/core/fixtures/turma-do-funil-trombone.json';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Repertório: lista com nome e as músicas na ordem em que o grupo toca. */
export interface Setlist {
  id: string;
  name: string;
  items: { arrangementId: string }[];
}

const SONGS = 'pbtab.library.v1';
const SETLISTS = 'pbtab.setlists.v1';

/** Músicas que vêm com o app. */
export const BUILTIN: Arrangement[] = [parseArrangement(turma)];

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sem armazenamento (aba anônima, cheio): vale só nesta sessão */
  }
}

function loadSongs(): Arrangement[] {
  const saved = read<unknown[]>(SONGS, []);
  const list: Arrangement[] = [];
  for (const x of saved) {
    try {
      list.push(parseArrangement(x));
    } catch {
      /* arquivo antigo/corrompido: ignora */
    }
  }
  const ids = new Set(list.map((a) => a.id));
  return [...list, ...BUILTIN.filter((b) => !ids.has(b.id))];
}

/** Biblioteca local: músicas e repertórios, salvos neste aparelho. */
export function useLibrary() {
  const [songs, setSongs] = useState<Arrangement[]>(loadSongs);
  const [setlists, setSetlists] = useState<Setlist[]>(() => read<Setlist[]>(SETLISTS, []));
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => write(SONGS, songs), 300);
    return () => clearTimeout(t);
  }, [songs]);
  useEffect(() => write(SETLISTS, setlists), [setlists]);

  const upsert = useCallback((a: Arrangement) => setSongs((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a])), []);
  const upsertMany = useCallback((items: Arrangement[]) => setSongs((list) => [...list.filter((x) => !items.some((i) => i.id === x.id)), ...items]), []);
  const remove = useCallback((id: string) => {
    setSongs((list) => list.filter((x) => x.id !== id));
    setSetlists((ls) => ls.map((l) => ({ ...l, items: l.items.filter((i) => i.arrangementId !== id) })));
  }, []);

  return { songs, setlists, setSetlists, upsert, upsertMany, remove };
}
export type Library = ReturnType<typeof useLibrary>;

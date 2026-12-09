import { mergeDraftVoices, parseArrangement, type Arrangement } from '@pbtab/core';
import { useCallback, useEffect, useState } from 'react';
import { idbAvailable, idbGet, idbSet } from './idb';
import { parseLibraryJson, songHash } from './library';
import type { Source } from './sources';

/** Repertório: lista com nome e as músicas na ordem em que o grupo toca. */
export interface Setlist {
  id: string;
  name: string;
  items: { arrangementId: string }[];
}

const SONGS = 'pbtab.library.v1';
const SETLISTS = 'pbtab.setlists.v1';
const SOURCES = 'pbtab.sources.v1';
const HASHES = 'pbtab.preload.hashes';

/**
 * Músicas que vêm com o app. Vazio: o app publicado não leva música de ninguém;
 * as da fanfarra entram pelo arquivo da biblioteca (Importar ou Fontes de músicas).
 * A Turma do Funil fica só como música de teste em packages/core/fixtures.
 */
export const BUILTIN: Arrangement[] = [];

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

function parseSongs(saved: unknown[]): Arrangement[] {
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

/** Grava em IndexedDB; sem ele (aba anônima), cai para o localStorage. */
async function persist(key: string, value: unknown) {
  if (await idbAvailable()) await idbSet(key, value);
  else write(key, value);
}

/**
 * Biblioteca local: músicas, repertórios e fontes, salvos neste aparelho.
 * Começa com o que estiver no localStorage (versões antigas do app) e, ao abrir
 * o IndexedDB, passa a usar o que está lá — migrando na primeira vez.
 */
export function useLibrary() {
  const [songs, setSongs] = useState<Arrangement[]>(() => parseSongs(read<unknown[]>(SONGS, [])));
  const [setlists, setSetlists] = useState<Setlist[]>(() => read<Setlist[]>(SETLISTS, []));
  const [sources, setSources] = useState<Source[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [s, l, f] = await Promise.all([idbGet<unknown[]>(SONGS), idbGet<Setlist[]>(SETLISTS), idbGet<Source[]>(SOURCES)]);
      if (!alive) return;
      let songsNow = s ? parseSongs(s) : null;
      let setlistsNow = l ?? null;
      // biblioteca embutida na página (ex.: a base da fanfarra). Cada versão nova entra uma vez:
      // músicas novas chegam; as que a pessoa não mexeu desde a versão anterior são atualizadas;
      // as editadas no aparelho ficam como estão.
      const pre = (window as unknown as { __PBTAB_PRELOAD__?: { name?: string; previous?: Record<string, string[]> } }).__PBTAB_PRELOAD__;
      const mark = `pbtab.preload.${pre?.name ?? 'base'}`;
      if (pre && !(await idbGet<boolean>(mark)) && !read(mark, false)) {
        try {
          const lib = parseLibraryJson(JSON.stringify(pre));
          const seen = { ...((await idbGet<Record<string, string[]>>(HASHES)) ?? read<Record<string, string[]>>(HASHES, {})) };
          const known = (id: string) => [...(pre.previous?.[id] ?? []), ...(seen[id] ?? [])];
          const baseSongs = songsNow ?? parseSongs(read<unknown[]>(SONGS, []));
          const builtinIds = new Set(BUILTIN.map((b) => b.id));
          const untouched = (x: Arrangement) => (builtinIds.has(x.id) && JSON.stringify(x) === JSON.stringify(BUILTIN.find((b) => b.id === x.id))) || known(x.id).includes(songHash(x));
          const incoming = new Map(lib.songs.map((n) => [n.id, n]));
          songsNow = baseSongs.map((x) => (incoming.has(x.id) && untouched(x) ? incoming.get(x.id)! : x));
          const have = new Set(baseSongs.map((x) => x.id));
          songsNow.push(...lib.songs.filter((n) => !have.has(n.id)));
          for (const n of lib.songs) seen[n.id] = [...new Set([...(seen[n.id] ?? []), songHash(n)])];
          void idbSet(HASHES, seen);
          write(HASHES, seen);
          const baseLists = setlistsNow ?? read<Setlist[]>(SETLISTS, []);
          setlistsNow = [...baseLists, ...lib.setlists.filter((n) => !baseLists.some((o) => o.id === n.id))];
          void idbSet(mark, true);
          write(mark, true);
        } catch {
          /* embutido inválido: ignora */
        }
      }
      if (songsNow) setSongs(songsNow);
      if (setlistsNow) setSetlists(setlistsNow);
      if (f) setSources(f);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void persist(SONGS, songs.map((a) => JSON.parse(JSON.stringify(a)) as unknown)), 300);
    return () => clearTimeout(t);
  }, [songs, ready]);
  useEffect(() => void (ready && persist(SETLISTS, setlists)), [setlists, ready]);
  useEffect(() => void (ready && idbSet(SOURCES, sources)), [sources, ready]);

  const upsert = useCallback((a: Arrangement) => setSongs((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a])), []);
  const upsertMany = useCallback((items: Arrangement[]) => {
    const unique = [...new Map(items.map((i) => [i.id, i])).values()];
    setSongs((list) => [...list.filter((x) => !unique.some((i) => i.id === x.id)), ...unique]);
  }, []);
  /**
   * Junta o que veio de importação: caderno (ritmo provisório) de uma música que já
   * existe ganha só a voz que falta (trombone + trompete viram uma música só);
   * se a voz já existe, mantém a da biblioteca. O resto substitui pelo id.
   */
  const addImported = useCallback((items: Arrangement[]) => {
    setSongs((list) => {
      let out = [...list];
      for (const a of items) {
        const i = out.findIndex((x) => x.id === a.id);
        const old = out[i];
        if (old && a.rhythmPending) {
          const missing = a.voices.filter((v) => !old.voices.some((o) => o.instrument === v.instrument));
          let merged = old;
          for (const v of missing) merged = mergeDraftVoices(merged, { ...a, voices: [v], rhythmPending: a.rhythmPending.filter((p) => p.voiceId === v.id) });
          out[i] = merged;
          continue;
        }
        out = i >= 0 ? out.map((x, k) => (k === i ? a : x)) : [...out, a];
      }
      return out;
    });
  }, []);
  const remove = useCallback((id: string) => {
    setSongs((list) => list.filter((x) => x.id !== id));
    setSetlists((ls) => ls.map((l) => ({ ...l, items: l.items.filter((i) => i.arrangementId !== id) })));
  }, []);

  return { songs, setlists, setSetlists, sources, setSources, upsert, upsertMany, addImported, remove, ready };
}
export type Library = ReturnType<typeof useLibrary>;

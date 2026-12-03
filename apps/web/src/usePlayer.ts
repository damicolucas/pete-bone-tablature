import type { Arrangement, Voice } from '@pbtab/core';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Player, type PlayOptions } from './audio';

/** Player com destaque das notas dentro de `root` (cartão ou grade do editor, via data-note). */
export function usePlayer(root: RefObject<HTMLElement | null>) {
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState<string | null>(null);
  const active = useRef<Set<string>>(new Set());
  const player = useMemo(
    () =>
      new Player(
        (ids) => {
          const el = root.current;
          if (!el) return;
          for (const id of active.current) if (!ids.has(id)) el.querySelectorAll(`[data-note="${CSS.escape(id)}"]`).forEach((e) => e.classList.remove('on'));
          for (const id of ids) if (!active.current.has(id)) el.querySelectorAll(`[data-note="${CSS.escape(id)}"]`).forEach((e) => e.classList.add('on'));
          active.current = ids;
        },
        () => setPlaying(false),
        setCount,
      ),
    [root],
  );
  useEffect(() => () => player.stop(), [player]);
  const play = useCallback(
    (arr: Arrangement, voice: Voice, opts: PlayOptions) => {
      player.play(arr, voice, opts);
      setPlaying(true);
    },
    [player],
  );
  const stop = useCallback(() => {
    player.stop();
    setPlaying(false);
  }, [player]);
  const mix = useCallback((o: { metronome?: boolean; allVoices?: boolean }) => player.mix(o), [player]);
  return { playing, play, stop, count, mix };
}

/** "A (2ª vez)" para cada item da forma. */
export function formOptions(arr: Arrangement) {
  const names = new Map(arr.sections.map((s) => [s.id, s.name]));
  const total = new Map<string, number>();
  arr.form.forEach((id) => total.set(id, (total.get(id) ?? 0) + 1));
  const seen = new Map<string, number>();
  return arr.form.map((id, i) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    const name = names.get(id) ?? id;
    return { index: i, label: total.get(id)! > 1 ? `${name} (${n}ª vez)` : name };
  });
}

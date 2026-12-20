import { useEffect, useState } from 'react';

// Modo sol: tema claro de alto contraste para ler na rua. Vale para o app todo e fica guardado.
const KEY = 'pbtab.sun';
const listeners = new Set<(on: boolean) => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Aplica a classe na página (chamar cedo, antes de desenhar, para não piscar escuro). */
export function applySun(on = read()) {
  document.documentElement.classList.toggle('sun', on);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', on ? '#ffffff' : '#000000');
}

export function setSun(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* sem armazenamento: vale só agora */
  }
  applySun(on);
  listeners.forEach((l) => l(on));
}

export function useSun(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(read);
  useEffect(() => {
    listeners.add(setOn);
    return () => void listeners.delete(setOn);
  }, []);
  return [on, setSun];
}

/**
 * Mantém a tela acesa enquanto `active` (ex.: com a música aberta). Navegadores sem Wake Lock
 * simplesmente ignoram. O sistema solta a trava quando a aba some; ao voltar, pede de novo.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!active || !wl) return;
    let lock: { release(): Promise<void> } | null = null;
    let alive = true;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      wl.request('screen')
        .then((l) => (alive ? (lock = l) : void l.release()))
        .catch(() => {
          /* sem permissão (ex.: economia de bateria): segue sem */
        });
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

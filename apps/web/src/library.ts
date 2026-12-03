import { parseArrangement, stringifyArrangement, type Arrangement } from '@pbtab/core';
import bocas from '@pbtab/core/fixtures/bocas-malditas-trombone.json';

const KEY = 'pbtab.library.v1';

/** Músicas que vêm com o app. */
export const BUILTIN: Arrangement[] = [parseArrangement(bocas)];

/** Biblioteca local: fica só neste aparelho/navegador. */
export function loadLibrary(): Arrangement[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const list = (JSON.parse(raw) as unknown[]).map((x) => parseArrangement(x));
      const ids = new Set(list.map((a) => a.id));
      return [...list, ...BUILTIN.filter((b) => !ids.has(b.id))];
    }
  } catch {
    /* armazenamento indisponível ou arquivo antigo: segue com as músicas de fábrica */
  }
  return [...BUILTIN];
}

export function saveLibrary(list: Arrangement[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* sem armazenamento: a biblioteca vale só nesta sessão */
  }
}

export async function readArrangementFile(file: File): Promise<Arrangement> {
  return parseArrangement(await file.text());
}

/** Baixa o arranjo como .pbtab.json. */
export function downloadArrangement(arr: Arrangement) {
  const blob = new Blob([stringifyArrangement(arr)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${arr.id}.pbtab.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

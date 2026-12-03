import { parseArrangement, stringifyArrangement, type Arrangement } from '@pbtab/core';
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';

/** Link com a música dentro (comprimida no endereço). Não precisa de servidor. */
export function shareLink(arr: Arrangement): string {
  const base = location.href.split('#')[0];
  return `${base}#m=${compressToEncodedURIComponent(stringifyArrangement(arr))}`;
}

/** Lê uma música de um link #m=... (ou devolve null). */
export function readSharedFromHash(hash = location.hash): Arrangement | null {
  const m = /[#&]m=([^&]+)/.exec(hash);
  if (!m) return null;
  try {
    const json = decompressFromEncodedURIComponent(m[1]!);
    return json ? parseArrangement(json) : null;
  } catch {
    return null;
  }
}

/** Copia texto; se o navegador não deixar, devolve false para o app mostrar o texto. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

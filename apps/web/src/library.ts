import { parseArrangement, stringifyArrangement, type Arrangement } from '@pbtab/core';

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

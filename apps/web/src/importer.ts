import type { Arrangement, ImportResult } from '@pbtab/core';
import { readLibraryFile } from './library';
import { importMuseScoreFile, importMusicXmlFile, importPdfFile, kindOf } from './pdf';
import type { Setlist } from './store';

export interface Imported {
  songs: Arrangement[];
  setlists?: Setlist[];
  /** Relatório quando veio de partitura (PDF/MusicXML). */
  report?: ImportResult & { file: string };
}

/** Lê qualquer arquivo que o app entende: .pbtab.json, repertório, PDF (partitura ou caderno), MusicXML ou MuseScore. */
export async function importAnyFile(file: File): Promise<Imported> {
  const kind = kindOf(file);
  if (kind === 'pbtab') return readLibraryFile(file);
  const r = kind === 'pdf' ? await importPdfFile(file) : kind === 'musescore' ? await importMuseScoreFile(file) : await importMusicXmlFile(file);
  return { songs: [r.arrangement], setlists: [], report: { ...r, file: file.name } };
}

import type { ImportResult } from '@pbtab/core';

/**
 * Lê um PDF (partitura ou caderno da fanfarra) no próprio navegador (sem servidor).
 * O pdf.js roda na thread principal: assim o app funciona como arquivo único,
 * sem precisar servir o worker separado.
 */
export async function importPdfFile(file: File): Promise<ImportResult> {
  const [pdfjs, worker, { importAnyPdf }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs'),
    import('@pbtab/pdf-import'),
  ]);
  (globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, fontExtraProperties: true }).promise;
  try {
    // caderno da fanfarra (só números) ou partitura
    return await importAnyPdf(doc, file.name);
  } finally {
    void doc.destroy();
  }
}

/** Lê MusicXML (.musicxml, .xml) ou MusicXML comprimido (.mxl). */
export async function importMusicXmlFile(file: File): Promise<ImportResult> {
  const { importMusicXml } = await import('@pbtab/musicxml');
  return importMusicXml(new Uint8Array(await file.arrayBuffer()));
}

/** Lê o arquivo do MuseScore (.mscz ou .mscx). */
export async function importMuseScoreFile(file: File): Promise<ImportResult> {
  const { importMuseScore } = await import('@pbtab/musicxml');
  return importMuseScore(new Uint8Array(await file.arrayBuffer()));
}

export type ScoreKind = 'pdf' | 'musicxml' | 'musescore' | 'pbtab';

export function kindOf(file: File): ScoreKind {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return 'pdf';
  if (/\.(mxl|musicxml|xml)$/i.test(file.name)) return 'musicxml';
  if (/\.(mscz|mscx)$/i.test(file.name)) return 'musescore';
  return 'pbtab';
}

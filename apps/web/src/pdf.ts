import type { ImportResult } from '@pbtab/pdf-import';

/**
 * Lê um PDF de partitura no próprio navegador (sem servidor).
 * O pdf.js roda na thread principal: assim o app funciona como arquivo único,
 * sem precisar servir o worker separado.
 */
export async function importPdfFile(file: File): Promise<ImportResult> {
  const [pdfjs, worker, { importPdf }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs'),
    import('@pbtab/pdf-import'),
  ]);
  (globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    return await importPdf(doc);
  } finally {
    void doc.destroy();
  }
}

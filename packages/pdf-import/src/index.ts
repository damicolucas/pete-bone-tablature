import type { PDFDocumentProxy } from 'pdfjs-dist';
import { extractPage, type PageContent } from './extract';
import { cadernoToImport, looksLikeCaderno, readCaderno } from './caderno';
import { interpret, type ImportResult } from './interpret';

export type { Glyph, PageContent, Segment, Shape } from './extract';
export type { ImportIssue, ImportResult } from './interpret';
export { cadernoToImport, extractPage, interpret, looksLikeCaderno, readCaderno };
export type { CadernoRead } from './caderno';

/** Converte um PDF de partitura (gerado por programa) num arranjo. */
export async function importPdf(doc: PDFDocumentProxy): Promise<ImportResult> {
  const pages: PageContent[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage(await doc.getPage(i)));
  return interpret(pages);
}

/**
 * PDF qualquer: caderno da fanfarra (números, sem pauta) ou partitura.
 * Abra o documento com `fontExtraProperties: true` para ler os números dos cadernos.
 */
export async function importAnyPdf(doc: PDFDocumentProxy, fileName = ''): Promise<ImportResult & { kind: 'caderno' | 'partitura' }> {
  const pages: PageContent[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage(await doc.getPage(i)));
  if (looksLikeCaderno(pages)) return { ...cadernoToImport(pages, fileName), kind: 'caderno' };
  return { ...interpret(pages), kind: 'partitura' };
}

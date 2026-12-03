import type { PDFDocumentProxy } from 'pdfjs-dist';
import { extractPage, type PageContent } from './extract';
import { interpret, type ImportResult } from './interpret';

export type { Glyph, PageContent, Segment, Shape } from './extract';
export type { ImportIssue, ImportResult } from './interpret';
export { extractPage, interpret };

/** Converte um PDF de partitura (gerado por programa) num arranjo. */
export async function importPdf(doc: PDFDocumentProxy): Promise<ImportResult> {
  const pages: PageContent[] = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push(await extractPage(await doc.getPage(i)));
  return interpret(pages);
}

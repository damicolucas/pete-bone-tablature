import { A4, LYRE_CARD, renderCardSvg, type RenderOptions } from '@pbtab/card';
import { layoutCard, pickVoice, type Arrangement } from '@pbtab/core';
import { embeddedFontCss } from './fonts';

export interface PdfJob {
  songs: Arrangement[];
  voiceName: string;
  title: string;
  style: NonNullable<RenderOptions['style']>;
}

/** Cartões do repertório, um por página, na ordem do show (para ler no celular ou tablet na hora de tocar). */
export async function setlistPdf(job: PdfJob, onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; pages: number; skipped: string[] }> {
  const { jsPDF } = await import('jspdf');
  const fonts = await embeddedFontCss();
  const inst = job.songs.flatMap((s) => s.voices).find((v) => v.name === job.voiceName)?.instrument;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setProperties({ title: job.title });
  const skipped: string[] = [];
  let pages = 0;
  for (const [i, song] of job.songs.entries()) {
    const v = pickVoice(song, job.voiceName, inst);
    if (!v) {
      skipped.push(song.title);
      continue;
    }
    const l = layoutCard(song, v.id);
    const card = { ...l, title: `${i + 1}. ${l.title}` };
    // cartão de lira e A4 têm a mesma proporção: o que não cabe legível no cartão sai em A4
    const lyre = renderCardSvg(card, LYRE_CARD, { style: job.style });
    const svg = lyre.fits ? lyre.svg : renderCardSvg(card, A4, { style: job.style }).svg;
    const png = await rasterize(svg.replace(/^<svg([^>]*)>/, `<svg$1><style>${fonts}</style>`), 1240, 1754);
    if (pages++) pdf.addPage();
    pdf.addImage(png, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    onProgress?.(i + 1, job.songs.length);
  }
  return { blob: pdf.output('blob'), pages, skipped };
}

function rasterize(svg: string, w: number, h: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error('Não consegui desenhar um dos cartões.')));
    img.src = url;
  });
}

/** Folhas prontas (SVG de A4) num PDF, para imprimir de onde não dá para chamar a impressão. */
export async function pagesPdf(pages: string[], landscape: boolean, title: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const fonts = await embeddedFontCss();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait', compress: true });
  pdf.setProperties({ title });
  const [w, h] = landscape ? [297, 210] : [210, 297];
  // ~200 dpi: as marcas de corte e os traços finos saem nítidos
  const px = (mm: number) => Math.round((mm / 25.4) * 200);
  for (const [i, svg] of pages.entries()) {
    const img = await rasterize(svg.replace(/^<svg([^>]*)>/, `<svg$1><style>${fonts}</style>`), px(w), px(h));
    if (i) pdf.addPage('a4', landscape ? 'landscape' : 'portrait');
    pdf.addImage(img, 'JPEG', 0, 0, w, h, undefined, 'FAST');
  }
  return pdf.output('blob');
}

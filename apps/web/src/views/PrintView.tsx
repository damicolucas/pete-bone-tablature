import { A4, LYRE_CARD, renderCardSvg, renderSheetSvg, type SheetLayout } from '@pbtab/card';
import { layoutCard, type Arrangement, type CardLayout, pickVoice } from '@pbtab/core';
import { useMemo, useState } from 'react';
import { fileSlug, saveFile } from '../library';
import { pagesPdf } from '../setlistPdf';

export interface PrintJob {
  songs: Arrangement[];
  /** Nome da voz a imprimir (ex.: "Trombone"); música sem essa voz usa a 1ª. */
  voiceName: string;
  size: 'lyre' | 'a4';
  /** Numerar os cartões (repertório). */
  numbered?: boolean;
  title?: string;
  /** Nome da nota acima de cada número. */
  names?: boolean;
  /** Cartões de lira por folha: 4 (em pé), 6 ou 8 (deitada). */
  perSheet?: SheetLayout;
  /** Com compassos (padrão) ou resumida. */
  style?: 'full' | 'compact';
}

/** Folhas prontas para imprimir: 4 cartões de lira por A4 (com marcas de corte) ou A4 inteiro. */
export function PrintView({ job, onClose }: { job: PrintJob; onClose: () => void }) {
  const { pages, landscape } = useMemo(() => {
    const inst = job.songs.flatMap((s) => s.voices).find((v) => v.name === job.voiceName)?.instrument;
    // música sem essa voz: usa a do mesmo instrumento; sem o instrumento, fica de fora (o número continua)
    const layouts: CardLayout[] = job.songs.flatMap((s, i) => {
      const v = pickVoice(s, job.voiceName, inst);
      if (!v) return [];
      const l = layoutCard(s, v.id);
      return [job.numbered ? { ...l, title: `${i + 1}. ${l.title}` } : l];
    });
    if (job.size === 'a4') return { pages: layouts.map((l) => renderCardSvg(l, A4, { names: job.names, style: job.style }).svg), landscape: false };
    const r = renderSheetSvg(layouts, LYRE_CARD, { names: job.names, perSheet: job.perSheet ?? 4, style: job.style });
    return { pages: r.svg.split('\n'), landscape: r.landscape };
  }, [job]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const savePdf = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const blob = await pagesPdf(pages, landscape, job.title ?? 'Cartões');
      setMsg(await saveFile(`${fileSlug(job.title ?? 'cartoes')}-${fileSlug(job.voiceName)}-impressao.pdf`, blob, 'application/pdf'));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Não consegui montar o PDF.');
    }
    setBusy(false);
  };
  return (
    <div className={`print-view${landscape ? ' landscape' : ''}`}>
      {landscape && <style>{'@page { size: A4 landscape; margin: 0; }'}</style>}
      <div className="row no-print">
        <button className="btn btn-primary" disabled={busy} onClick={() => void savePdf()}>
          {busy ? 'Montando o PDF…' : 'Salvar PDF para imprimir'}
        </button>
        <button className="btn btn-secondary" onClick={() => window.print()}>
          Imprimir direto
        </button>
        <button className="btn btn-secondary" onClick={onClose}>
          Voltar
        </button>
        <span className="hint">
          {job.title ? `${job.title}: ` : ''}
          {pages.length} folha(s) A4{landscape ? ' deitada(s)' : ''}, {job.size === 'lyre' ? `${job.perSheet ?? 4} cartões de 7,07 × 10 cm por folha, recorte pelas marcas` : 'uma música por folha'}. Ao imprimir, use “Tamanho real / 100%”, margens “Nenhuma”{landscape ? ' e orientação “Paisagem”' : ''}.
        </span>
        {msg && <span className="error">{msg}</span>}
      </div>
      {pages.map((svg, i) => (
        <div key={i} className="page" dangerouslySetInnerHTML={{ __html: svg }} />
      ))}
    </div>
  );
}

import { A4, LYRE_CARD, renderCardSvg, renderSheetSvg } from '@pbtab/card';
import { layoutCard, type Arrangement, type CardLayout } from '@pbtab/core';
import { useMemo } from 'react';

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
}

/** Folhas prontas para imprimir: 4 cartões de lira por A4 (com marcas de corte) ou A4 inteiro. */
export function PrintView({ job, onClose }: { job: PrintJob; onClose: () => void }) {
  const pages = useMemo(() => {
    const layouts: CardLayout[] = job.songs.map((s, i) => {
      const v = s.voices.find((x) => x.name === job.voiceName) ?? s.voices.find((x) => x.instrument === s.voices[0]!.instrument) ?? s.voices[0]!;
      const l = layoutCard(s, v.id);
      return job.numbered ? { ...l, title: `${i + 1}. ${l.title}` } : l;
    });
    if (job.size === 'a4') return layouts.map((l) => renderCardSvg(l, A4, { names: job.names }).svg);
    return renderSheetSvg(layouts, LYRE_CARD, { names: job.names }).svg.split('\n');
  }, [job]);
  return (
    <div className="print-view">
      <div className="row no-print">
        <button className="primary" onClick={() => window.print()}>
          Imprimir
        </button>
        <button onClick={onClose}>Voltar</button>
        <span className="hint">
          {job.title ? `${job.title} · ` : ''}
          {pages.length} folha(s) A4 · {job.size === 'lyre' ? 'cartões de 7,07 × 10 cm, recorte pelas marcas' : 'uma música por folha'}. Na janela de impressão, use “Tamanho real / 100%” e margens “Nenhuma”.
        </span>
      </div>
      {pages.map((svg, i) => (
        <div key={i} className="page" dangerouslySetInnerHTML={{ __html: svg }} />
      ))}
    </div>
  );
}

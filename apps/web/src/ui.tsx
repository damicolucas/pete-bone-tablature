import type { Fingering } from '@pbtab/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Número da posição com a embocadura na formatação do grupo (como no cartão). */
export function Digit({ f, small }: { f: Fingering | null | undefined; small?: boolean }) {
  if (!f) return <span className="dg dq">?</span>;
  return <span className={`dg d${f.embouchure}${small ? ' sm' : ''}`}>{f.position}</span>;
}

export function Field({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return (
    <label className={`field${grow ? ' grow' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Confirmação dentro da página (o app não usa janelas do navegador). */
export function ConfirmButton({ label, confirm, onConfirm, danger }: { label: string; confirm: string; onConfirm: () => void; danger?: boolean }) {
  return (
    <details className="confirm">
      <summary className={danger ? 'danger' : ''}>{label}</summary>
      <div>
        <span>{confirm}</span>
        <button
          className={danger ? 'danger' : ''}
          onClick={(e) => {
            (e.currentTarget.closest('details') as HTMLDetailsElement).open = false;
            onConfirm();
          }}
        >
          Sim
        </button>
      </div>
    </details>
  );
}

export const METERS = ['2/4', '3/4', '4/4', '6/8', '2/2', '6/4', '5/4', '7/8', '12/8'];
export const parseMeter = (s: string) => {
  const [beats, unit] = s.split('/').map(Number);
  return { beats: beats!, unit: unit as 2 | 4 | 8 };
};

/** Durações que o editor oferece, em ticks (480 = semínima). */
export const DURATIONS = [
  { ticks: 120, name: 'Semicolcheia', abbr: 'Semic.', short: '¼', key: 'q' },
  { ticks: 240, name: 'Colcheia', abbr: 'Colch.', short: '½', key: 'w' },
  { ticks: 480, name: 'Semínima', abbr: 'Semín.', short: '1', key: 'e' },
  { ticks: 720, name: 'Semínima pontuada', abbr: 'Semín.', short: '1½', key: '' },
  { ticks: 960, name: 'Mínima', abbr: 'Mín.', short: '2', key: 'r' },
  { ticks: 1440, name: 'Mínima pontuada', abbr: 'Mín.', short: '3', key: '' },
  { ticks: 1920, name: 'Semibreve', abbr: 'Semib.', short: '4', key: 't' },
];

/** Palavra da contagem da regente, grande no meio da tela, enquanto o player conta. */
export function CountBubble({ word }: { word: string | null }) {
  if (word === null) return null;
  return (
    <div className="count-bubble" role="status" aria-live="assertive" key={word}>
      {word}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kit da interface: ícones, botões, chave, seletor em segmentos, menu. */

const PATHS = {
  play: 'M8 5.5v13l11-6.5z',
  stop: 'M7 7h10v10H7z',
  library: 'M4 19V5M9 19V5M14 19l-3-14M18.5 19 16 5.5',
  list: 'M4 6h11M4 12h11M4 18h7M18 14v7M14.5 17.5H21.5',
  learn: 'M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v13.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  upload: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 15v4h14v-4',
  note: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13',
  print: 'M7 9V4h10v5M7 17H4.5v-8h15v8H17M7 14h10v6H7z',
  pdf: 'M14 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8L14 3.5zM14 3.5V8h4.5M9 13h6M9 16.5h4',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  close: 'M6 6l12 12M18 6 6 18',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  back: 'M15 5l-7 7 7 7',
  fwd: 'M9 5l7 7-7 7',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  plus: 'M12 5v14M5 12h14',
  cloud: 'M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z',
  sync: 'M19.5 12a7.5 7.5 0 0 1-13.2 4.9M4.5 12a7.5 7.5 0 0 1 13.2-4.9M18 3.5v3.8h-3.8M6 20.5v-3.8h3.8',
  target: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  metronome: 'M8.5 4h7L19 20H5zM12 16l4-9M7 16h10',
  voices: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.5 11a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 19c0-3 2.2-5 5-5s5 2 5 5M14 14.3c.8-.2 1.6-.3 2.5-.3 2.5 0 4.5 1.7 4.5 4.5',
  sliders: 'M5 6h9M18 6h1M5 12h3M12 12h7M5 18h11M20 18h-1M14 4v4M8 10v4M16 16v4',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  addTo: 'M4 6h11M4 12h11M4 18h7M17 13v8M13 17h8',
  folder: 'M4 7.5V18a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-7.5L9.5 5.5H5a1 1 0 0 0-1 1z',
  speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const fill = name === 'play' || name === 'stop';
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' || name === 'grip' ? 3.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Chave liga/desliga. */
export function Switch({ id, checked, onChange, label, icon }: { id?: string; checked: boolean; onChange: (on: boolean) => void; label: string; icon?: IconName }) {
  return (
    <label className="switch">
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden="true" />
      {icon && <Icon name={icon} size={18} />}
      <span>{label}</span>
    </label>
  );
}

/** Duas ou três opções lado a lado (uma escolhida). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Menu de ações (⋯): fecha ao escolher, ao clicar fora ou com Esc. */
export function Menu({ label, children, icon = 'more', text }: { label: string; children: ReactNode; icon?: IconName; text?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => (document.removeEventListener('pointerdown', close), document.removeEventListener('keydown', close));
  }, []);
  return (
    <details className="menu" ref={ref}>
      <summary className={text ? 'btn btn-secondary' : 'btn-icon'} aria-label={label} title={label}>
        <Icon name={icon} />
        {text && <span>{text}</span>}
      </summary>
      <div className="menu-pop" role="menu" onClick={(e) => (e.target as HTMLElement).closest('button') && ref.current && (ref.current.open = false)}>
        {children}
      </div>
    </details>
  );
}

export function MenuItem({ icon, children, onClick, danger }: { icon: IconName; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" className={`menu-item${danger ? ' danger' : ''}`} onClick={onClick}>
      <Icon name={icon} size={18} />
      <span>{children}</span>
    </button>
  );
}

/** Largura (px) de um elemento, atualizada quando a tela muda. Sem ResizeObserver (navegadores antigos): pela janela. */
export function useWidth(ref: React.RefObject<HTMLElement | null>, fallback: number): number {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW((old) => {
      const nw = Math.round(el.getBoundingClientRect().width) || old;
      // muda só de verdade (evita redesenhar a cada pixel)
      return Math.abs(nw - old) > 24 ? nw : old;
    });
    read();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(read);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, [ref]);
  return w;
}

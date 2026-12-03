import type { Fingering } from '@pbtab/core';
import type { ReactNode } from 'react';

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

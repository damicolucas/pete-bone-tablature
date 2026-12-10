import { FIGURES, TABLES, VALVES, letterName, maxEmbouchure, pitchClassName, positionQuestion, type Cell, type Fingering, type Instrument, type PositionQuestion } from '@pbtab/core';
import { useState } from 'react';
import { previewNotes } from '../audio';
import { Digit, Field, Icon } from '../ui';

const EMB_LABEL = ['sublinhado', 'normal', 'negrito', 'contorno', 'contorno + barra', 'contorno + barra + apóstrofo (só trompete)'];

/** Aprender: para quem nunca leu partitura. Como ler o cartão, tabela de posições, ritmo e quiz. */
export function LearnView() {
  const [inst, setInst] = useState<Instrument>(() => (localStorageGet('pbtab.learn.inst') as Instrument) || 'trombone');
  const choose = (i: Instrument) => (setInst(i), localStorageSet('pbtab.learn.inst', i));
  return (
    <div className="learn-view">
      <header className="row lib-head">
        <h1>Aprender</h1>
        <Field label="Instrumento">
          <select id="learn-inst" value={inst} onChange={(e) => choose(e.target.value as Instrument)}>
            <option value="trombone">Trombone</option>
            <option value="trompete">Trompete</option>
          </select>
        </Field>
      </header>
      <HowToRead />
      <PositionTable key={`tabela-${inst}`} inst={inst} />
      <Rhythm inst={inst} />
      <Quiz key={`quiz-${inst}`} inst={inst} />
    </div>
  );
}

function HowToRead() {
  return (
    <section className="panel">
      <h2>Como ler o cartão</h2>
      <ul className="read-list">
        <li>
          <span className="ruler" aria-hidden>
            <i className="big" />
            <i />
            <i className="big" />
            <i />
          </span>
          <span>
            <b>Régua de tempos.</b> Bolinha grande = tempo (onde o pé bate). Bolinha pequena = contratempo. O número fica embaixo da bolinha em que a nota começa.
          </span>
        </li>
        <li>
          <span className="sample">
            <Digit f={{ position: 4, embouchure: 2 }} />
          </span>
          <span>
            <b>Número = posição</b> da vara (trombone) ou da combinação de pistos (trompete), de 1 a 7.
          </span>
        </li>
        <li>
          <span className="sample">
            {[1, 2, 3, 4, 5, 6].map((e) => (
              <Digit key={e} f={{ position: 1, embouchure: e as Fingering['embouchure'] }} />
            ))}
          </span>
          <span>
            <b>O jeito de escrever = prateleira</b> (a embocadura), do grave ao agudo: {EMB_LABEL.map((l, i) => `${i + 1} ${l}`).join(', ')}.
          </span>
        </li>
        <li>
          <span className="sample">
            <Digit f={{ position: 2, embouchure: 2 }} />
            <span className="hold-line" />
          </span>
          <span>
            <b>Traço depois do número = segura</b> a nota até onde o traço vai. Sem traço, a nota dura até a próxima bolinha.
          </span>
        </li>
        <li>
          <span className="sample">
            <Digit f={{ position: 2, embouchure: 2 }} small />/<Digit f={{ position: 6, embouchure: 2 }} small />
          </span>
          <span>
            <b>a/b = duas linhas.</b> Escolha a 1ª ou a 2ª e siga nela até o fim do trecho. “2/2” quer dizer que as duas linhas tocam a mesma nota ali.
          </span>
        </li>
      </ul>
    </section>
  );
}

function PositionTable({ inst }: { inst: Instrument }) {
  const [last, setLast] = useState<Cell | null>(null);
  const cells = TABLES[inst];
  const embs = Array.from({ length: maxEmbouchure(inst) }, (_, k) => maxEmbouchure(inst) - k);
  const play = (c: Cell) => {
    setLast(c);
    previewNotes(inst, [{ midi: c.concert, t: 0, d: 0.9 }]);
  };
  return (
    <section className="panel">
      <h2>Tabela de posições</h2>
      <p className="hint">Como a tabela da fanfarra: colunas = posições; linhas = prateleiras, a mais aguda em cima. Toque numa casa para ouvir. Casas tracejadas são as cinzas do papel (alternativas ou difíceis).</p>
      <p className="hint">
        {inst === 'trompete'
          ? 'Os nomes são os que o trompetista lê (1ª posição = Dó, Sol, Dó, Mi, Sol, Dó). Num trompete em Si♭, o som que sai é um tom abaixo do nome — o app toca o som real.'
          : 'Os nomes são os da tabela do grupo. O trombone soa uma oitava abaixo do que a tabela escreve — o app toca o som real.'}
      </p>
      <div className="pos-table" role="grid" aria-label={`Tabela do ${inst}`}>
        {embs.map((e) => (
          <Shelf key={e} e={e} cells={cells} last={last} onPlay={play} />
        ))}
        <span />
        {POSITIONS.map((p) => (
          <span key={p} className="pt-head">
            {p}ª
            {inst === 'trompete' && <small className="valves">{VALVES[p]}</small>}
          </span>
        ))}
      </div>
      {last && (
        <p className="ok" role="status">
          <Digit f={last} /> = {pitchClassName(last.written)}
        </p>
      )}
    </section>
  );
}

const POSITIONS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Uma prateleira (embocadura) da tabela: as 7 posições lado a lado. */
function Shelf({ e, cells, last, onPlay }: { e: number; cells: readonly Cell[]; last: Cell | null; onPlay: (c: Cell) => void }) {
  return (
    <>
      <span className="pt-head">
        <Digit f={{ position: 0 as never, embouchure: e as Fingering['embouchure'] }} small />
      </span>
      {POSITIONS.map((p) => {
        const c = cells.find((x) => x.position === p && x.embouchure === e);
        if (!c) return <span key={p} />;
        return (
          <button key={p} className={`pt-cell${c.alt ? ' alt' : ''}${last === c ? ' on' : ''}`} onClick={() => onPlay(c)} aria-label={`Posição ${p}, prateleira ${e}: ${pitchClassName(c.written)}`}>
            <Digit f={c} />
            <small>{pitchClassName(c.written)}</small>
            <small className="en">{letterName(c.written)}</small>
          </button>
        );
      })}
    </>
  );
}

const BPM = 90;
const SEC = 60 / BPM / 480;

function Rhythm({ inst }: { inst: Instrument }) {
  const pitch = inst === 'trombone' ? 53 : 67; // Fá na 1ª posição (trombone); Sol (trompete)
  const play = (ticks: number) => {
    const notes: { midi: number | null; t: number; d: number }[] = [];
    for (let t = 0; t + ticks <= 1920; t += ticks) notes.push({ midi: pitch, t: (t + 1920) * SEC, d: ticks * SEC });
    const beats = Array.from({ length: 8 }, (_, i) => ({ t: i * 480 * SEC, accent: i % 4 === 0 }));
    previewNotes(inst, notes, beats);
  };
  return (
    <section className="panel">
      <h2>Figuras de ritmo</h2>
      <p className="hint">Como cada figura aparece no cartão, num compasso de 4 tempos. Tocar faz um compasso de contagem e depois o ritmo, a {BPM} bpm.</p>
      <ul className="fig-list">
        {FIGURES.map((f) => (
          <li key={f.name}>
            <button className="play-round small" aria-label={`Ouvir ${f.name}`} title={`Ouvir ${f.name}`} onClick={() => play(f.ticks)}>
              <Icon name="play" size={18} />
            </button>
            <span className="fig-name">
              <b>{f.name}</b>
              <span className="hint">{f.beats}</span>
            </span>
            <MiniTab ticks={f.ticks} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Um compasso 4/4 desenhado como no cartão: régua, números e traço de segurar. */
function MiniTab({ ticks }: { ticks: number }) {
  const W = 240;
  const x = (t: number) => 6 + (t / 1920) * (W - 12);
  const notes: number[] = [];
  for (let t = 0; t + ticks <= 1920; t += ticks) notes.push(t);
  const fs = ticks < 240 ? 9 : 13;
  return (
    <svg className="mini-tab" viewBox={`0 0 ${W} 34`} role="img" aria-label="Exemplo no cartão">
      {Array.from({ length: 8 }, (_, i) => (
        <circle key={i} cx={x(i * 240 + 120)} cy={6} r={i % 2 ? 1.2 : 2.2} fill={i % 2 ? '#999' : '#16191b'} />
      ))}
      <line x1={x(0)} y1={2} x2={x(0)} y2={32} stroke="#16191b" strokeWidth={1} />
      <line x1={x(1920)} y1={2} x2={x(1920)} y2={32} stroke="#16191b" strokeWidth={1} />
      {notes.map((t) => {
        const cx = ticks < 240 ? x(t) + ((x(ticks) - x(0)) / 2) : x(t + 120);
        return (
          <g key={t}>
            <text x={cx} y={27} fontSize={fs} textAnchor="middle" fontFamily="'Barlow Condensed', sans-serif" fill="#16191b">
              1
            </text>
            {ticks > 240 && <line x1={cx + 5} y1={22} x2={x(t + ticks) - 4} y2={22} stroke="#16191b" strokeWidth={1.6} />}
          </g>
        );
      })}
    </svg>
  );
}

function Quiz({ inst }: { inst: Instrument }) {
  const [easy, setEasy] = useState(true);
  const [q, setQ] = useState<PositionQuestion>(() => positionQuestion(inst, Math.random, 2));
  const [picked, setPicked] = useState<Fingering | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const next = (e = easy, i = inst) => {
    const nq = positionQuestion(i, Math.random, e ? 2 : 5);
    setQ(nq);
    setPicked(null);
    previewNotes(i, [{ midi: nq.answer.concert, t: 0, d: 0.8 }]);
  };
  const right = (f: Fingering) => f.position === q.answer.position && f.embouchure === q.answer.embouchure;
  const choose = (f: Fingering) => {
    if (picked) return;
    setPicked(f);
    setScore((s) => ({ right: s.right + (right(f) ? 1 : 0), total: s.total + 1 }));
  };
  return (
    <section className="panel">
      <h2>Quiz: ache a posição</h2>
      <div className="row">
        <p className="quiz-q">
          Como tocar <b>{pitchClassName(q.answer.written)}</b>?
        </p>
        <button className="btn btn-secondary" onClick={() => previewNotes(inst, [{ midi: q.answer.concert, t: 0, d: 0.8 }])}>
          <Icon name="speaker" />
          Ouvir a nota
        </button>
        <label className="check">
          <input id="quiz-easy" type="checkbox" checked={easy} onChange={(e) => (setEasy(e.target.checked), next(e.target.checked))} />
          Só prateleiras 1 e 2
        </label>
      </div>
      <div className="quiz-choices">
        {q.choices.map((c) => (
          <button key={`${c.position}-${c.embouchure}`} className={picked ? (right(c) ? 'right' : picked === c ? 'wrong' : '') : ''} onClick={() => choose(c)}>
            <Digit f={c} />
          </button>
        ))}
      </div>
      {picked && (
        <p className={right(picked) ? 'ok' : 'error'} role="status">
          {right(picked) ? 'Isso!' : 'Quase.'} {pitchClassName(q.answer.written)} = posição {q.answer.position}, prateleira {q.answer.embouchure} ({EMB_LABEL[q.answer.embouchure - 1]}).
        </p>
      )}
      <div className="row">
        <button className="btn btn-primary" onClick={() => next()}>
          Próxima
        </button>
        <span className="hint">
          {score.right} de {score.total} certas
        </span>
      </div>
    </section>
  );
}

function localStorageGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function localStorageSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* sem armazenamento */
  }
}

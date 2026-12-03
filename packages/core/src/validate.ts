import { cellAt, cellsFor } from './instruments';
import { expandForm, expandNotes } from './form';
import { resolveBars } from './meter';
import { noteName } from './pitch';
import type { Arrangement } from './types';

export type IssueCode =
  | 'unknown-section'
  | 'unknown-bar'
  | 'start-outside-bar'
  | 'non-positive-dur'
  | 'out-of-range'
  | 'overlap'
  | 'fingering-mismatch'
  | 'alternative-lines';

export interface Issue {
  code: IssueCode;
  severity: 'error' | 'warning';
  message: string;
  voiceId?: string;
  noteId?: string;
  barId?: string;
  /** Rótulo de ensaio do compasso: "A9". */
  label?: string;
}

/**
 * Confere o arranjo compasso a compasso. Cada compasso é medido pela
 * fórmula dele (que pode mudar no meio da seção). Pausas são implícitas,
 * então "não fechar o compasso" aparece como nota fora do compasso ou
 * notas sobrepostas na mesma voz.
 */
export function validateBars(arr: Arrangement): Issue[] {
  const issues: Issue[] = [];
  const sectionIds = new Set(arr.sections.map((s) => s.id));
  for (const sid of arr.form) {
    if (!sectionIds.has(sid)) issues.push({ code: 'unknown-section', severity: 'error', message: `A forma cita a seção "${sid}", que não existe.` });
  }
  if (issues.length) return issues;

  const bars = resolveBars(arr);
  const played = expandForm(arr);

  for (const voice of arr.voices) {
    for (const n of voice.notes) {
      const r = bars.get(n.bar);
      const base = { voiceId: voice.id, noteId: n.id, barId: n.bar, label: r?.label };
      if (!r) {
        issues.push({ ...base, code: 'unknown-bar', severity: 'error', message: `Nota em um compasso que não existe ("${n.bar}").` });
        continue;
      }
      if (n.start < 0 || n.start >= r.length) {
        issues.push({ ...base, code: 'start-outside-bar', severity: 'error', message: `${r.label}: a nota começa fora do compasso (${r.meter.beats}/${r.meter.unit}).` });
      }
      if (n.dur <= 0) issues.push({ ...base, code: 'non-positive-dur', severity: 'error', message: `${r.label}: nota sem duração.` });
      if (!cellsFor(n.pitch, voice.instrument).length && !n.fingering) {
        issues.push({ ...base, code: 'out-of-range', severity: 'error', message: `${r.label}: ${noteName(n.pitch)} está fora da extensão do ${voice.instrument}.` });
      }
      if (n.fingering) {
        const c = cellAt(n.fingering, voice.instrument);
        if (!c || c.concert !== n.pitch) {
          issues.push({ ...base, code: 'fingering-mismatch', severity: 'warning', message: `${r.label}: a posição escolhida à mão não produz ${noteName(n.pitch)}.` });
        }
      }
    }

    // Linhas alternativas: numa seção, toda nota com a/b tem o mesmo número de linhas.
    const linesBySection = new Map<string, Set<number>>();
    for (const n of voice.notes) {
      const r = bars.get(n.bar);
      if (!r || !n.alternatives?.length) continue;
      const set = linesBySection.get(r.sectionId) ?? new Set<number>();
      set.add(n.alternatives.length + 1);
      linesBySection.set(r.sectionId, set);
    }
    for (const n of voice.notes) {
      const r = bars.get(n.bar);
      const counts = r && linesBySection.get(r.sectionId);
      if (!r || !counts) continue;
      const mine = (n.alternatives?.length ?? 0) + 1;
      if (counts.size > 1 || mine !== [...counts][0]) {
        issues.push({
          code: 'alternative-lines',
          severity: 'warning',
          voiceId: voice.id,
          noteId: n.id,
          barId: n.bar,
          label: r.label,
          message: `${r.label}: esta seção tem linhas alternativas (a/b), mas esta nota não traz todas. Escreva as duas, mesmo que iguais (ex.: 2/2).`,
        });
      }
    }

    // Sobreposição na execução real (inclui ligaduras que atravessam compassos e casas).
    const seq = expandNotes(arr, voice, played).sort((a, b) => a.start - b.start);
    const seen = new Set<string>();
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1]!;
      const b = seq[i]!;
      if (b.start < a.end) {
        const key = `${a.note.id}|${b.note.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        issues.push({
          code: 'overlap',
          severity: 'error',
          voiceId: voice.id,
          noteId: b.note.id,
          barId: b.note.bar,
          label: b.bar.label,
          message: `${b.bar.label}: duas notas ao mesmo tempo na voz "${voice.name}".`,
        });
      }
    }
  }
  return issues;
}

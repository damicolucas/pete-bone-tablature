/**
 * Cadernos da fanfarra (cartões feitos no Illustrator): só números, sem ritmo.
 * O número é a posição; o jeito de escrever é a prateleira: sublinhado = 1,
 * normal = 2, negrito = 3, contorno = 4 (+ barra em cima = 5). Às vezes há uma
 * linha de nomes de nota (com ♭/♯) em cima — usada só para conferir.
 */
import { cellAt, draftArrangement, mergeDraftVoices, TABLES, type DraftNote, type DraftSection, type DraftSheet, type Embouchure, type Fingering, type ImportIssue, type ImportResult, type Instrument, type Position } from '@pbtab/core';
import type { Glyph, PageContent, Segment } from './extract';

const isNoteFont = (g: Glyph) => /Aptly/i.test(g.font);
const isBold = (g: Glyph) => /Bold|Black|Heavy/i.test(g.font);
const isOutline = (g: Glyph) => /Shadow|Outline|Inline/i.test(g.font) || g.mode === 1;
/** Cinza (repetições "(x2)" e anotações), não o preto do texto. */
const isGray = (g: Glyph) => !!g.fill && parseInt(g.fill.slice(1, 3), 16) > 0x50;

interface Row {
  y: number;
  size: number;
  glyphs: Glyph[];
}

/** Agrupa caracteres em linhas pela altura da linha de base. */
function rows(glyphs: Glyph[]): Row[] {
  const out: Row[] = [];
  for (const g of [...glyphs].sort((a, b) => a.y - b.y)) {
    const r = out.find((x) => Math.abs(x.y - g.y) < Math.max(x.size, g.size) * 0.3);
    if (r) {
      r.glyphs.push(g);
      r.size = Math.max(r.size, g.size);
    } else out.push({ y: g.y, size: g.size, glyphs: [g] });
  }
  for (const r of out) r.glyphs.sort((a, b) => a.x - b.x);
  return out.sort((a, b) => a.y - b.y);
}

/** Texto da linha com espaços onde há vão. */
function text(gs: Glyph[]): string {
  let s = '';
  gs.forEach((g, i) => {
    const prev = gs[i - 1];
    if (prev && g.x - (prev.x + prev.w) > g.size * 0.18) s += ' ';
    s += g.ch;
  });
  return s.replace(/\s+/g, ' ').trim();
}

const DIGIT = /[1-7]/;
const LETTER = /[A-G]/;

export interface CadernoRead {
  sheet: DraftSheet;
  issues: ImportIssue[];
  /** Linhas a/b encontradas (duas linhas de números alinhadas). */
  parallel: number;
  /** Cartão "Nums": os mesmos números servem para trombone e trompete. */
  bothInstruments: boolean;
  /** Só nomes de nota (sem números): posição tirada do nome + prateleira. */
  lettersOnly: boolean;
}

/** Parece um caderno da fanfarra? (números grandes em fonte de texto, sem pauta) */
export function looksLikeCaderno(pages: PageContent[]): boolean {
  const all = pages.flatMap((p) => p.glyphs);
  const big = all.filter((g) => isNoteFont(g) && g.size > 18 && DIGIT.test(g.ch)).length;
  const forma = rows(all.filter((g) => !isNoteFont(g))).some((r) => /^Forma\s*:/.test(text(r.glyphs)));
  return big >= 8 || (forma && big > 0);
}

export function readCaderno(pages: PageContent[], fileName = ''): CadernoRead {
  const issues: ImportIssue[] = [];
  // página com mais números (o cartão do músico); empate = a primeira
  const score = (p: PageContent) => p.glyphs.filter((g) => isNoteFont(g) && g.size > 18 && DIGIT.test(g.ch)).length;
  const page = pages.reduce((best, p) => (score(p) > score(best) ? p : best), pages[0]!);

  const textRows = rows(page.glyphs.filter((g) => !isNoteFont(g) && !/[♭♯]/.test(g.ch)));
  const formRow = textRows.find((r) => /^Forma\s*:/.test(text(r.glyphs)) || /Ent\s*:/.test(text(r.glyphs)));
  const headerEnd = formRow ? formRow.y + formRow.size * 0.5 : page.height * 0.22;

  // cabeçalho: título (letras grandes da fonte do cartão), voz "(trBone)", arranjo
  const noteRowsAll = rows(page.glyphs.filter(isNoteFont));
  // título = letras maiores do cabeçalho; voz = o que está entre parênteses, menor
  const headGlyphs = page.glyphs.filter((g) => isNoteFont(g) && g.y <= headerEnd);
  const maxSize = Math.max(0, ...headGlyphs.map((g) => g.size));
  const titleRows = rows(headGlyphs.filter((g) => g.size >= maxSize * 0.8));
  const smallText = rows(headGlyphs.filter((g) => g.size < maxSize * 0.8)).map((r) => text(r.glyphs));
  const headRows = rows(headGlyphs);
  const titleRow = titleRows.length ? { glyphs: titleRows.flatMap((r) => r.glyphs) } : undefined;
  const voiceText = smallText.map((t) => /\(\s*([^)]+?)\s*\)/.exec(t)?.[1]).find(Boolean) ?? fileName.match(/tr(Bone|Pete)/i)?.[0] ?? '';
  const nums = /n(u|ú)m/i.test(voiceText) || /\(\s*n(u|ú)m\w*\s*\)/i.test(headRows.map((r) => text(r.glyphs)).join(' '));
  const instrument: Instrument | null = /bone/i.test(voiceText) ? 'trombone' : /pete/i.test(voiceText) ? 'trompete' : nums ? 'trombone' : null;
  const rawTitle = titleRow ? text(titleRow.glyphs) : fileName.replace(/\s*-\s*tr\w+.*$/i, '').replace(/\.pdf$/i, '');
  const title = titleCase(rawTitle.replace(/\(.*?\)/g, '').replace(/[\/\s]+$/, '').replace(/\s+V\d+\w*$/i, '').trim());
  const topText = textRows.filter((r) => r.y < headerEnd).map((r) => text(r.glyphs));
  const arranger = topText.map((t) => /Arranjo\s*:\s*(.+)$/i.exec(t)?.[1]?.trim()).find(Boolean);
  const ensemble = topText.some((t) => /Bocas\s*Malditas/i.test(t)) ? 'Bocas Malditas' : undefined;
  const formLine = formRow ? text(formRow.glyphs) : '';
  const formText = /Forma\s*:\s*(.*?)(?:\s+Ent[.:]|$)/i.exec(formLine)?.[1]?.trim().replace(/^Ent[.:].*$/i, '') || undefined;
  const entry = /Ent[.:]\s*(.+)$/i.exec(formLine)?.[1]?.trim();
  // armadura escrita no cabeçalho: "Cm (Bb, Eb e Ab)"
  const keyText = topText.find((t) => /\(\s*[A-G][b♭#♯](\s*[,e]\s*[A-G][b♭#♯])*\s*\)/.test(t));
  const keySig = new Map<string, string>();
  for (const m of keyText?.matchAll(/([A-G])([b♭#♯])/g) ?? []) keySig.set(m[1]!, m[2] === 'b' || m[2] === '♭' ? 'b' : '#');
  if (!instrument) issues.push({ message: `Não achei a voz (trBone/trPete) em ${fileName || 'arquivo'}.` });

  // corpo: rótulos de seção, frases da letra, observações
  const body = textRows.filter((r) => r.y > headerEnd && r.y < page.height * 0.93);
  type Label = { y: number; name: string };
  const labels: Label[] = [];
  const cues: { y: number; text: string }[] = [];
  const remarks: string[] = [];
  let endingsSeen = false;
  for (const r of body) {
    // um rótulo à direita ("A", "Intr.", "Solo") pode dividir a linha com uma frase
    const right = r.glyphs.filter((g) => g.x > page.width * 0.6);
    const t = text(r.glyphs);
    const rt = text(right);
    if (/^[“"]/.test(t)) {
      cues.push({ y: r.y, text: t.replace(/^[“"]|[”"]$/g, '') });
      continue;
    }
    // "x2" / "2x" ao lado do rótulo: repetição da seção (a forma já diz), não é rótulo
    if (/^(x\s*\d+|\d+\s*x)$/i.test(t) || /^\d[ªº]?\.?$/.test(t)) {
      if (/^\d[ªº]?\.$/.test(t)) endingsSeen = true;
      continue;
    }
    // rótulo de seção: palavra curta ("A", "Intr.", "Solo", "FIM"), à esquerda ou à direita, às vezes com "2x"
    const LABEL = /^([A-Za-zÀ-ú][A-Za-zÀ-ú0-9’'.]{0,8})(\s*(\d+\s*x|x\s*\d+))?$/i;
    const m = LABEL.exec(t);
    if (m && r.size >= 14 && !/^x\d*$/i.test(m[1]!)) {
      labels.push({ y: r.y, name: m[1]! });
      continue;
    }
    // "Intr. / Harm.A": a mesma linha serve para duas seções
    if (rt && (rt.length <= 9 || /^[^/]{1,9}\s\/\s[^/]{1,9}$/.test(rt)) && right.length === r.glyphs.length && !/^x\s*\d/i.test(rt)) {
      labels.push({ y: r.y, name: rt.replace(/\s*(x\s*\d+|\d+\s*x)$/i, '') });
      continue;
    }
    const mr = LABEL.exec(rt);
    if (mr && right.length < r.glyphs.length && r.size >= 14) {
      labels.push({ y: r.y, name: mr[1]! });
      const left = text(r.glyphs.filter((g) => g.x <= page.width * 0.6));
      if (/^[“"]/.test(left)) cues.push({ y: r.y, text: left.replace(/^[“"]|[”"]$/g, '') });
      else if (left.length > 2) remarks.push(left);
      continue;
    }
    if (t.length > 2) remarks.push(t);
  }
  if (endingsSeen) issues.push({ message: 'O cartão tem 1ª e 2ª casa: ficaram em sequência, confira a forma.' });

  // linhas de nomes e de números
  const content = noteRowsAll.filter((r) => r.y > headerEnd && r.size > 18);
  const accidentals = page.glyphs.filter((g) => /[♭♯#]/.test(g.ch) && !isNoteFont(g) && g.y > headerEnd);
  type Line = { y: number; size: number; notes: { f: Fingering; x: number; slashBefore: boolean; hold: number }[]; repeat: number; names?: string[] };
  const lines: Line[] = [];
  let pendingNames: { y: number; names: string[] } | null = null;
  const letterRows: { y: number; size: number; glyphs: Glyph[]; names: string[]; repeat: number }[] = [];
  for (const r of content) {
    const core = r.glyphs.filter((g) => !(isGray(g) && /[x()\d]/.test(g.ch)) && !/[()]/.test(g.ch));
    const repeat = Number(/x\s*(\d+)/.exec(r.glyphs.filter((g) => isGray(g) || /[()x]/.test(g.ch)).map((g) => g.ch).join(''))?.[1] ?? 1);
    const digits = core.filter((g) => DIGIT.test(g.ch) && g.size > r.size * 0.75);
    const letters = core.filter((g) => LETTER.test(g.ch));
    if (letters.length > digits.length) {
      const names = letters.map((l) => l.ch + (accidentalFor(l, accidentals, letters) || keySig.get(l.ch) || ''));
      pendingNames = { y: r.y, names };
      letterRows.push({ y: r.y, size: r.size, glyphs: letters, names, repeat });
      continue;
    }
    if (!digits.length) continue;
    const notes: Line['notes'] = [];
    let slash = false;
    let dots = 0;
    for (const g of core) {
      if (g.ch === '/') {
        slash = true;
        continue;
      }
      if (g.ch === '.' || g.ch === '…') {
        dots += g.ch === '…' ? 3 : 1;
        if (dots >= 3 && notes.length) {
          notes.at(-1)!.hold += 1;
          dots = 0;
        }
        continue;
      }
      dots = 0;
      if (!DIGIT.test(g.ch) || g.size < r.size * 0.75) continue;
      notes.push({ f: { position: Number(g.ch) as Position, embouchure: shelfOf(g, page.segments) }, x: g.x, slashBefore: slash, hold: 0 });
      slash = false;
    }
    const names = pendingNames && r.y - pendingNames.y < r.size * 1.8 ? pendingNames.names : undefined;
    pendingNames = null;
    lines.push({ y: r.y, size: r.size, notes, repeat, ...(names ? { names } : {}) });
  }

  // cartão só com nomes: o nome + a prateleira (jeito de escrever) dão a posição
  const lettersOnly = !lines.length && letterRows.length > 0;
  if (lettersOnly && instrument) {
    let missing = 0;
    for (const lr of letterRows) {
      const notes: Line['notes'] = [];
      lr.glyphs.forEach((g, i) => {
        if (g.size < lr.size * 0.75) return;
        const shelf = shelfOf(g, page.segments);
        const nm = lr.names[i]!;
        const pc = (PC[nm[0]!]! + (nm.endsWith('b') ? -1 : nm.endsWith('#') ? 1 : 0) + 12) % 12;
        const cands = TABLES[instrument].filter((c) => c.embouchure === shelf && c.written % 12 === pc);
        const cell = cands.find((c) => !c.alt) ?? cands[0];
        if (!cell) return void missing++;
        notes.push({ f: { position: cell.position, embouchure: cell.embouchure }, x: g.x, slashBefore: false, hold: 0 });
      });
      lines.push({ y: lr.y, size: lr.size, notes, repeat: lr.repeat });
    }
    issues.push({ message: 'Cartão só com nomes de nota: as posições foram tiradas do nome + prateleira. Confira.' });
    if (missing) issues.push({ message: `${missing} nome(s) de nota sem posição na prateleira indicada.` });
  }

  // duas linhas de números alinhadas, uma embaixo da outra = linhas a/b
  let parallel = 0;
  const merged: Line[] = [];
  for (const l of lines) {
    const prev = merged.at(-1);
    // a/b: logo embaixo, alinhada, e com alguma nota diferente (senão é só a linha repetida)
    const differs = prev && prev.notes.some((n, i) => l.notes[i] && (n.f.position !== l.notes[i]!.f.position || n.f.embouchure !== l.notes[i]!.f.embouchure));
    if (prev && !l.names && aligned(prev, l) && differs && l.y - prev.y < prev.size * 1.5) {
      prev.notes.forEach((n, i) => ((n as { alt?: Fingering }).alt = l.notes[i]!.f));
      parallel++;
      continue;
    }
    merged.push(l);
  }

  // seções: cada linha fica com o último rótulo acima dela
  const sectionOf = (y: number, size: number) => labels.filter((lb) => lb.y < y + size * 0.6).at(-1);
  const sections: DraftSection[] = [];
  let mismatches = 0;
  for (const l of merged) {
    const lb = sectionOf(l.y, l.size);
    const name = lb?.name ?? 'A';
    let sec = sections.at(-1);
    if (!sec || sec.name !== name) {
      sec = { name, lines: [] };
      sections.push(sec);
    }
    const draft: DraftNote[] = [];
    for (const n of l.notes) {
      if (n.slashBefore && draft.length) {
        draft.at(-1)!.alternatives = [...(draft.at(-1)!.alternatives ?? []), n.f];
        continue;
      }
      const alt = (n as { alt?: Fingering }).alt;
      draft.push({ fingering: n.f, ...(alt ? { alternatives: [alt] } : {}), ...(n.hold ? { holdBeats: n.hold } : {}) });
    }
    if (l.names && instrument) mismatches += crossCheck(l.names, l.notes, instrument);
    for (let k = 0; k < Math.max(1, l.repeat); k++) sec.lines.push(draft);
  }
  if (mismatches) issues.push({ message: `${mismatches} número(s) não batem com o nome da nota escrito em cima. Confira no cartão.` });
  for (const c of cues) {
    const lb = sectionOf(c.y, 0);
    const target = [...sections].reverse().find((s) => s.name === (lb?.name ?? 'A')) ?? sections.at(-1);
    if (target && !target.cue) target.cue = c.text;
  }
  if (parallel) issues.push({ message: `${parallel} linha(s) a/b (duas linhas de números) — cada nota ganhou a 2ª opção.` });
  if (!sections.length) issues.push({ message: 'Não achei números de posição neste PDF.' });

  const sheet: DraftSheet = {
    title,
    instrument: instrument ?? 'trombone',
    voiceName: instrument === 'trompete' ? 'Trompete' : 'Trombone',
    ...(ensemble ? { ensemble } : {}),
    ...(arranger ? { arranger } : {}),
    ...(entry ? { entry } : {}),
    ...(formText ? { formText } : {}),
    sections,
    ...(remarks.length ? { remarks } : {}),
  };
  return { sheet, issues, parallel, bothInstruments: nums, lettersOnly };
}

/** Prateleira pelo jeito de escrever o número. */
function shelfOf(g: Glyph, segments: Segment[]): Embouchure {
  const cx = g.x + g.w / 2;
  const under = (s: Segment) => Math.abs(s.y1 - s.y2) < 0.6 && Math.min(s.x1, s.x2) <= cx && Math.max(s.x1, s.x2) >= cx && Math.abs(Math.abs(s.x2 - s.x1)) < g.size * 6;
  const below = segments.some((s) => under(s) && s.y1 > g.y && s.y1 < g.y + g.size * 0.25);
  if (below) return 1;
  const above = segments.some((s) => under(s) && s.y1 < g.y - g.size * 0.75 && s.y1 > g.y - g.size * 1.0);
  if (isOutline(g)) return above ? 5 : 4;
  return isBold(g) ? 3 : 2;
}

function accidentalFor(l: Glyph, accs: Glyph[], letters: Glyph[]): string {
  const next = letters.find((x) => x.x > l.x);
  const a = accs.find((g) => g.x > l.x + l.w * 0.4 && g.x < (next ? next.x : l.x + l.size) && Math.abs(g.y - l.y) < l.size * 1.2);
  return a ? (a.ch === '♭' ? 'b' : '#') : '';
}

function aligned(a: { notes: { x: number }[]; size: number }, b: { notes: { x: number }[]; size: number }) {
  if (a.notes.length !== b.notes.length || a.notes.length < 2) return false;
  return a.notes.every((n, i) => Math.abs(n.x - b.notes[i]!.x) < a.size * 0.3);
}

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Quantas notas não batem com o nome escrito em cima (mesma ordem). */
function crossCheck(names: string[], notes: { f: Fingering }[], instrument: Instrument): number {
  if (names.length !== notes.length) return 0;
  let bad = 0;
  notes.forEach((n, i) => {
    const cell = cellAt(n.f, instrument);
    const nm = names[i]!;
    const pc = (PC[nm[0]!]! + (nm.endsWith('b') ? -1 : nm.endsWith('#') ? 1 : 0) + 12) % 12;
    if (cell && cell.written % 12 !== pc) bad++;
  });
  return bad;
}

function titleCase(s: string): string {
  const small = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'nos', 'nas', 'no', 'na', 'em', 'se', 'a', 'o', 'as', 'os']);
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** Caderno → arranjo com ritmo provisório. */
export function cadernoToImport(pages: PageContent[], fileName = ''): ImportResult {
  const read = readCaderno(pages, fileName);
  let { arrangement, issues } = draftArrangement(read.sheet);
  if (read.bothInstruments) {
    const pete = draftArrangement({ ...read.sheet, instrument: 'trompete', voiceName: 'Trompete' });
    arrangement = mergeDraftVoices(arrangement, pete.arrangement);
    issues = [...issues, ...pete.issues, { message: 'Cartão de números (Nums): a mesma tablatura vale para trombone e trompete.' }];
  }
  const voice = arrangement.voices[0]!;
  return {
    arrangement,
    issues: [{ message: 'Caderno sem ritmo: cada número entrou como colcheia. Marque o ritmo no editor (Ritmo por toque).' }, ...read.issues, ...issues],
    summary: {
      bars: arrangement.sections.reduce((n, s) => n + s.bars.length, 0),
      notes: voice.notes.length,
      sections: arrangement.sections.map((s) => s.name),
      instrument: voice.instrument,
      writtenTransposition: 0,
      voices: arrangement.voices.map((v) => v.name),
    },
  };
}


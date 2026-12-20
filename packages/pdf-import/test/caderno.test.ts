import { noteName } from '@pbtab/core';
import { describe, expect, it } from 'vitest';
import { cadernoToImport, readCaderno, type Glyph, type PageContent } from '../src';

/** Página falsa no formato dos cadernos: texto em Roboto, notas em Aptly. */
function page(): PageContent {
  const glyphs: Glyph[] = [];
  const put = (s: string, x: number, y: number, size: number, font: string, extra: Partial<Glyph> = {}) => {
    for (const ch of s) {
      if (ch !== ' ') glyphs.push({ ch, font, x, y, size, w: size * 0.45, ...extra });
      x += size * 0.5;
    }
  };
  put('Bocas Malditas - Arranjo: Lila Pastore', 150, 75, 17, 'Roboto-Regular');
  put('(trBone)', 480, 126, 16, 'Aptly-Bold');
  put('TURMA DO FUNIL', 205, 132, 32, 'Aptly-Bold');
  put('Forma: || Int | A | A | B || Ent: 3/4 - 5', 58, 177, 16, 'Roboto-Regular');
  put('Intr.', 497, 237, 21, 'Roboto-Regular');
  put('2-2 ... 2-1', 51, 246, 44, 'Aptly');
  put('A', 521, 297, 21, 'Roboto-Regular');
  put('24 12', 51, 321, 44, 'Aptly');
  put('4', 51 + 6 * 22, 321, 44, 'Aptly-Bold');
  put('3', 51 + 7 * 22, 321, 44, 'AptlyMediumShadow');
  put('“Chegou a turma do funil...”', 400, 360, 12, 'Roboto-Regular');
  put('B', 522, 400, 21, 'Roboto-Regular');
  put('1 5/7', 51, 420, 44, 'Aptly');
  // sublinhado embaixo do 1º "2" do A (prateleira 1)
  const segments = [{ x1: 51, x2: 71, y1: 321 + 44 * 0.11, y2: 321 + 44 * 0.11, width: 3.6 }];
  return { width: 595, height: 842, glyphs, segments, shapes: [] };
}

describe('cadernos da fanfarra', () => {
  it('lê cabeçalho, seções, prateleiras, "..." e a/b', () => {
    const r = readCaderno([page()]);
    const s = r.sheet;
    expect([s.title, s.instrument, s.arranger, s.entry, s.formText]).toEqual(['Turma do Funil', 'trombone', 'Lila Pastore', '3/4 - 5', '|| Int | A | A | B ||']);
    expect(s.sections.map((x) => x.name)).toEqual(['Intr.', 'A', 'B']);
    expect(s.sections[1]!.cue).toBe('Chegou a turma do funil...');
    const fmt = (n: (typeof s.sections)[0]['lines'][0][0]) => `${n.fingering.position}e${n.fingering.embouchure}${n.holdBeats ? '…' : ''}${n.alternatives ? '/' + n.alternatives.map((a) => a.position).join() : ''}`;
    expect(s.sections.map((x) => x.lines.flat().map(fmt).join(' '))).toEqual(['2e2 2e2… 2e2 1e2', '2e1 4e2 1e2 2e2 4e3 3e4', '1e2 5e2/7']);
  });

  it('guarda o que está escrito entre os números (espaço, "-", "...") para a resumida', () => {
    const s = readCaderno([page()]).sheet;
    // "2-2 ... 2-1" · "24 12 43" · "1 5/7"
    expect(s.sections.map((x) => x.lines.flat().map((n) => n.after ?? '|'))).toEqual([
      ['-', ' ... ', '-', '|'],
      ['', ' ', '', ' ', '', '|'],
      [' ', '|'],
    ]);
  });

  it('guarda a distância de verdade entre os números (junto = mesmo tempo, longe = outro)', () => {
    const s = readCaderno([page()]).sheet;
    // "24 12": entre 2 e 4 vão de 0,05 corpo; entre 4 e 1 (com espaço) 0,55
    const a = s.sections[1]!.lines.flat().map((n) => n.gap);
    expect(a.slice(0, 2)).toEqual([0.05, 0.55]);
    expect(a.at(-1)).toBeUndefined();
  });

  it('guarda o "..." que abre a linha antes do 1º número', () => {
    const p = page();
    p.glyphs = p.glyphs.filter((g) => g.y !== 420);
    [...'...1 5'].forEach((ch, i) => ch !== ' ' && p.glyphs.push({ ch, font: 'Aptly', x: 51 + i * 22, y: 420, size: 44, w: 19.8 }));
    const s = readCaderno([p]).sheet;
    expect(s.sections[2]!.lines[0]![0]!.before).toBe('...');
  });

  it('com traços entre as seções, a caixa no meio do bloco vale para a 1ª linha também', () => {
    const p = page();
    // bloco do B com duas linhas e a caixa "B" ao lado da 2ª; traços acima e abaixo do bloco
    p.glyphs = p.glyphs.filter((g) => !(g.y === 400 && g.ch === 'B') && g.y !== 420);
    const put = (t: string, x: number, y: number, size: number, font: string) =>
      [...t].forEach((ch, i) => ch !== ' ' && p.glyphs.push({ ch, font, x: x + i * size * 0.5, y, size, w: size * 0.45 }));
    put('1 5', 51, 420, 44, 'Aptly');
    put('B', 522, 470, 21, 'Roboto-Regular');
    put('6 7', 51, 480, 44, 'Aptly');
    p.segments.push({ x1: 40, x2: 560, y1: 385, y2: 385, width: 1 }, { x1: 40, x2: 560, y1: 500, y2: 500, width: 1 });
    const s = readCaderno([p]).sheet;
    expect(s.sections.map((x) => `${x.name}:${x.lines.length}`)).toEqual(['Intr.:1', 'A:1', 'B:2']);
  });

  it('linhas parecidas uma embaixo da outra seguem em sequência; " / " com espaço não é a/b', () => {
    const p = page();
    const put = (s: string, x: number, y: number) => {
      for (const ch of s) {
        if (ch !== ' ') p.glyphs.push({ ch, font: 'Aptly', x, y, size: 44, w: 20 });
        x += 22;
      }
    };
    put('11224   /   12454', 51, 480);
    put('44661   /   44612', 51, 535);
    for (const [i, ch] of [...'(Fim)'].entries()) p.glyphs.push({ ch, font: 'Aptly', x: 51 + i * 12, y: 585, size: 24, w: 10, fill: '#5a5c61' });
    put('24', 51, 630);
    const r = readCaderno([p]);
    expect(r.sheet.sections.at(-1)!.name).toBe('Fim');
    const b = r.sheet.sections.at(-2)!;
    expect(b.lines.slice(-2).map((l) => l.map((n) => n.fingering.position).join(''))).toEqual(['1122412454', '4466144612']);
    expect(b.lines.flat().slice(-20).some((n) => n.alternatives)).toBe(false);
  });

  it('vira arranjo com ritmo provisório e a forma do papel', () => {
    const r = cadernoToImport([page()]);
    const a = r.arrangement;
    expect(a.form.map((id) => a.sections.find((s) => s.id === id)!.name)).toEqual(['Intr.', 'A', 'A', 'B']);
    expect(a.rhythmPending).toHaveLength(3);
    expect(noteName(a.voices[0]!.notes[0]!.pitch)).toBe('Mi3'); // 2 normal = Mi4 na tabela
    expect(r.issues[0]!.message).toContain('sem ritmo');
  });

  it('"2x" ao lado do rótulo repete a seção; 1ª e 2ª casa (na margem ou em colchete na linha) viram casas', () => {
    const glyphs: Glyph[] = [];
    const put = (str: string, x: number, y: number, size: number, font: string, extra: Partial<Glyph> = {}) => {
      for (const ch of str) {
        if (ch !== ' ') glyphs.push({ ch, font, x, y, size, w: size * 0.45, ...extra });
        x += size * 0.5;
      }
    };
    put('(trBone)', 480, 126, 16, 'Aptly-Bold');
    put('TESTE', 205, 132, 32, 'Aptly-Bold');
    put('Forma: || A | B | C | D | E || Ent: 3/4', 58, 177, 16, 'Roboto-Regular');
    // A com "2x" embaixo do rótulo
    put('A', 521, 230, 21, 'Roboto-Regular');
    put('11', 51, 240, 44, 'Aptly');
    put('2x', 521, 255, 18, 'Roboto-Regular', { fill: '#5a5c61' });
    // B: casas na margem ("1." e "2." sozinhos antes da linha)
    put('B', 521, 300, 21, 'Roboto-Regular');
    put('22', 51, 310, 44, 'Aptly');
    put('1.', 30, 345, 13, 'Roboto-Regular');
    put('33', 51, 360, 44, 'Aptly');
    put('2.', 30, 395, 13, 'Roboto-Regular');
    put('44', 51, 410, 44, 'Aptly');
    // C: casas em colchete no meio da linha
    put('C', 521, 450, 21, 'Roboto-Regular');
    put('1.', 51 + 3 * 22, 470, 13, 'Roboto-Regular');
    put('2.', 51 + 5 * 22, 470, 13, 'Roboto-Regular');
    put('12 34 56', 51, 505, 44, 'Aptly');
    // trecho sem rótulo (só o "2x") depois de um traço, e o rótulo seguinte repetido
    put('2x', 521, 560, 18, 'Roboto-Regular', { fill: '#5a5c61' });
    put('55', 51, 570, 44, 'Aptly');
    put('D', 521, 620, 21, 'Roboto-Regular');
    put('66', 51, 630, 44, 'Aptly');
    const segments = [530, 600].map((y) => ({ x1: 50, x2: 545, y1: y, y2: y, width: 1 }));
    const r = readCaderno([{ width: 595, height: 842, glyphs, segments, shapes: [] }]);
    const secs = r.sheet.sections;
    const pos = (ls: { fingering: { position: number } }[][]) => ls.map((l) => l.map((n) => n.fingering.position).join('')).join('|');
    // o bloco sem rótulo vira "D" e o "D" repetido depois dele vira "E", como pede a forma
    expect(secs.map((x) => [x.name, x.times ?? 1])).toEqual([
      ['A', 2],
      ['B', 1],
      ['C', 1],
      ['D', 2],
      ['E', 1],
    ]);
    expect(pos(secs[1]!.lines)).toBe('22');
    expect(secs[1]!.endings!.map((e) => [e.number, pos(e.lines)])).toEqual([
      [1, '33'],
      [2, '44'],
    ]);
    expect(pos(secs[2]!.lines)).toBe('12');
    expect(secs[2]!.endings!.map((e) => [e.number, pos(e.lines)])).toEqual([
      [1, '34'],
      [2, '56'],
    ]);
    // a forma toca A duas vezes e o B/C com as casas (duas vezes)
    const a = cadernoToImport([{ width: 595, height: 842, glyphs, segments, shapes: [] }]).arrangement;
    expect(a.form.map((id) => a.sections.find((x) => x.id === id)!.name)).toEqual(['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'E']);
  });
});

import { describe, expect, it } from 'vitest';
import { createArrangement, layoutCard, type CardLine, type LineItem } from '../src';
import { loadTurma, tiny } from './helpers';

const arr = loadTurma();
const card = layoutCard(arr, 'trombone-1');
const lines = card.blocks.filter((b): b is CardLine => b.kind === 'line');
const of = <K extends LineItem['kind']>(l: CardLine, k: K) => l.items.filter((i): i is Extract<LineItem, { kind: K }> => i.kind === k);
const digits = (l: CardLine) => of(l, 'note').map((n) => n.options.map((o) => (o ? `${o.position}${o.embouchure !== 2 ? `e${o.embouchure}` : ''}` : '?')).join('/'));

describe('layoutCard – Turma do Funil', () => {
  it('cabeçalho e forma, com repetições seguidas (A x2), frases da letra e entrada como na HONK', () => {
    expect(card.formLabel).toBe('Intro | A | B | A | B ||');
    expect(card.entry).toBe('3/4 - 5');
    expect(card.blocks.filter((b) => b.kind === 'section').map((b) => b.kind === 'section' && b.times)).toEqual([1, 2, 1]);
    expect(card.blocks.filter((b) => b.kind === 'cue').map((b) => b.kind === 'cue' && b.text)).toEqual(['Chegou a turma do funil...', 'Eu bebo sem compromisso...']);
    expect(card.blocks.filter((b) => b.kind === 'section').map((b) => b.kind === 'section' && `${b.name} ${b.meter} ${Math.round(b.tempoBpm)}`)).toEqual([
      'Intro 6/4 53',
      'A 2/4 120',
      'B 2/4 120',
    ]);
  });

  it('quebra em linhas: intro 2, A 5 (com 2ª casa embaixo da 1ª), B 4', () => {
    expect(lines).toHaveLength(11);
    const nums = lines.map((l) => of(l, 'barNumber').map((b) => b.label).join(','));
    expect(nums).toEqual(['1,2', '3', '1,2,3,4', '5,6,7,8', '9,10,11,12', '13,14,15,16', '16', '1,2,3,4', '5,6,7,8', '9,10,11,12', '13,14,15']);
  });

  it('a 2ª casa fica alinhada sob a 1ª', () => {
    const [b1, b2] = [of(lines[5]!, 'bracket'), of(lines[6]!, 'bracket')];
    expect(b1.map((b) => [b.label, b.x0])).toEqual([['1ª', b2[0]!.x0]]);
    expect(b2[0]!.label).toBe('2ª');
  });

  it('a anacruse do A fica na coluna da esquerda, no contratempo', () => {
    const a1 = lines[2]!;
    const first = of(a1, 'note')[0]!;
    expect(first.x).toBeLessThan(a1.pickupWidth);
    expect(of(a1, 'dot').filter((d) => d.x < a1.pickupWidth).map((d) => d.big)).toEqual([true, false]);
  });

  it('números e embocaduras do A1–A4 como no cartão original', () => {
    expect(digits(lines[2]!).join(' ')).toBe('2e1 4 1 2 4 2 4e3 1 1 1 2 4');
  });

  it('traz o nome da nota escrita de cada número (para quem está aprendendo)', () => {
    const names = of(lines[2]!, 'note').map((n) => n.names.join('/'));
    // 2e1 = Lá, 4 = Ré, 1 = Fá, 2 = Mi, 4e3 = Sol (tabela do trombone)
    expect(names.join(' ')).toBe('La Re Fa Mi Re Mi Sol Fa Fa Fa Mi Re');
    expect(of(lines[0]!, 'note').map((n) => n.names.join('/'))).toEqual(['Mi', 'Mi', 'Mi', 'Fa', 'Fa']);
  });

  it('a intro é uma linha só, como na HONK: 2-2 … 2-1 … 1-2', () => {
    expect([...digits(lines[0]!), ...digits(lines[1]!)]).toEqual(['2', '2', '2', '1', '1', '2']);
  });

  it('o Ré do A15 segura também na 2ª casa, desenhada na linha de baixo', () => {
    const second = lines[6]!;
    const bracket = of(second, 'bracket')[0]!;
    const cont = of(second, 'hold').find((h) => h.x0 === bracket.x0)!;
    expect(cont.x1 - cont.x0).toBe(480);
  });

  it('repetição: abre no A1, fecha na 1ª casa; barra final no fim do B', () => {
    const styles = (l: CardLine) => of(l, 'barline').filter((b) => b.style !== 'single').map((b) => b.style);
    expect(styles(lines[2]!)).toEqual(['repeat-start']);
    expect(styles(lines[5]!)).toEqual(['repeat-end']);
    expect(styles(lines[10]!)).toEqual(['final']);
  });

  it('o Fá da 2ª casa continua segurando no começo do B', () => {
    const b1 = lines[7]!;
    const cont = of(b1, 'hold')[0]!;
    expect(cont.x0).toBe(b1.pickupWidth);
    expect(cont.x1 - cont.x0).toBe(480);
  });
});

describe('layoutCard – fórmula por compasso', () => {
  it('3/4 → 3 compassos por linha e marca a troca de fórmula', () => {
    const t = tiny({ meter: { beats: 3, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }, { id: 'a4', meter: { beats: 2, unit: 4 } }];
    const l = layoutCard(t, 'v').blocks.filter((b): b is CardLine => b.kind === 'line');
    expect(l.map((x) => of(x, 'barNumber').length)).toEqual([3, 1]);
    expect(of(l[1]!, 'meter').map((m) => m.label)).toEqual(['2/4']);
    expect(of(l[0]!, 'dot').filter((d) => d.big)).toHaveLength(9);
  });

  it('6/8 tem 2 pulsos de 3 colcheias por compasso', () => {
    const t = tiny({ meter: { beats: 6, unit: 8 } });
    t.sections[0]!.bars = [{ id: 'a1' }];
    const l = layoutCard(t, 'v').blocks.find((b): b is CardLine => b.kind === 'line')!;
    expect(of(l, 'dot').map((d) => (d.big ? 'O' : '.')).join('')).toBe('O..O..');
  });
});

describe('layoutCard – linhas a/b como no caderno', () => {
  it('usa a posição escrita de cada linha e repete a da linha 1 quando a nota é igual', () => {
    const t = tiny({ meter: { beats: 2, unit: 4 } });
    t.sections[0]!.bars = [{ id: 'a1' }];
    // trompete: Sol4 escrito (som Fa4 = 65) na 6ª posição/3ª prateleira (cinza) e também na 1ª/2ª
    t.voices[0]!.notes = [
      { id: 'n1', bar: 'a1', start: 0, dur: 480, pitch: 65, fingering: { position: 6, embouchure: 3 }, alternatives: [65] },
      { id: 'n2', bar: 'a1', start: 480, dur: 480, pitch: 65, fingering: { position: 1, embouchure: 2 }, alternatives: [65], altFingerings: [{ position: 6, embouchure: 3 }] },
    ];
    const l = layoutCard(t, 'v').blocks.find((b): b is CardLine => b.kind === 'line')!;
    expect(digits(l)).toEqual(['6e3/6e3', '1/6e3']);
  });
});

describe('forma no cabeçalho do cartão', () => {
  it('repetição seguida aparece uma vez; vez diferente do "x2" leva o número', () => {
    const a = createArrangement({ title: 't', meter: { beats: 2, unit: 4 }, tempoBpm: 100, instrument: 'trombone', bars: 1 });
    const id = a.sections[0]!.id;
    a.form = [id, id, id, id];
    expect(layoutCard(a, a.voices[0]!.id).formLabel).toBe('A ||');
    a.form = [id, id, id];
    a.sections.push({ id: 'b', name: 'B', bars: [{ id: 'bb' }] });
    a.form = [id, id, 'b', id];
    expect(layoutCard(a, a.voices[0]!.id).formLabel).toBe('A | B | A 1x ||');
  });
});

describe('cartão na tela', () => {
  it('tela estreita: menos compassos por linha, nunca menos que 1 nem mais que no impresso', async () => {
    const { screenBarsPerLine } = await import('../src');
    const arr = loadTurma();
    const wide = screenBarsPerLine(arr, 100000);
    const narrow = screenBarsPerLine(arr, 2000);
    const tiny = screenBarsPerLine(arr, 10);
    for (const s of arr.sections) {
      expect(wide[s.id]).toBeGreaterThanOrEqual(narrow[s.id]!);
      expect(tiny[s.id]).toBe(1);
    }
    // 2/4 (960 por compasso): cabem 2 em 2000
    expect(Object.values(narrow).every((n) => n <= 2)).toBe(true);
  });
});

import { readFileSync } from 'node:fs';
import { layoutCard, parseArrangement } from '@pbtab/core';
import { describe, expect, it } from 'vitest';
import { LYRE_CARD, renderCardSvg, renderSheetSvg } from '../src';

const arr = parseArrangement(readFileSync(new URL('../../core/fixtures/turma-do-funil-trombone.json', import.meta.url), 'utf8'));
const card = layoutCard(arr, 'trombone-1');

describe('cartão de lira', () => {
  it('tem 7,07 × 10 cm (A4 em escala)', () => {
    expect(LYRE_CARD.widthMm).toBeCloseTo(70.71, 1);
    const { svg } = renderCardSvg(card);
    expect(svg).toMatch(/width="70.71mm" height="100mm"/);
  });

  it('título longo é comprimido para caber na faixa; curto fica natural', () => {
    const long = renderCardSvg({ ...card, title: 'Chorando se Foi' }).svg;
    expect(long).toMatch(/CHORANDO SE FOI – [^<]*<\/text>/);
    expect(long.match(/<text[^>]*textLength[^>]*>CHORANDO SE FOI/)).not.toBeNull();
    const short = renderCardSvg({ ...card, title: 'Ana' }).svg;
    expect(short.match(/<text[^>]*textLength[^>]*>ANA/)).toBeNull();
  });

  it('Turma do Funil cabe legível', () => {
    const r = renderCardSvg(card);
    expect(r.fits).toBe(true);
    expect(r.noteMm).toBeGreaterThan(2.6);
  });

  it('desenha as embocaduras: sublinhado (1), negrito (3)', () => {
    const { svg } = renderCardSvg(card);
    expect(svg).toContain('font-weight="800"');
    expect(svg).toMatch(/<line [^>]*stroke-width="[\d.]+"\/>/);
  });

  it('cada nota leva data-note, para o app destacar a que está tocando', () => {
    const { svg } = renderCardSvg(card);
    const ids = new Set(arr.voices[0]!.notes.map((n) => n.id));
    const found = [...svg.matchAll(/data-note="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(found)).toEqual(ids);
  });

  it('mostra x2 na seção, a frase da letra e a entrada', () => {
    const { svg } = renderCardSvg(card);
    expect(svg).toContain('x2 · 2/4');
    expect(svg).toContain('“Chegou a turma do funil...”');
    expect(svg).toContain('Ent: 3/4 - 5');
  });

  it('folha A4 leva 4 cartões', () => {
    const r = renderSheetSvg([card, card, card, card, card]);
    expect(r.pages).toBe(2);
    expect(r.svg.match(/<svg /g)).toHaveLength(2);
  });

  it('modo aprender: nome da nota acima do número, só quando pedido', () => {
    const plain = renderCardSvg(card).svg;
    const named = renderCardSvg(card, undefined, { names: true }).svg;
    expect(plain).not.toContain('>Sol<');
    expect(named).toContain('>Sol<');
    expect(named.match(/fill="#1f5fbf"/g)!.length).toBeGreaterThan(70);
  });

  it('6 e 8 cartões por folha, com a folha deitada e o cartão no tamanho exato', () => {
    const six = renderSheetSvg(Array(7).fill(card), LYRE_CARD, { perSheet: 6 });
    expect(six.pages).toBe(2);
    expect(six.landscape).toBe(true);
    expect(six.svg).toContain('width="297mm" height="210mm"');
    expect(six.svg.split('\n')[0]!.match(/<g transform="translate/g)).toHaveLength(6);
    const eight = renderSheetSvg(Array(8).fill(card), LYRE_CARD, { perSheet: 8 });
    expect(eight.pages).toBe(1);
    const four = renderSheetSvg(Array(4).fill(card), LYRE_CARD, { perSheet: 4 });
    expect(four.landscape).toBe(false);
    expect(four.svg).toContain('width="210mm" height="297mm"');
  });

  it('a/b apertado (notas curtas) fica uma linha em cima da outra, sem barra', () => {
    const dense = structuredClone(arr);
    const v = dense.voices[0]!;
    const bar = dense.sections[1]!.bars[1]!.id;
    v.notes = v.notes.filter((n) => n.bar !== bar);
    for (let i = 0; i < 8; i++) v.notes.push({ id: `d${i}`, bar, start: i * 120, dur: 120, pitch: 53, alternatives: [41] });
    const svg = renderCardSvg(layoutCard(dense, v.id)).svg;
    const g = svg.slice(svg.indexOf('data-note="d0"'), svg.indexOf('data-note="d1"'));
    expect(g).not.toContain('>/<');
    expect(g.match(/<text/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it('rodapé com a legenda só quando pedido', () => {
    expect(renderCardSvg(card).svg).not.toContain('contratempo');
    expect(renderCardSvg(card, LYRE_CARD, { legend: true }).svg).toContain('contratempo');
  });

  it('resumida no formato do caderno: cabeçalho da fanfarra, caixa da seção, todas as notas destacáveis', () => {
    const full = renderCardSvg(card);
    const short = renderCardSvg(card, LYRE_CARD, { style: 'compact' });
    const notes = (svg: string) => (svg.match(/data-note="/g) ?? []).length;
    expect(notes(short.svg)).toBe(notes(full.svg));
    expect(short.svg).toContain('>BOCAS<');
    expect(short.svg).toContain('(trBone)');
    expect(short.svg).toContain('Forma: ||');
    // sem régua de tempos: nenhum círculo
    expect(short.svg).not.toContain('<circle');
    expect(short.fits).toBe(true);
  });

  it('resumida segue as linhas e os separadores do caderno quando a música veio de um', () => {
    const a = structuredClone(arr);
    const v = a.voices[0]!;
    const ord = [...v.notes];
    // as 3 primeiras notas: "2-2 ... 2" e a linha termina na 3ª
    ord[0]!.written = { after: '-' };
    ord[1]!.written = { after: ' ... ' };
    ord[2]!.written = { lineEnd: true };
    const svg = renderCardSvg(layoutCard(a, v.id), LYRE_CARD, { style: 'compact' }).svg;
    expect(svg).toMatch(/>-<\/text>/);
    expect(svg).toMatch(/>\.\.\.<\/text>/);
  });

  it('resumida usa a distância do papel entre os números', () => {
    const a = structuredClone(arr);
    const v = a.voices[0]!;
    const [n0, n1, n2] = v.notes;
    n0!.written = { after: '', gap: 0.05 };
    n1!.written = { after: ' ', gap: 1.6 };
    n2!.written = { lineEnd: true };
    const svg = renderCardSvg(layoutCard(a, v.id), LYRE_CARD, { style: 'compact' }).svg;
    const xs = [n0!, n1!, n2!].map((n) => Number(new RegExp(`data-note="${n.id}"><text x="([\\d.]+)"`).exec(svg)![1]));
    // 1º→2º bem junto; 2º→3º bem longe
    expect(xs[2]! - xs[1]!).toBeGreaterThan((xs[1]! - xs[0]!) * 2.5);
  });

  it('na tela o cartão cresce para baixo em vez de encolher a letra', () => {
    const tall = { widthMm: LYRE_CARD.widthMm, heightMm: 1000 };
    for (const style of ['full', 'compact'] as const) {
      const fixed = renderCardSvg(card, LYRE_CARD, { style });
      const fit = renderCardSvg(card, tall, { style, fitHeight: true });
      const h = Number(/height="([\d.]+)mm"/.exec(fit.svg)![1]);
      expect(h).toBeLessThan(1000);
      expect(fit.noteMm).toBeGreaterThanOrEqual(fixed.noteMm - 0.01);
    }
  });
});

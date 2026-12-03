import { stringifyArrangement } from '@pbtab/core';
import turma from '@pbtab/core/fixtures/turma-do-funil-trombone.json';
import { describe, expect, it } from 'vitest';
import { moveItem, parseLibraryJson } from '../src/library';

describe('repertório', () => {
  it('move itens para cima e para baixo', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
  });

  it('lê uma música avulsa', () => {
    const r = parseLibraryJson(JSON.stringify(turma));
    expect(r.songs.map((s) => s.title)).toEqual(['Turma do Funil']);
    expect(r.setlists).toEqual([]);
  });

  it('lê um arquivo de repertório e descarta itens sem música', () => {
    const song = JSON.parse(stringifyArrangement(parseLibraryJson(JSON.stringify(turma)).songs[0]!));
    const r = parseLibraryJson(JSON.stringify({ kind: 'pbtab-setlist', version: 1, setlist: { id: 'rep-1', name: 'HONK', items: [{ arrangementId: song.id }, { arrangementId: 'sumiu' }] }, songs: [song] }));
    expect(r.setlists).toEqual([{ id: 'rep-1', name: 'HONK', items: [{ arrangementId: song.id }] }]);
    expect(r.songs).toHaveLength(1);
  });

  it('avisa em português quando o arquivo não é JSON', () => {
    expect(() => parseLibraryJson('oi')).toThrow('JSON válido');
  });

  it('lê a biblioteca inteira: várias músicas e vários repertórios', () => {
    const song = JSON.parse(stringifyArrangement(parseLibraryJson(JSON.stringify(turma)).songs[0]!));
    const r = parseLibraryJson(
      JSON.stringify({ kind: 'pbtab-library', version: 1, songs: [song], setlists: [{ id: 'a', name: 'HONK SP', items: [{ arrangementId: song.id }] }, { id: 'b', name: 'Carnaval', items: [{ arrangementId: 'x' }] }] }),
    );
    expect(r.songs).toHaveLength(1);
    expect(r.setlists.map((s) => [s.name, s.items.length])).toEqual([['HONK SP', 1], ['Carnaval', 0]]);
  });
});

describe('impressão da música', () => {
  it('não muda depois de salvar e ler de novo', async () => {
    const { songHash } = await import('../src/library');
    const a = parseLibraryJson(JSON.stringify(turma)).songs[0]!;
    const again = parseLibraryJson(JSON.stringify(JSON.parse(JSON.stringify(a)))).songs[0]!;
    expect(songHash(again)).toBe(songHash(a));
    expect(songHash({ ...a, title: 'Outra' })).not.toBe(songHash(a));
  });
});

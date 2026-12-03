import { describe, expect, it } from 'vitest';
import { driveFolderId, isSupported, linksFromHtml, urlsFromIndex } from '../src/sources';

describe('fontes de músicas', () => {
  it('reconhece os arquivos que o app lê', () => {
    expect(['a.pbtab.json', 'b.PDF', 'c.mxl', 'd.musicxml', 'e.xml'].every(isSupported)).toBe(true);
    expect(isSupported('foto.jpg')).toBe(false);
    expect(isSupported('.oculto.pdf')).toBe(false);
  });

  it('lê os links de uma página de pasta (http-server / python)', () => {
    const html = `<ul><li><a href="../">..</a></li><li><a href="Turma%20do%20Funil.pbtab.json">Turma</a></li>
      <li><a href="beirut.pdf?x=1">beirut</a></li><li><a href="capa.jpg">capa</a></li><li><a href="sub/">sub/</a></li></ul>`;
    expect(linksFromHtml(html, 'http://localhost:8080/musicas/')).toEqual([
      'http://localhost:8080/musicas/Turma%20do%20Funil.pbtab.json',
      'http://localhost:8080/musicas/beirut.pdf',
    ]);
  });

  it('lê um índice JSON e diferencia de uma música', () => {
    expect(urlsFromIndex(['a.pbtab.json', 'b.pdf', 'c.txt'], 'https://x.org/m/index.json')).toEqual(['https://x.org/m/a.pbtab.json', 'https://x.org/m/b.pdf']);
    expect(urlsFromIndex({ files: ['https://y.org/z.mxl'] }, 'https://x.org/')).toEqual(['https://y.org/z.mxl']);
    expect(urlsFromIndex({ schemaVersion: 1, title: 'Música' }, 'https://x.org/')).toBeNull();
  });

  it('tira o ID da pasta do link do Drive', () => {
    expect(driveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing')).toBe('1AbCdEfGhIjKlMnOp');
    expect(driveFolderId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toBe('1AbCdEfGhIjKlMnOp');
    expect(driveFolderId('1AbCdEfGhIjKlMnOp')).toBe('1AbCdEfGhIjKlMnOp');
    expect(driveFolderId('qualquer coisa')).toBeNull();
  });
});

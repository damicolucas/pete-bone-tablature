// Fontes dentro do app (sem depender do Google Fonts): Barlow para a interface e
// Barlow Condensed para títulos e para os números do cartão.
import bc500 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-500-normal.woff2?url';
import bc700 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2?url';
import bc800 from '@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2?url';
import b400 from '@fontsource/barlow/files/barlow-latin-400-normal.woff2?url';
import b500 from '@fontsource/barlow/files/barlow-latin-500-normal.woff2?url';
import b600 from '@fontsource/barlow/files/barlow-latin-600-normal.woff2?url';
import b700 from '@fontsource/barlow/files/barlow-latin-700-normal.woff2?url';
import b800 from '@fontsource/barlow/files/barlow-latin-800-normal.woff2?url';

const FACES: [string, number, string][] = [
  ['Barlow Condensed', 500, bc500],
  ['Barlow Condensed', 700, bc700],
  ['Barlow Condensed', 800, bc800],
  ['Barlow', 400, b400],
  ['Barlow', 500, b500],
  ['Barlow', 600, b600],
  ['Barlow', 700, b700],
  ['Barlow', 800, b800],
];

const css = (src: (url: string) => string) => FACES.map(([family, weight, url]) => `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(${src(url)}) format('woff2')}`).join('\n');

/** Põe as fontes na página. */
export function installFonts() {
  const st = document.createElement('style');
  st.textContent = css((u) => u);
  document.head.appendChild(st);
}

let embedded: Promise<string> | null = null;
/** As mesmas fontes como data: URI, para um SVG desenhado fora da página (imagem do PDF). */
export function embeddedFontCss(): Promise<string> {
  embedded ??= (async () => {
    const data = new Map<string, string>();
    for (const [, , url] of FACES) {
      if (url.startsWith('data:')) data.set(url, url);
      else {
        const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        data.set(url, `data:font/woff2;base64,${btoa(bin)}`);
      }
    }
    return css((u) => data.get(u)!);
  })();
  return embedded;
}

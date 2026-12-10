// Remendos para navegadores antigos (o pacote "legacy" já traz o resto pelo core-js).
// fetch só chegou no Chrome 42; o whatwg-fetch só entra se faltar.
import 'whatwg-fetch';
// Blob.text()/arrayBuffer() só existem a partir do Chrome 76: lê pelo FileReader.
const proto = typeof Blob !== 'undefined' ? (Blob.prototype as unknown as Record<string, unknown>) : null;
function read(b: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string | ArrayBuffer);
    r.onerror = () => reject(r.error);
    if (as === 'text') r.readAsText(b);
    else r.readAsArrayBuffer(b);
  });
}
if (proto && !proto.text) proto.text = function (this: Blob) {
  return read(this, 'text');
};
if (proto && !proto.arrayBuffer) proto.arrayBuffer = function (this: Blob) {
  return read(this, 'buffer');
};
export {};

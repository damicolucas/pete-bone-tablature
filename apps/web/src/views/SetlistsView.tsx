import type { Library } from '../store';
import type { PrintJob } from './PrintView';

/** Repertórios: listas com a ordem das músicas (etapa 6). */
export function SetlistsView(_: { lib: Library; onOpen: (id: string) => void; onPrint: (job: PrintJob) => void }) {
  return <p className="hint">Em construção.</p>;
}

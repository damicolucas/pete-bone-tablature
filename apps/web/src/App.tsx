import type { Arrangement, ImportResult } from '@pbtab/core';
import { useEffect, useRef, useState } from 'react';
import { copyText, readSharedFromHash, shareLink } from './share';
import { useLibrary } from './store';
import { LearnView } from './views/LearnView';
import { LibraryView } from './views/LibraryView';
import { PrintView, type PrintJob } from './views/PrintView';
import { SetlistsView } from './views/SetlistsView';
import { SongView } from './views/SongView';

type Route = { view: 'library' } | { view: 'song'; id: string; edit?: boolean } | { view: 'setlists' } | { view: 'learn' } | { view: 'print'; job: PrintJob; back: Route };

export function App() {
  const lib = useLibrary();
  const [route, setRouteState] = useState<Route>({ view: 'library' });

  // navegação com o histórico do navegador: o "voltar" do celular volta para a tela anterior,
  // cada tela nova abre no topo e, ao voltar, a lista reabre onde estava
  const setRoute = (next: Route) => {
    try {
      history.replaceState({ ...(history.state ?? {}), route: routeKey(route), scroll: window.scrollY }, '');
      history.pushState({ route: routeKey(next) }, '');
      depth.current++;
    } catch {
      /* sem histórico (visualização): só troca a tela */
    }
    routes.current.set(routeKey(next), next);
    setRouteState(next);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  };
  const routes = useRef(new Map<string, Route>());
  const depth = useRef(0);
  const goBack = (fallback: Route) => {
    if (depth.current > 0) history.back();
    else setRouteState(fallback);
  };
  useEffect(() => {
    routes.current.set('library', { view: 'library' });
    try {
      history.replaceState({ route: 'library' }, '');
    } catch {
      /* ok */
    }
    const onPop = (e: PopStateEvent) => {
      const st = e.state as { route?: string; scroll?: number } | null;
      depth.current = Math.max(0, depth.current - 1);
      const r = (st?.route && routes.current.get(st.route)) || { view: 'library' as const };
      setRouteState(r);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, st?.scroll ?? 0)));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [report, setReport] = useState<(ImportResult & { file: string }) | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // música recebida por link (#m=...)
  useEffect(() => {
    const shared = readSharedFromHash();
    if (shared) {
      lib.upsert(shared);
      setRoute({ view: 'song', id: shared.id });
      setToast(`“${shared.title}” recebida por link e salva na biblioteca.`);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const open = (id: string, edit = false) => setRoute({ view: 'song', id, edit });
  const song = route.view === 'song' ? lib.songs.find((s) => s.id === route.id) : undefined;
  const print = (job: PrintJob) => setRoute({ view: 'print', job, back: route });
  const share = async (a: Arrangement) => {
    const url = shareLink(a);
    setToast((await copyText(url)) ? 'Link copiado. Quem abrir recebe a música no app.' : `Copie o link: ${url}`);
  };

  if (route.view === 'print') return <PrintView job={route.job} onClose={() => goBack(route.back)} />;

  return (
    <div className="app">
      <header className="top">
        <button className="brand" onClick={() => setRoute({ view: 'library' })}>
          <strong>Tablatura Pete Bone</strong>
        </button>
        <nav className="tabs" aria-label="Seções do app">
          <button className={route.view === 'library' || route.view === 'song' ? 'on' : ''} onClick={() => setRoute({ view: 'library' })}>
            Músicas
          </button>
          <button className={route.view === 'setlists' ? 'on' : ''} onClick={() => setRoute({ view: 'setlists' })}>
            Repertórios
          </button>
          <button className={route.view === 'learn' ? 'on' : ''} onClick={() => setRoute({ view: 'learn' })}>
            Aprender
          </button>
        </nav>
      </header>
      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
      {route.view === 'library' && (
        <LibraryView
          lib={lib}
          onOpen={(id, edit) => (setReport(null), open(id, edit))}
          onImported={(r, a) => {
            setReport(r);
            open(a.id);
          }}
        />
      )}
      {route.view === 'song' && song && (
        <>
          <button className="link back" onClick={() => goBack({ view: 'library' })}>
            ← Músicas
          </button>
          <SongView
            key={song.id}
            song={song}
            startInEditor={route.edit}
            lib={lib}
            report={report}
            onOpen={open}
            onShare={share}
          />
        </>
      )}
      {route.view === 'song' && !song && <p className="hint">Música não encontrada.</p>}
      {route.view === 'learn' && <LearnView />}
      {route.view === 'setlists' && <SetlistsView lib={lib} onOpen={open} onPrint={print} />}
    </div>
  );
}

function routeKey(r: Route): string {
  return r.view === 'song' ? `song:${r.id}:${r.edit ? 'e' : ''}` : r.view === 'print' ? `print:${r.job.title ?? r.job.songs.map((x) => x.id).join(',')}:${r.job.voiceName}:${r.job.perSheet ?? ''}:${r.job.size}` : r.view;
}

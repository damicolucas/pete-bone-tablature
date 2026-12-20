import type { Arrangement, ImportResult } from '@pbtab/core';
import { useEffect, useRef, useState } from 'react';
import { copyText, readSharedFromHash, shareLink } from './share';
import { useLibrary } from './store';
import { Icon, type IconName } from './ui';
import mark from './assets/mark.svg?raw';
import { LearnView } from './views/LearnView';
import { LibraryView } from './views/LibraryView';
import { PrintView, type PrintJob } from './views/PrintView';
import { SetlistsView } from './views/SetlistsView';
import { SongView, type SongNav } from './views/SongView';

type Route = { view: 'library' } | { view: 'song'; id: string; edit?: boolean; list?: string } | { view: 'setlists'; id?: string } | { view: 'learn' } | { view: 'print'; job: PrintJob; back: Route };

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
  // aberta de um repertório: a música sabe a anterior e a próxima
  const openInList = (id: string, list: string) => setRoute({ view: 'song', id, list });
  // trocar de música dentro do repertório não empilha telas: "voltar" volta para o repertório
  const swapSong = (id: string, list: string) => {
    const next: Route = { view: 'song', id, list };
    try {
      history.replaceState({ route: routeKey(next) }, '');
    } catch {
      /* sem histórico */
    }
    routes.current.set(routeKey(next), next);
    setRouteState(next);
    requestAnimationFrame(() => window.scrollTo(0, 0));
  };
  const song = route.view === 'song' ? lib.songs.find((s) => s.id === route.id) : undefined;
  const print = (job: PrintJob) => setRoute({ view: 'print', job, back: route });
  const share = async (a: Arrangement) => {
    const url = shareLink(a);
    setToast((await copyText(url)) ? 'Link copiado. Quem abrir recebe a música no app.' : `Copie o link: ${url}`);
  };

  if (route.view === 'print') return <PrintView job={route.job} onClose={() => goBack(route.back)} />;

  const nav: { key: 'library' | 'setlists' | 'learn'; label: string; icon: IconName }[] = [
    { key: 'library', label: 'Músicas', icon: 'library' },
    { key: 'setlists', label: 'Repertórios', icon: 'list' },
    { key: 'learn', label: 'Aprender', icon: 'learn' },
  ];
  const current = route.view === 'song' ? 'library' : route.view;

  return (
    <div className={`app${route.view === 'song' ? ' with-player' : ''}`}>
      <aside className="side" aria-label="Navegação">
        <button className="brand" onClick={() => setRoute({ view: 'library' })}>
          <span className="brand-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
          <span>Bonepetite</span>
        </button>
        <nav className="nav">
          {nav.map((n) => (
            <button key={n.key} className={current === n.key ? 'on' : ''} aria-current={current === n.key ? 'page' : undefined} onClick={() => setRoute({ view: n.key })}>
              <Icon name={n.icon} size={22} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        {lib.setlists.length > 0 && (
          <div className="side-lists">
            <p className="side-title">Seus repertórios</p>
            <ul>
              {lib.setlists.map((l) => (
                <li key={l.id}>
                  <button className={route.view === 'setlists' && route.id === l.id ? 'on' : ''} onClick={() => setRoute({ view: 'setlists', id: l.id })}>
                    <span>{l.name}</span>
                    <small>{l.items.length} músicas</small>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
      <main className="main">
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
          <SongView
            key={song.id}
            song={song}
            startInEditor={route.edit}
            lib={lib}
            report={report}
            nav={route.list ? listNav(lib, route.list, song.id) : undefined}
            onGo={(id) => route.list && swapSong(id, route.list)}
            onOpen={open}
            onShare={share}
            onBack={() => goBack(route.list ? { view: 'setlists', id: route.list } : { view: 'library' })}
            onToast={setToast}
          />
        )}
        {route.view === 'song' && !song && <p className="hint">Música não encontrada.</p>}
        {route.view === 'learn' && <LearnView />}
        {route.view === 'setlists' && <SetlistsView key={route.id ?? 'all'} lib={lib} initialId={route.id} onOpen={openInList} onPrint={print} onToast={setToast} />}
      </main>
    </div>
  );
}

function routeKey(r: Route): string {
  return r.view === 'song' ? `song:${r.id}:${r.edit ? 'e' : ''}:${r.list ?? ''}` : r.view === 'setlists' ? `setlists:${r.id ?? ''}` : r.view === 'print' ? `print:${r.job.title ?? r.job.songs.map((x) => x.id).join(',')}:${r.job.voiceName}:${r.job.perSheet ?? ''}:${r.job.size}` : r.view;
}

/** Lugar da música no repertório: anterior, próxima e posição. */
function listNav(lib: ReturnType<typeof useLibrary>, listId: string, songId: string): SongNav | undefined {
  const list = lib.setlists.find((l) => l.id === listId);
  if (!list) return undefined;
  const items = list.items.map((it) => lib.songs.find((s) => s.id === it.arrangementId)).filter((s): s is NonNullable<typeof s> => !!s);
  const i = items.findIndex((s) => s.id === songId);
  if (i < 0) return undefined;
  return { listName: list.name, index: i, total: items.length, prev: items[i - 1], next: items[i + 1] };
}

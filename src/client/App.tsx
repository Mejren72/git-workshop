import { useEffect, useRef } from 'react';
import { labById, lessonById } from '../shared/content/index.ts';
import { LabPage } from './lab/LabPage.tsx';
import { Dashboard, DiagnosticPage, LessonPage, NotFound, ProgressPage, ReferencePage } from './pages.tsx';
import { useProgress, useRoute } from './store.tsx';

const NAV = [
  ['/', 'Dashboard'],
  ['/lesson', 'Lessons'],
  ['/labs', 'Labs'],
  ['/reference', 'Cheat sheet'],
  ['/progress', 'Progress'],
] as const;

function Page() {
  const { parts } = useRoute();
  const [section, id] = parts;
  if (!section) return <Dashboard />;
  if (section === 'lesson') return id && lessonById.has(id) ? <LessonPage id={id} /> : id ? <NotFound /> : <LessonPage id="l-what-is-git" />;
  if (section === 'lab') return id && labById.has(id) ? <LabPage key={id} id={id} /> : <NotFound />;
  if (section === 'labs') return <Dashboard />;
  if (section === 'reference') return <ReferencePage />;
  if (section === 'progress') return <ProgressPage />;
  if (section === 'diagnostic') return <DiagnosticPage />;
  return <NotFound />;
}

export function App() {
  const { path, parts } = useRoute();
  const { error, refresh } = useProgress();
  const first = useRef(true);

  // Move focus to the new page heading on navigation so keyboard and screen-reader users land on the content.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (parts[0] === 'labs') document.getElementById('practice-h')?.scrollIntoView();
    else window.scrollTo(0, 0);
    requestAnimationFrame(() => document.getElementById('page-title')?.focus());
  }, [path]);

  const current = (to: string) => (to === '/' ? path === '/' : `/${parts[0] ?? ''}` === to || (to === '/lesson' && parts[0] === 'diagnostic'));

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="site-header">
        <div className="inner">
          <a className="brand" href="#/">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="#0d7a72" />
              <circle cx="11" cy="9" r="3" fill="#fff" />
              <circle cx="11" cy="23" r="3" fill="#fff" />
              <circle cx="22" cy="14" r="3" fill="#fff" />
              <path d="M11 12v8M22 17c0 3-4 4-9 5" stroke="#fff" strokeWidth="2" fill="none" />
            </svg>
            Git Workshop
          </a>
          <nav className="nav" aria-label="Main">
            {NAV.map(([to, label]) => (
              <a key={to} href={`#${to}`} aria-current={current(to) ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
          <span className="header-status">Offline sandbox · progress saved locally</span>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {error && (
          <div className="banner banner-error" role="alert">
            <span>Progress could not be loaded ({error}). Lessons still work; saving resumes when the server is back.</span>
            <button className="btn btn-sm" type="button" onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        <Page />
      </main>
    </>
  );
}

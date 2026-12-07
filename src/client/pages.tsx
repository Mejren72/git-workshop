import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DIAGNOSTIC, LABS, LESSONS, REFERENCE, UNITS, labById, lessonById, lessonsInUnit, unitById, type Lesson } from '../shared/content/index.ts';
import { api } from './api.ts';
import { Blocks, CopyBlock, Quiz, Rich } from './components.tsx';
import { navigate, useProgress, useRoute } from './store.tsx';

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const Bar = ({ value, label }: { value: number; label: string }) => (
  <div className="progress-bar" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
    <span style={{ width: `${value}%` }} />
  </div>
);

function Title({ children, eyebrow }: { children: ReactNode; eyebrow?: string }) {
  return (
    <>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 tabIndex={-1} id="page-title">{children}</h1>
    </>
  );
}

// ---------------- dashboard ----------------
export function Dashboard() {
  const { progress } = useProgress();
  const done = progress?.lessons ?? {};
  const startUnit = progress?.diagnostic?.chosen ?? 'u1-basics';
  const next =
    (progress?.resume && (progress.resume.kind === 'lab' ? labById.get(progress.resume.id) : lessonById.get(progress.resume.id)) && progress.resume) ||
    null;
  const firstOpen = LESSONS.find((l) => !done[l.id] && unitById.get(l.unitId)!.number >= unitById.get(startUnit)!.number) ?? LESSONS.find((l) => !done[l.id]);
  const resumeTitle = next ? (next.kind === 'lab' ? labById.get(next.id)!.title : lessonById.get(next.id)!.title) : null;
  const lessonsDone = LESSONS.filter((l) => done[l.id]).length;
  const labsDone = LABS.filter((l) => progress?.labs[l.id]?.completedAt).length;

  return (
    <>
      <div className="hero">
        <section className="card continue-card" aria-labelledby="continue-h">
          <p className="eyebrow">Continue learning</p>
          <h1 tabIndex={-1} id="page-title" className="visually-hidden">Git Workshop dashboard</h1>
          {next && resumeTitle ? (
            <>
              <h2 id="continue-h">{resumeTitle}</h2>
              <p>You were last in this {next.kind}. Pick up where you left off.</p>
              <div className="row">
                <a className="btn btn-primary" href={`#/${next.kind}/${next.id}`}>Resume {next.kind}</a>
                {firstOpen && firstOpen.id !== next.id && <a className="btn" href={`#/lesson/${firstOpen.id}`}>Next lesson: {firstOpen.title}</a>}
              </div>
            </>
          ) : firstOpen ? (
            <>
              <h2 id="continue-h">{lessonsDone ? firstOpen.title : 'Start with the basics'}</h2>
              <p>{lessonsDone ? 'Your next unfinished lesson.' : 'Short lessons, each with one outcome, an example, a practice task and a quick check.'}</p>
              <div className="row">
                <a className="btn btn-primary" href={`#/lesson/${firstOpen.id}`}>{lessonsDone ? 'Continue' : 'Start lesson 1'}</a>
                {!progress?.diagnostic && <a className="btn" href="#/diagnostic">Not new to Git? Take the 2-minute check</a>}
              </div>
            </>
          ) : (
            <>
              <h2 id="continue-h">Every lesson complete</h2>
              <p>Use the labs and cheat sheet to keep your skills sharp.</p>
            </>
          )}
        </section>
        <section className="card" aria-labelledby="glance-h">
          <h2 id="glance-h" style={{ fontSize: '1.05rem' }}>Your progress</h2>
          <p style={{ margin: '0.4rem 0 0.3rem' }}>{lessonsDone} of {LESSONS.length} lessons</p>
          <Bar value={pct(lessonsDone, LESSONS.length)} label="Lessons complete" />
          <p style={{ margin: '0.8rem 0 0.3rem' }}>{labsDone} of {LABS.length} labs</p>
          <Bar value={pct(labsDone, LABS.length)} label="Labs complete" />
          {progress?.diagnostic && (
            <p className="muted" style={{ fontSize: '0.88rem', marginBottom: 0 }}>
              Starting point: Unit {unitById.get(progress.diagnostic.chosen)?.number}. <a href="#/diagnostic">Change</a>
            </p>
          )}
          <p style={{ marginBottom: 0 }}><a href="#/progress">Full progress view</a></p>
        </section>
      </div>

      <section className="section" aria-labelledby="practice-h">
        <div className="section-head">
          <h2 id="practice-h">Practice labs</h2>
          <a href="#/reference">Open the cheat sheet</a>
        </div>
        <div className="grid grid-3">
          {LABS.map((lab) => {
            const s = progress?.labs[lab.id];
            return (
              <a key={lab.id} className="card lab-card" href={`#/lab/${lab.id}`}>
                <span className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="unit-num">Unit {unitById.get(lab.unitId)!.number}</span>
                  {s?.completedAt ? <span className="badge badge-ok">✓ Complete</span> : s?.step ? <span className="badge badge-accent">In progress · {s.step}/{s.steps}</span> : <span className="badge">Not started</span>}
                </span>
                <strong>{lab.title}</strong>
                <span className="muted" style={{ fontSize: '0.9rem' }}>{lab.summary}</span>
              </a>
            );
          })}
        </div>
      </section>

      <section className="section" aria-labelledby="map-h">
        <div className="section-head">
          <h2 id="map-h">Course map</h2>
          <span className="muted" style={{ fontSize: '0.9rem' }}>8 units · {LESSONS.length} lessons</span>
        </div>
        <div className="grid grid-2">
          {UNITS.map((u) => {
            const ls = lessonsInUnit(u.id);
            const n = ls.filter((l) => done[l.id]).length;
            return (
              <section key={u.id} className="card unit-card" aria-labelledby={`${u.id}-h`}>
                <header>
                  <div>
                    <span className="unit-num">Unit {u.number}</span>
                    <h3 id={`${u.id}-h`} style={{ margin: 0 }}>{u.title}</h3>
                  </div>
                  <span className="row">
                    {u.elective && <span className="badge badge-warn">Elective</span>}
                    {progress?.diagnostic?.chosen === u.id && <span className="badge badge-accent">Your start</span>}
                    <span className={`badge ${n === ls.length ? 'badge-ok' : ''}`}>{n}/{ls.length} done</span>
                  </span>
                </header>
                <p className="muted" style={{ margin: 0, fontSize: '0.92rem' }}>{u.summary}</p>
                <Bar value={pct(n, ls.length)} label={`Unit ${u.number} progress`} />
                <ul className="lesson-links">
                  {ls.map((l) => (
                    <li key={l.id}>
                      <a href={`#/lesson/${l.id}`}>
                        <span className={`tick ${done[l.id] ? '' : 'todo'}`}>{done[l.id] ? '✓ Done' : `${l.minutes} min`}</span>
                        {l.title}
                      </a>
                    </li>
                  ))}
                  {u.labIds.map((id) => (
                    <li key={id}>
                      <a href={`#/lab/${id}`}>
                        <span className={`tick ${progress?.labs[id]?.completedAt ? '' : 'todo'}`}>{progress?.labs[id]?.completedAt ? '✓ Done' : 'Lab'}</span>
                        {labById.get(id)!.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </section>
    </>
  );
}

// ---------------- lesson ----------------
export function LessonPage({ id }: { id: string }) {
  const lesson = lessonById.get(id)!;
  const unit = unitById.get(lesson.unitId)!;
  const { progress, setProgress } = useProgress();
  const [status, setStatus] = useState<string | null>(null);
  const idx = LESSONS.indexOf(lesson);
  const next: Lesson | undefined = LESSONS[idx + 1];
  const prev: Lesson | undefined = LESSONS[idx - 1];
  const done = !!progress?.lessons[id];
  const refs = REFERENCE.filter((r) => r.lessonId === id);

  useEffect(() => {
    setStatus(null);
    void api.resume('lesson', id).catch(() => undefined);
  }, [id]);

  const complete = async (go: boolean) => {
    try {
      setProgress(await api.completeLesson(id));
      setStatus('Lesson marked complete.');
      if (go && next) navigate(`/lesson/${next.id}`);
    } catch (e) {
      setStatus(`Could not save: ${(e as Error).message}. Try again when the server is running.`);
    }
  };

  return (
    <div className="lesson-layout">
      <nav className="navigator navigator-wrap" aria-label="Lessons">
        {UNITS.map((u) => (
          <details key={u.id} open={u.id === unit.id}>
            <summary>
              <span className="unit-num">{u.number}</span> {u.title}
            </summary>
            <ul>
              {lessonsInUnit(u.id).map((l) => (
                <li key={l.id}>
                  <a href={`#/lesson/${l.id}`} aria-current={l.id === id ? 'page' : undefined}>
                    {progress?.lessons[l.id] ? <span aria-label="done">✓</span> : <span aria-hidden="true">·</span>} {l.title}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </nav>

      <article className="article">
        <Title eyebrow={`Unit ${unit.number} · ${unit.title} · ${lesson.minutes} min${done ? ' · ✓ Complete' : ''}`}>{lesson.title}</Title>
        <p className="outcome">
          <strong>Outcome:</strong> <Rich text={lesson.outcome} />
        </p>
        <Blocks blocks={lesson.body} />

        <section className="practice" aria-labelledby="practice-h">
          <h2 id="practice-h">Practice</h2>
          <p><Rich text={lesson.practice.text} /></p>
          {lesson.practice.commands && <CopyBlock code={lesson.practice.commands.join('\n')} />}
          {lesson.practice.labId && (
            <a className="btn btn-primary btn-sm" href={`#/lab/${lesson.practice.labId}`}>Open lab: {labById.get(lesson.practice.labId)!.title}</a>
          )}
        </section>

        <Quiz key={lesson.check.id} question={lesson.check} />

        {refs.length > 0 && (
          <section aria-labelledby="refs-h" style={{ marginTop: '1.5rem' }}>
            <h2 id="refs-h" style={{ fontSize: '1rem' }}>In the cheat sheet</h2>
            <ul>
              {refs.map((r) => (
                <li key={r.id}><a href={`#/reference?q=${encodeURIComponent(r.kind === 'error' ? r.task : r.command.split('\n')[0])}`}>{r.task}</a></li>
              ))}
            </ul>
          </section>
        )}

        <footer className="lesson-footer row">
          {prev ? <a className="btn" href={`#/lesson/${prev.id}`}>← {prev.title}</a> : <span />}
          <span style={{ flex: 1 }} />
          {!done && <button className="btn" type="button" onClick={() => complete(false)}>Mark complete</button>}
          {next ? (
            <button className="btn btn-primary" type="button" onClick={() => (done ? navigate(`/lesson/${next.id}`) : complete(true))}>
              {done ? 'Next' : 'Complete and continue'}: {next.title} →
            </button>
          ) : (
            !done ? null : <a className="btn btn-primary" href="#/progress">See your progress</a>
          )}
        </footer>
        <p role="status" className="muted">{status}</p>
      </article>
    </div>
  );
}

// ---------------- reference / cheat sheet ----------------
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function ReferencePage() {
  const { params } = useRoute();
  const q = params.get('q') ?? '';
  const kind = params.get('kind') ?? 'all';
  const cat = params.get('cat') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);

  const set = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ q, kind, cat, ...patch });
    for (const [k, v] of [...p]) if (!v || (k === 'kind' && v === 'all')) p.delete(k);
    const s = p.toString();
    history.replaceState(null, '', `#/reference${s ? `?${s}` : ''}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  const cats = useMemo(() => [...new Set(REFERENCE.filter((r) => kind === 'all' || r.kind === kind).map((r) => r.category))], [kind]);
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = REFERENCE.filter(
    (r) =>
      (kind === 'all' || r.kind === kind) &&
      (!cat || r.category === cat) &&
      terms.every((t) => `${r.task} ${r.command} ${r.detail ?? ''} ${r.category}`.toLowerCase().includes(t)),
  );

  return (
    <>
      <Title eyebrow="Reference">Cheat sheet</Title>
      <p className="lede">Search by command, by what you want to do, or paste an error message.</p>
      <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>
          Search
          <input
            type="search"
            value={text}
            placeholder="e.g. undo last commit, rejected, git stash"
            onChange={(e) => {
              setText(e.target.value);
              set({ q: e.target.value });
            }}
          />
        </label>
        <div className="filter-chips" role="group" aria-label="Show" style={{ margin: 0 }}>
          {[['all', 'All'], ['command', 'Commands'], ['error', 'Errors']].map(([k, l]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => set({ kind: k, cat: '' })}>{l}</button>
          ))}
        </div>
      </form>
      <div className="filter-chips" role="group" aria-label="Category">
        <button type="button" aria-pressed={!cat} onClick={() => set({ cat: '' })}>Every category</button>
        {cats.map((c) => (
          <button key={c} type="button" aria-pressed={cat === c} onClick={() => set({ cat: cat === c ? '' : c })}>{c}</button>
        ))}
      </div>
      <p role="status" className="muted">{hits.length} {hits.length === 1 ? 'entry' : 'entries'}{q ? ` for “${q}”` : ''}</p>
      {hits.length === 0 ? (
        <div className="empty">
          <p><strong>No entries match.</strong></p>
          <p>Try fewer words, a single command such as <code>reset</code>, or part of the error text.</p>
          <button className="btn btn-sm" type="button" onClick={() => set({ q: '', cat: '', kind: 'all' })}>Clear search</button>
        </div>
      ) : (
        <div>
          {hits.map((r) => (
            <div key={r.id} className="ref-item">
              <div>
                <span className={`badge ${r.kind === 'error' ? 'badge-danger' : ''}`}>{r.kind === 'error' ? 'Error' : r.category}</span>
                <p style={{ margin: '0.35rem 0 0', fontWeight: 600 }} className={r.kind === 'error' ? 'mono' : ''}><Highlight text={r.task} q={terms[0] ?? ''} /></p>
                {r.detail && <p className="muted" style={{ margin: '0.25rem 0 0', fontSize: '0.9rem' }}><Rich text={r.detail} /></p>}
                <a href={`#/lesson/${r.lessonId}`} style={{ fontSize: '0.88rem' }}>Lesson: {lessonById.get(r.lessonId)!.title}</a>
              </div>
              <div>
                {r.kind === 'error' ? (
                  <>
                    <span className="eyebrow">Fix</span>
                    <p style={{ margin: 0 }}><Rich text={r.command} /></p>
                  </>
                ) : (
                  <CopyBlock code={r.command} />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------- progress ----------------
export function ProgressPage() {
  const { progress, error } = useProgress();
  if (!progress) return error ? <div className="empty"><p>Progress is unavailable: {error}</p></div> : <p role="status">Loading progress…</p>;
  const lessonsDone = Object.keys(progress.lessons).length;
  const attempts = Object.values(progress.quiz);
  const firstTry = attempts.filter((a) => a.firstCorrect).length;
  return (
    <>
      <Title eyebrow="Progress">Your progress</Title>
      <div className="grid grid-3">
        <div className="card"><p className="eyebrow">Lessons</p><p style={{ fontSize: '1.6rem', margin: 0, fontWeight: 700 }}>{lessonsDone}/{LESSONS.length}</p><Bar value={pct(lessonsDone, LESSONS.length)} label="Lessons" /></div>
        <div className="card"><p className="eyebrow">Labs</p><p style={{ fontSize: '1.6rem', margin: 0, fontWeight: 700 }}>{LABS.filter((l) => progress.labs[l.id]?.completedAt).length}/{LABS.length}</p></div>
        <div className="card"><p className="eyebrow">Quick checks</p><p style={{ fontSize: '1.6rem', margin: 0, fontWeight: 700 }}>{attempts.length}</p><p className="muted" style={{ margin: 0 }}>answered · {firstTry} right first time</p></div>
      </div>

      <section className="section" aria-labelledby="pl-h">
        <h2 id="pl-h">Labs</h2>
        <div className="table-wrap card" style={{ padding: 0 }}>
          <table className="data">
            <thead><tr><th scope="col">Lab</th><th scope="col">Status</th><th scope="col">Steps</th><th scope="col">Starts</th><th scope="col">Resets</th></tr></thead>
            <tbody>
              {LABS.map((l) => {
                const s = progress.labs[l.id];
                return (
                  <tr key={l.id}>
                    <td><a href={`#/lab/${l.id}`}>{l.title}</a></td>
                    <td>{s?.completedAt ? <span className="badge badge-ok">✓ Complete</span> : s?.step != null ? <span className="badge badge-accent">In progress</span> : <span className="badge">Not started</span>}</td>
                    <td>{s?.step ?? 0}/{l.steps.length}</td>
                    <td>{s?.starts ?? 0}</td>
                    <td>{s?.resets ?? 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="pu-h">
        <h2 id="pu-h">Lessons by unit</h2>
        <div className="table-wrap card" style={{ padding: 0 }}>
          <table className="data">
            <thead><tr><th scope="col">Lesson</th><th scope="col">Status</th><th scope="col">Quick check</th></tr></thead>
            <tbody>
              {UNITS.flatMap((u) => [
                <tr key={u.id}><th colSpan={3} scope="colgroup">Unit {u.number}: {u.title}{u.elective ? ' (elective)' : ''}</th></tr>,
                ...lessonsInUnit(u.id).map((l) => {
                  const qa = progress.quiz[l.check.id];
                  return (
                    <tr key={l.id}>
                      <td><a href={`#/lesson/${l.id}`}>{l.title}</a></td>
                      <td>{progress.lessons[l.id] ? <span className="badge badge-ok">✓ Done</span> : <span className="badge">To do</span>}</td>
                      <td>{qa ? (qa.lastCorrect ? <span className="badge badge-ok">✓ Correct</span> : <span className="badge badge-warn">Retry</span>) : <span className="muted">Not tried</span>}{qa && <span className="muted"> · {qa.attempts} {qa.attempts === 1 ? 'try' : 'tries'}</span>}</td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------------- diagnostic ----------------
export function DiagnosticPage() {
  const { progress, setProgress, refresh } = useProgress();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ recommended: string; chosen: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const shown = result ?? progress?.diagnostic ?? null;
  const all = DIAGNOSTIC.every((q) => answers[q.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.diagnostic(answers);
      setResult(r);
      setErr(null);
      void refresh();
    } catch (e) {
      setErr(`Could not save: ${(e as Error).message}`);
    }
  };
  const choose = async (unitId: string) => {
    if (!shown) return;
    try {
      const r = await api.diagnostic(progress?.diagnostic?.answers ?? answers, unitId);
      setResult(r);
      if (progress) setProgress({ ...progress, diagnostic: r });
    } catch (e) {
      setErr(`Could not save: ${(e as Error).message}`);
    }
  };

  return (
    <>
      <Title eyebrow="Placement">Where should you start?</Title>
      <p className="lede">Seven questions. Your first wrong answer points to the unit to start with. You can override the suggestion.</p>
      {err && <div className="banner banner-error" role="alert">{err}</div>}
      {shown && (
        <section className="card" aria-labelledby="rec-h" style={{ marginBottom: '1.5rem' }}>
          <h2 id="rec-h">Suggested start: Unit {unitById.get(shown.recommended)!.number}, {unitById.get(shown.recommended)!.title}</h2>
          <p>Your chosen start is <strong>Unit {unitById.get(shown.chosen)!.number}</strong>. Change it any time:</p>
          <label style={{ display: 'grid', gap: '0.3rem', maxWidth: 420, fontWeight: 600 }}>
            Starting unit
            <select value={shown.chosen} onChange={(e) => choose(e.target.value)} style={{ padding: '0.5rem', borderRadius: 8 }}>
              {UNITS.map((u) => (
                <option key={u.id} value={u.id}>Unit {u.number}: {u.title}{u.id === shown.recommended ? ' (suggested)' : ''}</option>
              ))}
            </select>
          </label>
          <div className="row" style={{ marginTop: '0.8rem' }}>
            <a className="btn btn-primary" href={`#/lesson/${lessonsInUnit(shown.chosen)[0].id}`}>Start Unit {unitById.get(shown.chosen)!.number}</a>
            <a className="btn" href="#/">Back to dashboard</a>
          </div>
        </section>
      )}
      <form onSubmit={submit}>
        {DIAGNOSTIC.map((q, i) => (
          <fieldset key={q.id} className="card diag-q">
            <legend style={{ fontWeight: 650 }}>{i + 1}. <Rich text={q.prompt} /></legend>
            {q.choices.map((c) => (
              <label key={c.id} className="choice">
                <input type="radio" name={q.id} value={c.id} checked={answers[q.id] === c.id} onChange={() => setAnswers({ ...answers, [q.id]: c.id })} />
                <span>
                  <Rich text={c.text} />
                  {result && answers[q.id] && (
                    <span className="why"><span className="verdict">{c.correct ? '✓ Correct answer.' : answers[q.id] === c.id ? '✗ Your answer.' : '✗'}</span> <Rich text={c.why} /></span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        <div className="row">
          <button className="btn btn-primary" type="submit" disabled={!all}>See my starting point</button>
          {!all && <span className="muted">{DIAGNOSTIC.length - Object.keys(answers).length} questions left</span>}
          <a href={`#/lesson/${LESSONS[0].id}`}>Skip and start from lesson 1</a>
        </div>
      </form>
    </>
  );
}

export function NotFound() {
  return (
    <div className="empty">
      <Title>Page not found</Title>
      <p>That address does not match a lesson, lab or page.</p>
      <a className="btn btn-primary" href="#/">Go to the dashboard</a>
    </div>
  );
}

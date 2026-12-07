import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LABS, labById, lessonById } from '../../shared/content/index.ts';
import { advance, startProgress, type LabProgress } from '../../shared/content/runner.ts';
import { currentBranch, fileStates, headId, run, short, writeFile, type RepoState, type RunResult } from '../../shared/sim/engine.ts';
import { api, type TermLine } from '../api.ts';
import { Rich } from '../components.tsx';
import { useProgress } from '../store.tsx';
import { Inspector } from './Inspector.tsx';

type Tab = 'instructions' | 'terminal' | 'repo';
type Feedback = { tone: 'ok' | 'err' | 'info'; text: string } | null;
type Save = 'idle' | 'saving' | 'saved' | 'error';

const intro = (lab: (typeof LABS)[number]): TermLine[] => [
  { text: `Practice sandbox for "${lab.title}". Everything here is simulated in your browser.`, tone: 'info' },
  { text: 'Type a command and press Enter. Type "help" for supported commands, "hint" for a hint.', tone: 'muted' },
];

// Plain-language summary of what a command changed, shown as feedback and used to highlight files.
function describeChange(a: RepoState, b: RepoState): { text: string[]; paths: Set<string> } {
  const text: string[] = [];
  const paths = new Set<string>();
  if (!a.initialized && b.initialized) text.push('Created the repository (.git).');
  const ab = currentBranch(a);
  const bb = currentBranch(b);
  if (ab !== bb || a.detached !== b.detached) text.push(bb ? `HEAD is now on ${bb}.` : `HEAD is detached at ${short(b.head)}.`);
  for (const [n, id] of Object.entries(b.branches)) {
    if (!a.branches[n]) text.push(`Created branch ${n} at ${short(id)}.`);
    else if (a.branches[n] !== id) text.push(`${n} moved from ${short(a.branches[n])} to ${short(id)}.`);
  }
  for (const n of Object.keys(a.branches)) if (!b.branches[n]) text.push(`Deleted branch ${n}.`);
  for (const [n, id] of Object.entries(b.tracking)) if (a.tracking[n] !== id) text.push(`${n} now points at ${short(id)}.`);
  for (const [r, rem] of Object.entries(b.remotes))
    for (const [n, id] of Object.entries(rem.branches)) if (a.remotes[r]?.branches[n] !== id) text.push(`The server’s ${n} now points at ${short(id)}.`);
  if (!a.merge && b.merge) text.push(`A ${b.merge.kind} is paused with conflicts in ${b.merge.conflicts.join(', ')}.`);
  if (a.merge && !b.merge && headId(b) !== headId(a)) text.push(`The ${a.merge.kind} is complete.`);
  if (a.merge && !b.merge && headId(b) === headId(a)) text.push(`The ${a.merge.kind} was cancelled.`);
  const before = new Map(fileStates(a).map((f) => [f.path, f.label]));
  for (const f of fileStates(b)) {
    const was = before.get(f.path);
    if (was !== f.label) {
      paths.add(f.path);
      text.push(was ? `${f.path}: ${was} → ${f.label}.` : `${f.path} created (${f.label}).`);
    }
    before.delete(f.path);
  }
  for (const p of before.keys()) text.push(`${p} removed from the folder.`);
  return { text: text.slice(0, 5), paths };
}

export function LabPage({ id }: { id: string }) {
  const lab = labById.get(id)!;
  const { refresh } = useProgress();
  const [repo, setRepo] = useState<RepoState | null>(null);
  const [prog, setProg] = useState<LabProgress>({ step: 0, mark: 0 });
  const [term, setTerm] = useState<TermLine[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [hints, setHints] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>('instructions');
  const [save, setSave] = useState<Save>('idle');
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histPos, setHistPos] = useState(-1);
  const dirty = useRef(false);
  const stepStart = useRef<{ state: RepoState; terminal: TermLine[]; prog: LabProgress } | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panels = { instructions: useRef<HTMLElement>(null), terminal: useRef<HTMLElement>(null), repo: useRef<HTMLElement>(null) };

  // load saved state or the deterministic fixture
  useEffect(() => {
    let live = true;
    setRepo(null);
    setFeedback(null);
    setHints(0);
    setEditing(null);
    setConfirmReset(false);
    dirty.current = false;
    const fresh = () => {
      const s = lab.fixture();
      return { state: s, step: 0, mark: startProgress(s).mark, terminal: intro(lab) };
    };
    api
      .getLab(id)
      .then((r) => r.saved ?? fresh())
      .catch((e) => {
        setLoadNote(`Saved progress could not be loaded (${(e as Error).message}). You can still practise; changes save when the server is reachable.`);
        return fresh();
      })
      .then((d) => {
        if (!live) return;
        setRepo(d.state);
        setProg({ step: d.step, mark: d.mark });
        setTerm(d.terminal);
        stepStart.current = { state: d.state, terminal: d.terminal, prog: { step: d.step, mark: d.mark } };
      });
    void api.resume('lab', id).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, lab]);

  // debounced save of the sandbox and step together (server writes both in one transaction)
  useEffect(() => {
    if (!repo || !dirty.current) return;
    setSave('saving');
    const t = setTimeout(() => {
      api
        .saveLab(id, { state: repo, step: prog.step, mark: prog.mark, terminal: term.slice(-300) })
        .then((r) => {
          setSave('saved');
          if (r.newlyCompleted) void refresh();
        })
        .catch(() => setSave('error'));
    }, 400);
    return () => clearTimeout(t);
  }, [repo, prog, term, id, refresh]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [term]);

  const step = lab.steps[prog.step];
  const complete = prog.step >= lab.steps.length;
  const prompt = repo
    ? `sam@workshop ~/${repo.folder}${repo.initialized ? ` (${currentBranch(repo) ?? short(repo.head)}${repo.merge ? '|MERGING' : ''})` : ''} $`
    : '$';

  const apply = useCallback(
    (result: RunResult, echo: TermLine[]) => {
      if (!repo) return;
      const change = describeChange(repo, result.state);
      const { progress, passed } = advance(lab, result.state, prog);
      dirty.current = true;
      setRepo(result.state);
      setTerm((t) => (result.clear ? [] : [...t, ...echo, ...result.lines]).slice(-300));
      setChanged(change.paths);
      if (passed.length) {
        const last = lab.steps.find((s) => s.id === passed[passed.length - 1])!;
        const next = lab.steps[progress.step];
        setFeedback({ tone: 'ok', text: `${last.success}${next ? ` Next: ${next.title}.` : ' Lab complete!'}` });
        setHints(0);
        setProg(progress);
        stepStart.current = { state: result.state, terminal: [], prog: progress };
      } else if (!result.ok) {
        setFeedback({ tone: 'err', text: `Nothing changed. ${result.lines[0]?.text ?? ''} ${step ? 'Need help? Show a hint below.' : ''}`.trim() });
      } else if (change.text.length) {
        setFeedback({ tone: 'info', text: `${change.text.join(' ')}${step ? ` Current step: ${step.title}.` : ''}` });
      } else if (step) {
        setFeedback({ tone: 'info', text: `Done. Nothing in the repository changed. Current step: ${step.title}.` });
      }
      if (result.edit) {
        setEditing(result.edit);
        setTab('repo');
      }
    },
    [repo, prog, lab, step],
  );

  const runCommand = (raw: string) => {
    if (!repo) return;
    const cmd = raw.trim();
    const echo: TermLine[] = [{ text: `${prompt} ${raw}`, tone: 'out', cmd: true }];
    if (cmd) {
      setHistory((h) => [...h.filter((x) => x !== cmd), cmd].slice(-50));
      setHistPos(-1);
    }
    if (cmd === 'hint') {
      dirty.current = true;
      if (!step) setTerm((t) => [...t, ...echo, { text: 'The lab is complete. Keep experimenting, or reset the sandbox.', tone: 'info' }]);
      else {
        const n = Math.min(hints + 1, step.hints.length);
        setHints(n);
        setTerm((t) => [...t, ...echo, { text: `Hint ${n}/${step.hints.length}: ${step.hints[n - 1].replace(/`/g, '')}`, tone: 'info' }]);
      }
      return;
    }
    apply(run(repo, raw), echo);
  };

  const saveFile = (path: string, content: string) => {
    if (!repo) return;
    const r = writeFile(repo, path, content);
    apply(r, [{ text: `# edited ${path} in the file editor`, tone: 'muted' }]);
    if (r.ok) setEditing(null);
  };

  const insert = (code: string) => {
    setInput(code.split('\n')[0]);
    setTab('terminal');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const retryStep = () => {
    const snap = stepStart.current;
    if (!snap) return;
    dirty.current = true;
    setRepo(snap.state);
    setProg(snap.prog);
    setTerm((t) => [...t, { text: 'Step restarted: the sandbox is back to how it was when this step began.', tone: 'info' }]);
    setFeedback({ tone: 'info', text: 'The sandbox is back to the start of this step. Try again.' });
    setEditing(null);
  };

  const resetLab = async () => {
    setConfirmReset(false);
    const s = lab.fixture();
    const p = startProgress(s);
    try {
      await api.resetLab(id);
    } catch {
      setFeedback({ tone: 'err', text: 'The server could not reset this lab. The sandbox was reset locally and will save when the server is reachable.' });
    }
    dirty.current = true;
    setRepo(s);
    setProg(p);
    setTerm([...intro(lab), { text: 'Sandbox reset to the starting state.', tone: 'info' }]);
    setHints(0);
    setEditing(null);
    setChanged(new Set());
    stepStart.current = { state: s, terminal: [], prog: p };
    setFeedback({ tone: 'info', text: `Sandbox reset. Start with: ${lab.steps[0].title}.` });
    void refresh();
  };

  // shortcuts: Alt+1/2/3 jump between panels, Alt+H shows a hint. Nothing traps focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const map: Record<string, Tab> = { '1': 'instructions', '2': 'terminal', '3': 'repo' };
      if (map[e.key]) {
        e.preventDefault();
        const target = () => (map[e.key] === 'terminal' ? inputRef.current : panels[map[e.key]].current);
        target()?.focus(); // immediate when the panel is visible (desktop), so the next keystroke lands there
        setTab(map[e.key]);
        setTimeout(() => target()?.focus(), 0); // after a hidden mobile tab becomes visible
      } else if (e.key.toLowerCase() === 'h' && step) {
        e.preventDefault();
        setHints((h) => Math.min(h + 1, step.hints.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const related = useMemo(() => lab.lessonIds.map((l) => lessonById.get(l)!).filter(Boolean), [lab]);
  const nextLab = LABS[LABS.findIndex((l) => l.id === id) + 1];

  if (!repo) return <p role="status">Loading the {lab.title} sandbox…</p>;

  const tabButton = (t: Tab, label: string) => (
    <button role="tab" type="button" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} onClick={() => setTab(t)}>
      {label}
    </button>
  );

  return (
    <>
      <div className="lab-head">
        <div>
          <p className="eyebrow">Lab · {complete ? 'Complete' : `Step ${prog.step + 1} of ${lab.steps.length}`}</p>
          <h1 tabIndex={-1} id="page-title">{lab.title}</h1>
          <p className="muted" style={{ margin: 0 }}>{lab.summary}</p>
        </div>
        <div className="row">
          <span className="muted" role="status" style={{ fontSize: '0.85rem' }}>
            {save === 'saving' ? 'Saving…' : save === 'saved' ? 'Progress saved' : save === 'error' ? 'Not saved: server unreachable. Retrying on your next action.' : ''}
          </span>
          {confirmReset ? (
            <>
              <span style={{ fontSize: '0.9rem' }}>Reset only this lab’s sandbox?</span>
              <button className="btn btn-sm btn-danger" type="button" onClick={resetLab}>Yes, reset</button>
              <button className="btn btn-sm" type="button" onClick={() => setConfirmReset(false)}>Cancel</button>
            </>
          ) : (
            <button className="btn btn-sm btn-danger" type="button" onClick={() => setConfirmReset(true)}>Reset sandbox</button>
          )}
        </div>
      </div>
      {loadNote && <div className="banner banner-warn" role="alert">{loadNote}</div>}

      <div className="lab-tabs" role="tablist" aria-label="Lab panels">
        {tabButton('instructions', 'Instructions')}
        {tabButton('terminal', 'Terminal')}
        {tabButton('repo', 'Repository')}
      </div>

      <div className="lab-grid">
        <section className="panel" id="panel-instructions" data-tab data-active={tab === 'instructions'} ref={panels.instructions} tabIndex={-1} aria-labelledby="instr-h">
          <div className="panel-head">
            <h2 id="instr-h">Instructions</h2>
            <span className="badge">{Math.min(prog.step, lab.steps.length)}/{lab.steps.length} done</span>
          </div>
          <div className="panel-body">
            <ol className="steps" aria-label="Lab steps">
              {lab.steps.map((s, i) => (
                <li key={s.id} className={i < prog.step ? 'done' : i === prog.step ? 'current' : ''} aria-current={i === prog.step ? 'step' : undefined}>
                  {s.title}
                  <span className="visually-hidden">{i < prog.step ? ' (done)' : i === prog.step ? ' (current step)' : ''}</span>
                </li>
              ))}
            </ol>
            {step ? (
              <div className="current-step">
                <h3>Step {prog.step + 1}: {step.title}</h3>
                <p style={{ margin: 0 }}><Rich text={step.instruction} onCode={insert} /></p>
                {step.hints.slice(0, hints).map((h, i) => (
                  <p key={i} className="hint"><strong>Hint {i + 1}:</strong> <Rich text={h} onCode={insert} /></p>
                ))}
                <div className="row" style={{ marginTop: '0.7rem' }}>
                  {hints < step.hints.length && (
                    <button className="btn btn-sm" type="button" onClick={() => setHints(hints + 1)}>
                      {hints ? 'Another hint' : 'Show a hint'}
                    </button>
                  )}
                  <button className="btn btn-sm btn-ghost" type="button" onClick={retryStep} disabled={!stepStart.current}>Retry step</button>
                </div>
                <p className="muted" style={{ fontSize: '0.8rem', margin: '0.6rem 0 0' }}>Click a command to put it in the terminal. Any equivalent command also passes.</p>
              </div>
            ) : (
              <div className="complete-card" role="status">
                <h3>Lab complete</h3>
                <p><Rich text={lab.wrapUp} /></p>
                <div className="row">
                  {nextLab ? <a className="btn btn-primary btn-sm" href={`#/lab/${nextLab.id}`}>Next lab: {nextLab.title}</a> : <a className="btn btn-primary btn-sm" href="#/progress">See your progress</a>}
                  <span className="muted" style={{ fontSize: '0.85rem' }}>The sandbox stays open for free practice.</span>
                </div>
              </div>
            )}
            <div aria-live="polite">
              {feedback && <p className={`feedback feedback-${feedback.tone}`}><Rich text={feedback.text} /></p>}
            </div>
            <h3 style={{ fontSize: '0.85rem', marginTop: '1.2rem' }}>Related lessons</h3>
            <ul style={{ paddingLeft: '1.1rem', margin: 0, fontSize: '0.9rem' }}>
              {related.map((l) => (
                <li key={l.id}><a href={`#/lesson/${l.id}`}>{l.title}</a></li>
              ))}
            </ul>
            <details style={{ marginTop: '1rem', fontSize: '0.85rem' }}>
              <summary>Keyboard shortcuts</summary>
              <p style={{ margin: '0.4rem 0 0' }}>
                <kbd>Alt</kbd>+<kbd>1</kbd> instructions, <kbd>Alt</kbd>+<kbd>2</kbd> terminal, <kbd>Alt</kbd>+<kbd>3</kbd> repository, <kbd>Alt</kbd>+<kbd>H</kbd> hint. In the terminal, <kbd>↑</kbd>/<kbd>↓</kbd> recall commands and <kbd>Tab</kbd> moves on as usual.
              </p>
            </details>
          </div>
        </section>

        <section className="terminal" id="panel-terminal" data-tab data-active={tab === 'terminal'} ref={panels.terminal} tabIndex={-1} aria-labelledby="term-h">
          <div className="terminal-head">
            <h2 id="term-h">Practice terminal</h2>
            <button className="btn btn-sm" type="button" onClick={() => setTerm([])}>Clear</button>
          </div>
          <div className="term-log" ref={logRef} role="log" aria-live="polite" aria-label="Terminal output">
            {term.map((l, i) =>
              l.cmd ? (
                <div key={i} className="term-line tone-cmd">
                  <span className="prompt">{l.text.slice(0, l.text.indexOf('$') + 1)}</span>
                  {l.text.slice(l.text.indexOf('$') + 1)}
                </div>
              ) : (
                <div key={i} className={`term-line tone-${l.tone ?? 'out'}`}>{l.text || ' '}</div>
              ),
            )}
          </div>
          <form
            className="term-input"
            onSubmit={(e) => {
              e.preventDefault();
              runCommand(input);
              setInput('');
            }}
          >
            <label htmlFor="cmd">{prompt}</label>
            <input
              id="cmd"
              ref={inputRef}
              value={input}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby="cmd-help"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp' && history.length) {
                  e.preventDefault();
                  const p = histPos === -1 ? history.length - 1 : Math.max(0, histPos - 1);
                  setHistPos(p);
                  setInput(history[p]);
                } else if (e.key === 'ArrowDown' && histPos !== -1) {
                  e.preventDefault();
                  const p = histPos + 1;
                  setHistPos(p >= history.length ? -1 : p);
                  setInput(p >= history.length ? '' : history[p]);
                }
              }}
            />
            <span id="cmd-help" className="visually-hidden">Type a Git command and press Enter. Type help for the list of supported commands.</span>
          </form>
        </section>

        <section className="panel inspector" id="panel-repo" data-tab data-active={tab === 'repo'} ref={panels.repo} tabIndex={-1} aria-labelledby="repo-h">
          <div className="panel-head">
            <h2 id="repo-h">Repository</h2>
            <span className="muted mono" style={{ fontSize: '0.8rem' }}>~/{repo.folder}</span>
          </div>
          <Inspector repo={repo} changed={changed} editing={editing} onEdit={setEditing} onSave={saveFile} onCancelEdit={() => setEditing(null)} />
        </section>
      </div>
    </>
  );
}

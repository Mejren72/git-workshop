import { Fragment, useState, type ReactNode } from 'react';
import type { Block, Question } from '../shared/content/types.ts';
import { api } from './api.ts';
import { useProgress } from './store.tsx';

// Inline text: `code`, **bold**, [label](#/route). Built as React nodes, so content can never inject HTML.
export function Rich({ text, onCode }: { text: string; onCode?: (code: string) => void }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(#\/[^)\s]*\))/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('`') && p.endsWith('`') && p.length > 1) {
          const code = p.slice(1, -1);
          return onCode ? (
            <button key={i} type="button" className="code-insert" onClick={() => onCode(code)} title="Put this command in the terminal">
              {code}
            </button>
          ) : (
            <code key={i}>{code}</code>
          );
        }
        if (p.startsWith('**') && p.endsWith('**')) return <strong key={i}>{p.slice(2, -2)}</strong>;
        const link = /^\[([^\]]+)\]\((#\/[^)\s]*)\)$/.exec(p);
        if (link) return <a key={i} href={link[2]}>{link[1]}</a>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

export function CopyBlock({ code, label = 'Copy' }: { code: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 1800);
  };
  return (
    <div className="cmd-block">
      <pre>
        <code>{code}</code>
      </pre>
      <button type="button" className="btn btn-sm copy" onClick={copy} aria-label={`${label}: ${code.split('\n')[0]}`}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Select & copy' : label}
      </button>
      <span className="visually-hidden" aria-live="polite">
        {state === 'copied' ? 'Command copied to clipboard' : state === 'failed' ? 'Copy failed. Select the text to copy it.' : ''}
      </span>
    </div>
  );
}

const NOTE_LABEL = { tip: 'Tip.', warn: 'Careful.', sim: 'In the sandbox.' };

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'p':
            return <p key={i}><Rich text={b.text} /></p>;
          case 'cmd':
            return (
              <Fragment key={i}>
                <CopyBlock code={b.code} />
                {b.note && <p className="cmd-note">{b.note}</p>}
              </Fragment>
            );
          case 'pre':
            return <pre key={i} className="pre-block"><code>{b.code}</code></pre>;
          case 'list':
            return <ul key={i}>{b.items.map((it, k) => <li key={k}><Rich text={it} /></li>)}</ul>;
          case 'table':
            return (
              <div key={i} className="table-wrap block-table">
                <table className="data">
                  <thead><tr>{b.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                  <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}><Rich text={c} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
          case 'note':
            return (
              <div key={i} className={`note note-${b.tone}`}>
                <span className="note-label">{NOTE_LABEL[b.tone]}</span>{' '}
                <Rich text={b.text} />
              </div>
            );
        }
      })}
    </>
  );
}

type QuizResult = { choiceId: string; correct: boolean; saved: boolean };

export function Quiz({ question, heading = 'Quick check', onCorrect }: { question: Question; heading?: ReactNode; onCorrect?: () => void }) {
  const [choice, setChoice] = useState<string>('');
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const { refresh } = useProgress();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!choice) return;
    setBusy(true);
    const local = !!question.choices.find((c) => c.id === choice)?.correct;
    try {
      const r = await api.quiz(question.id, choice);
      setResult({ choiceId: choice, correct: r.correct, saved: true });
      void refresh();
    } catch {
      setResult({ choiceId: choice, correct: local, saved: false });
    }
    setBusy(false);
    if (local) onCorrect?.();
  };
  return (
    <form className="quiz" onSubmit={submit} aria-labelledby={`${question.id}-h`}>
      <h2 id={`${question.id}-h`}>{heading}</h2>
      <fieldset disabled={!!result}>
        <legend><Rich text={question.prompt} /></legend>
        {question.choices.map((c) => {
          const cls = result ? (c.correct ? 'is-right' : c.id === result.choiceId ? 'is-wrong' : '') : '';
          return (
            <label key={c.id} className={`choice ${cls}`}>
              <input type="radio" name={question.id} value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} />
              <span>
                <Rich text={c.text} />
                {result && (
                  <span className="why">
                    <span className="verdict">{c.correct ? '✓ Correct answer.' : c.id === result.choiceId ? '✗ Your answer.' : '✗'}</span>{' '}
                    <Rich text={c.why} />
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="row" style={{ marginTop: '0.6rem' }}>
        {!result ? (
          <button className="btn btn-primary" type="submit" disabled={!choice || busy}>
            Check answer
          </button>
        ) : (
          <>
            <p role="status" style={{ margin: 0, fontWeight: 650, color: result.correct ? 'var(--ok)' : 'var(--danger)' }}>
              {result.correct ? 'Correct. Each choice above explains why it works or fails.' : 'Not quite. Read why each choice works or fails, then try again.'}
              {!result.saved && <span className="muted"> (Not saved: the server is unreachable.)</span>}
            </p>
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => {
                setResult(null);
                setChoice('');
              }}
            >
              Try again
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export function StateLabel({ label }: { label: string }) {
  const cls: Record<string, string> = {
    untracked: 'st-untracked',
    modified: 'st-modified',
    deleted: 'st-deleted',
    staged: 'st-staged',
    'new file (staged)': 'st-new',
    'deleted (staged)': 'st-deleted-staged',
    'staged + modified': 'st-both',
    conflicted: 'st-conflicted',
    unmodified: 'st-clean',
  };
  return <span className={`state-label ${cls[label] ?? 'st-clean'}`}>{label}</span>;
}

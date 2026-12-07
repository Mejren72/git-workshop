import { useEffect, useRef, useState } from 'react';
import { aheadBehind, currentBranch, fileStates, headId, short, type RepoState } from '../../shared/sim/engine.ts';
import { hasConflictMarkers } from '../../shared/sim/diff.ts';
import { StateLabel } from '../components.tsx';
import { CommitGraph } from './Graph.tsx';

export function Inspector({
  repo,
  changed,
  editing,
  onEdit,
  onSave,
  onCancelEdit,
}: {
  repo: RepoState;
  changed: Set<string>;
  editing: string | null;
  onEdit: (path: string) => void;
  onSave: (path: string, content: string) => void;
  onCancelEdit: () => void;
}) {
  const files = fileStates(repo);
  const [viewing, setViewing] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const branch = currentBranch(repo);
  const head = headId(repo);
  const marked = Object.keys(repo.index).filter((p) => hasConflictMarkers(repo.index[p]));

  return (
    <>
      {repo.merge && (
        <div className="merge-banner" role="status">
          <strong>{repo.merge.kind === 'merge' ? 'Merge in progress' : `${repo.merge.kind} in progress`}</strong> with {repo.merge.label}.{' '}
          {repo.merge.conflicts.length
            ? `Conflicted: ${repo.merge.conflicts.join(', ')}. Edit, then git add.`
            : marked.length
              ? `Staged, but ${marked.join(', ')} still contains conflict markers. Edit it before you commit.`
              : 'All conflicts are staged. Run git commit to finish.'}
        </div>
      )}
      <section className="inspector-section panel-body" aria-labelledby="graph-h">
        <h3 id="graph-h">Commit graph</h3>
        <CommitGraph repo={repo} />
      </section>

      <section className="inspector-section panel-body" aria-labelledby="files-h">
        <h3 id="files-h">Files</h3>
        {files.length === 0 ? (
          <p className="muted">The folder is empty.</p>
        ) : (
          <table className="files">
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">State</th>
                <th scope="col"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <FileRow
                  key={f.path}
                  f={f}
                  changed={changed.has(f.path)}
                  editing={editing === f.path}
                  viewing={viewing === f.path}
                  onEdit={() => onEdit(f.path)}
                  onView={() => setViewing(viewing === f.path ? null : f.path)}
                  onSave={(c) => onSave(f.path, c)}
                  onCancel={onCancelEdit}
                />
              ))}
            </tbody>
          </table>
        )}
        {editing && !files.some((f) => f.path === editing) && (
          <Editor path={editing} initial="" onSave={(c) => onSave(editing, c)} onCancel={onCancelEdit} />
        )}
        <form
          className="row"
          style={{ marginTop: '0.6rem' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (newName.trim()) onEdit(newName.trim());
            setNewName('');
          }}
        >
          <label className="visually-hidden" htmlFor="new-file">New file name</label>
          <input id="new-file" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="new-file.txt" style={{ flex: 1, minWidth: 0, padding: '0.3rem 0.5rem', border: '1px solid var(--line-strong)', borderRadius: 6 }} />
          <button className="btn btn-sm" type="submit">New file</button>
        </form>
      </section>

      <section className="inspector-section panel-body" aria-labelledby="refs-h">
        <h3 id="refs-h">HEAD, branches and remotes</h3>
        <ul className="refs-list">
          <li>
            <span>HEAD</span>
            <span className="mono">{!repo.initialized ? 'no repository' : branch ? `→ ${branch}${head ? '' : ' (no commits yet)'}` : `detached at ${short(repo.head)}`}</span>
          </li>
          {Object.entries(repo.branches).map(([name, id]) => {
            const up = repo.upstream[name];
            const ab = up && repo.tracking[up] ? aheadBehind(repo, id, repo.tracking[up]) : null;
            return (
              <li key={name}>
                <span>
                  {name === branch ? <strong>{name}</strong> : name}
                  {ab && <span className="muted"> · tracks {up}{ab.ahead || ab.behind ? ` (ahead ${ab.ahead}, behind ${ab.behind})` : ' (in sync)'}</span>}
                </span>
                <span className="mono">{short(id)}</span>
              </li>
            );
          })}
          {Object.entries(repo.tracking).map(([name, id]) => (
            <li key={name}>
              <span>{name} <span className="muted">(remote-tracking ref)</span></span>
              <span className="mono">{short(id)}</span>
            </li>
          ))}
          {Object.entries(repo.remotes).flatMap(([rname, r]) =>
            Object.entries(r.branches).map(([b, id]) => {
              const known = repo.tracking[`${rname}/${b}`] === id;
              return (
                <li key={`${rname}:${b}`}>
                  <span>
                    Server: {b} on {rname}{' '}
                    {known ? <span className="badge badge-ok">matches {rname}/{b}</span> : <span className="badge badge-warn">changed, not fetched yet</span>}
                  </span>
                  <span className="mono">{short(id)}</span>
                </li>
              );
            }),
          )}
        </ul>
        {Object.keys(repo.remotes).length > 0 && (
          <p className="muted" style={{ fontSize: '0.8rem', margin: '0.5rem 0 0' }}>
            The server is fictional and simulated in your browser. {Object.values(repo.remotes)[0].url}
          </p>
        )}
      </section>

      {(repo.reflog.length > 0 || repo.stash.length > 0) && (
        <section className="inspector-section panel-body" aria-labelledby="reflog-h">
          <h3 id="reflog-h">Reflog{repo.stash.length ? ' and stash' : ''}</h3>
          <ol className="refs-list mono" style={{ fontSize: '0.78rem' }}>
            {repo.reflog.slice(0, 6).map((e, i) => (
              <li key={i}>
                <span>HEAD@{`{${i}}`} {e.msg}</span>
                <span>{short(e.id)}</span>
              </li>
            ))}
          </ol>
          {repo.stash.map((s, i) => (
            <p key={i} className="mono" style={{ fontSize: '0.78rem', margin: '0.4rem 0 0' }}>stash@{`{${i}}`}: {s.msg}</p>
          ))}
        </section>
      )}
    </>
  );
}

function FileRow({
  f,
  changed,
  editing,
  viewing,
  onEdit,
  onView,
  onSave,
  onCancel,
}: {
  f: ReturnType<typeof fileStates>[number];
  changed: boolean;
  editing: boolean;
  viewing: boolean;
  onEdit: () => void;
  onView: () => void;
  onSave: (c: string) => void;
  onCancel: () => void;
}) {
  return (
    <>
      <tr className={changed ? 'changed' : ''}>
        <td className="mono" style={{ fontSize: '0.82rem' }}>{f.path}</td>
        <td><StateLabel label={f.label} /></td>
        <td className="file-actions">
          <button className="btn btn-sm btn-ghost" type="button" onClick={onView} aria-expanded={viewing} aria-label={`Compare versions of ${f.path}`}>
            {viewing ? 'Hide' : 'Versions'}
          </button>
          {f.workdir !== undefined && (
            <button className="btn btn-sm" type="button" onClick={onEdit} aria-label={`Edit ${f.path}`}>Edit</button>
          )}
        </td>
      </tr>
      {viewing && (
        <tr>
          <td colSpan={3} className="version-view">
            <Version title="Working tree" text={f.workdir} />
            <Version title="Staging area" text={f.index} />
            <Version title="Last commit (HEAD)" text={f.head} />
          </td>
        </tr>
      )}
      {editing && (
        <tr>
          <td colSpan={3}>
            <Editor path={f.path} initial={f.workdir ?? ''} onSave={onSave} onCancel={onCancel} />
          </td>
        </tr>
      )}
    </>
  );
}

const Version = ({ title, text }: { title: string; text?: string }) => (
  <div>
    <strong style={{ fontSize: '0.78rem' }}>{title}</strong>
    {text === undefined ? <p className="muted" style={{ fontSize: '0.8rem', margin: '0.2rem 0 0.5rem' }}>(not present)</p> : <pre>{text || '(empty file)'}</pre>}
  </div>
);

function Editor({ path, initial, onSave, onCancel }: { path: string; initial: string; onSave: (c: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onSave(text);
        }
      }}
    >
      <label htmlFor="file-editor" style={{ fontSize: '0.82rem', fontWeight: 650 }}>
        Editing <span className="mono">{path}</span> in the working tree
      </label>
      <textarea id="file-editor" ref={ref} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <div className="row" style={{ marginTop: '0.4rem' }}>
        <button className="btn btn-sm btn-primary" type="submit">Save file</button>
        <button className="btn btn-sm" type="button" onClick={onCancel}>Cancel</button>
        <span className="muted" style={{ fontSize: '0.78rem' }}><kbd>Ctrl</kbd>+<kbd>S</kbd> saves, <kbd>Esc</kbd> cancels</span>
      </div>
    </form>
  );
}

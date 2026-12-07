// Deterministic Git simulation for Git Workshop.
// Learner input is parsed here and only here. Nothing is ever passed to a shell, a real Git
// repository, a child process or the network: every command mutates a plain JSON state object.

import { countChanges, hasConflictMarkers, lineDiff, merge3 } from './diff.ts';

export type Files = Record<string, string>;

export interface Commit {
  id: string;
  parents: string[];
  message: string;
  tree: Files;
  seq: number;
  author: string;
}

export interface Remote {
  url: string;
  branches: Record<string, string>;
  commits: Record<string, Commit>;
}

export interface MergeState {
  kind: 'merge' | 'revert' | 'cherry-pick';
  theirs: string;
  label: string;
  message: string;
  conflicts: string[];
}

export interface RepoState {
  v: 1;
  folder: string;
  initialized: boolean;
  user: { name: string; email: string };
  workdir: Files;
  index: Files;
  commits: Record<string, Commit>;
  branches: Record<string, string>;
  head: string; // branch name, or a commit id when detached
  detached: boolean;
  tags: Record<string, string>;
  remotes: Record<string, Remote>;
  tracking: Record<string, string>; // "origin/main" -> commit id
  upstream: Record<string, string>; // "main" -> "origin/main"
  merge: MergeState | null;
  reflog: { id: string; msg: string }[]; // newest first
  stash: { index: Files; workdir: Files; base: string; msg: string; paths: string[] }[];
  seq: number;
  ran: string[]; // recent command kinds, used by "inspect" lab steps
  ranTotal: number;
}

export type Tone = 'out' | 'add' | 'del' | 'err' | 'info' | 'muted' | 'hunk';
export interface Line {
  text: string;
  tone?: Tone;
}
export interface RunResult {
  state: RepoState;
  lines: Line[];
  ok: boolean;
  clear?: boolean;
  edit?: string;
}

export const LIMITS = { files: 40, fileBytes: 8000, input: 500, ran: 120 };
export const GIT_VERSION = 'git version 2.56.0 (Git Workshop simulator)';

class GitError extends Error {
  lines: Line[];
  constructor(text: string, tone: Tone = 'err') {
    super(text);
    this.lines = text.split('\n').map((t) => ({ text: t, tone }));
  }
}

const fail = (text: string): never => {
  throw new GitError(text);
};

// ---------- state helpers ----------

export function createRepo(opts: { folder: string; files?: Files; user?: { name: string; email: string } }): RepoState {
  return {
    v: 1,
    folder: opts.folder,
    initialized: false,
    user: opts.user ?? { name: 'Sam Rivera', email: 'sam@example.test' },
    workdir: { ...(opts.files ?? {}) },
    index: {},
    commits: {},
    branches: {},
    head: 'main',
    detached: false,
    tags: {},
    remotes: {},
    tracking: {},
    upstream: {},
    merge: null,
    reflog: [],
    stash: [],
    seq: 0,
    ran: [],
    ranTotal: 0,
  };
}

export const short = (id: string) => id.slice(0, 7);

function hashId(value: unknown): string {
  const str = JSON.stringify(value);
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822519);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export const commitDate = (seq: number) =>
  new Date(Date.UTC(2026, 11, 7, 9, 0) + seq * 60_000).toISOString().slice(0, 16).replace('T', ' ');

const union = (...trees: Files[]) => [...new Set(trees.flatMap((t) => Object.keys(t)))].sort();

function setFile(files: Files, path: string, value: string | undefined) {
  if (value === undefined) delete files[path];
  else files[path] = value;
}

const sameTree = (a: Files, b: Files) => union(a, b).every((p) => a[p] === b[p]);

export const currentBranch = (s: RepoState): string | null => (s.detached ? null : s.head);
export const headId = (s: RepoState): string | undefined => (s.detached ? s.head : s.branches[s.head]);
export const headTree = (s: RepoState): Files => {
  const id = headId(s);
  return id ? s.commits[id].tree : {};
};

export function ancestors(s: RepoState, id: string | undefined, pool: Record<string, Commit> = s.commits): Set<string> {
  const seen = new Set<string>();
  const stack = id ? [id] : [];
  while (stack.length) {
    const c = stack.pop()!;
    if (seen.has(c) || !pool[c]) continue;
    seen.add(c);
    stack.push(...pool[c].parents);
  }
  return seen;
}

export const isAncestor = (s: RepoState, a: string, b: string) => ancestors(s, b).has(a);

function mergeBase(s: RepoState, a: string, b: string): string | undefined {
  const left = ancestors(s, a);
  let best: Commit | undefined;
  for (const id of ancestors(s, b)) if (left.has(id) && (!best || s.commits[id].seq > best.seq)) best = s.commits[id];
  return best?.id;
}

export function aheadBehind(s: RepoState, local: string, remote: string) {
  const l = ancestors(s, local);
  const r = ancestors(s, remote);
  return { ahead: [...l].filter((x) => !r.has(x)).length, behind: [...r].filter((x) => !l.has(x)).length };
}

export function tryResolve(s: RepoState, ref: string): string | undefined {
  try {
    return resolve(s, ref);
  } catch {
    return undefined;
  }
}

export function resolve(s: RepoState, ref: string): string {
  const unknown = () =>
    fail(`fatal: ambiguous argument '${ref}': unknown revision or path not in the working tree.`);
  const reflogMatch = /^(?:HEAD)?@\{(\d+)\}$/.exec(ref);
  if (reflogMatch) {
    const entry = s.reflog[Number(reflogMatch[1])];
    return entry ? entry.id : fail(`fatal: log for 'HEAD' only has ${s.reflog.length} entries`);
  }
  const m = /^(.*?)((?:[~^]\d*)*)$/.exec(ref)!;
  const base = m[1];
  let id: string | undefined;
  if (base === 'HEAD' || base === '@') id = headId(s) ?? fail(`fatal: ambiguous argument 'HEAD': unknown revision`);
  else if (s.branches[base]) id = s.branches[base];
  else if (s.tags[base]) id = s.tags[base];
  else if (s.tracking[base.replace(/^remotes\//, '')]) id = s.tracking[base.replace(/^remotes\//, '')];
  else if (/^[0-9a-f]{4,}$/.test(base)) {
    const hits = Object.keys(s.commits).filter((c) => c.startsWith(base));
    if (hits.length > 1) fail(`error: short object ID ${base} is ambiguous`);
    id = hits[0];
  }
  if (!id) return unknown();
  for (const op of m[2].match(/[~^]\d*/g) ?? []) {
    const n = op.length > 1 ? Number(op.slice(1)) : 1;
    if (op[0] === '~') {
      for (let i = 0; i < n; i++) id = s.commits[id!].parents[0] ?? unknown();
    } else if (n > 0) id = s.commits[id!].parents[n - 1] ?? unknown();
  }
  return id!;
}

export function decorations(s: RepoState, id: string): string[] {
  const out: string[] = [];
  if (s.detached && s.head === id) out.push('HEAD');
  for (const [name, target] of Object.entries(s.branches)) {
    if (target !== id) continue;
    if (!s.detached && s.head === name) out.unshift(`HEAD -> ${name}`);
    else out.push(name);
  }
  for (const [name, target] of Object.entries(s.tracking)) if (target === id) out.push(name);
  for (const [name, target] of Object.entries(s.tags)) if (target === id) out.push(`tag: ${name}`);
  return out;
}

export type FileLabel =
  | 'untracked'
  | 'unmodified'
  | 'modified'
  | 'staged'
  | 'staged + modified'
  | 'new file (staged)'
  | 'deleted'
  | 'deleted (staged)'
  | 'conflicted';

export interface FileState {
  path: string;
  head?: string;
  index?: string;
  workdir?: string;
  label: FileLabel;
  staged: boolean;
  unstaged: boolean;
}

export function fileStates(s: RepoState): FileState[] {
  const head = headTree(s);
  return union(head, s.index, s.workdir).map((path) => {
    const h = head[path];
    const i = s.index[path];
    const w = s.workdir[path];
    const staged = i !== h;
    const tracked = i !== undefined || h !== undefined;
    const unstaged = tracked && w !== i;
    let label: FileLabel;
    if (s.merge?.conflicts.includes(path)) label = 'conflicted';
    else if (!tracked) label = 'untracked';
    else if (staged && i === undefined) label = 'deleted (staged)';
    else if (unstaged && w === undefined) label = 'deleted';
    else if (staged && unstaged) label = 'staged + modified';
    else if (staged) label = h === undefined ? 'new file (staged)' : 'staged';
    else if (unstaged) label = 'modified';
    else label = 'unmodified';
    return { path, head: h, index: i, workdir: w, label, staged, unstaged };
  });
}

// ---------- tokenizer and argument parsing ----------

type Token = { v: string; op?: '>' | '>>' };

function tokenize(input: string): Token[] {
  const out: Token[] = [];
  let cur = '';
  let has = false;
  let quote: '"' | "'" | null = null;
  const push = () => {
    if (has) out.push({ v: cur });
    cur = '';
    has = false;
  };
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && input[i + 1] === '"') cur += input[++i];
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      has = true;
    } else if (/\s/.test(c)) push();
    else if (c === '>') {
      push();
      if (input[i + 1] === '>') {
        out.push({ v: '>>', op: '>>' });
        i++;
      } else out.push({ v: '>', op: '>' });
    } else if ('|;&`'.includes(c) || (c === '$' && input[i + 1] === '(')) {
      fail(
        'This practice terminal runs one command at a time and does not support pipes, ";", "&&" or substitutions.\nType each command on its own line.',
      );
    } else {
      cur += c;
      has = true;
    }
  }
  if (quote) fail('Unclosed quote. Close the message with a matching quote mark, for example: git commit -m "Add README"');
  push();
  return out;
}

type Parsed = { flags: Record<string, string | true>; pos: string[] };

// spec: "a" boolean flag, "m:" flag taking a value. Long names start with "--".
function parseArgs(cmd: string, args: string[], spec: string[]): Parsed {
  const bools = new Set(spec.filter((x) => !x.endsWith(':')));
  const values = new Set(spec.filter((x) => x.endsWith(':')).map((x) => x.slice(0, -1)));
  const flags: Parsed['flags'] = {};
  const pos: string[] = [];
  let onlyPaths = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (onlyPaths || a === '-' || !a.startsWith('-')) {
      pos.push(a);
      continue;
    }
    if (a === '--') {
      onlyPaths = true;
      flags['--'] = true;
      continue;
    }
    if (/^-\d+$/.test(a) && bools.has('-N')) {
      flags['-n'] = a.slice(1);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (values.has(name)) {
      const v = eq > 0 ? a.slice(eq + 1) : args[++i];
      if (v === undefined) fail(`error: switch '${name}' requires a value`);
      flags[name] = v;
    } else if (bools.has(name)) flags[name] = true;
    else if (!a.startsWith('--') && a.length > 2 && [...a.slice(1)].every((ch, k, arr) => bools.has('-' + ch) || (k === arr.length - 1 && values.has('-' + ch)))) {
      // combined short flags such as -am "message"
      for (const ch of a.slice(1)) {
        if (values.has('-' + ch)) {
          const v = args[++i];
          if (v === undefined) fail(`error: switch '${ch}' requires a value`);
          flags['-' + ch] = v;
        } else flags['-' + ch] = true;
      }
    } else {
      fail(
        `The practice sandbox does not simulate "${cmd} ${a}".\nType "help" to see the commands and options this terminal supports.`,
      );
    }
  }
  return { flags, pos };
}

// ---------- output helpers ----------

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function changeSummary(from: Files, to: Files): Line[] {
  const paths = union(from, to).filter((p) => from[p] !== to[p]);
  let ins = 0;
  let del = 0;
  const modes: Line[] = [];
  for (const p of paths) {
    const c = countChanges(from[p], to[p]);
    ins += c.ins;
    del += c.del;
    if (from[p] === undefined) modes.push({ text: ` create mode 100644 ${p}` });
    if (to[p] === undefined) modes.push({ text: ` delete mode 100644 ${p}` });
  }
  const parts = [`${plural(paths.length, 'file')} changed`];
  if (ins || !del) parts.push(`${ins} insertion${ins === 1 ? '' : 's'}(+)`);
  if (del) parts.push(`${del} deletion${del === 1 ? '' : 's'}(-)`);
  return [{ text: ' ' + parts.join(', ') }, ...modes];
}

function diffLines(from: Files, to: Files, paths?: string[]): Line[] {
  const out: Line[] = [];
  for (const p of union(from, to)) {
    if (from[p] === to[p] || (paths && !paths.some((x) => p === x || p.startsWith(x.replace(/\/?$/, '/'))))) continue;
    out.push({ text: `diff --git a/${p} b/${p}`, tone: 'muted' });
    if (from[p] === undefined) out.push({ text: 'new file mode 100644', tone: 'muted' });
    if (to[p] === undefined) out.push({ text: 'deleted file mode 100644', tone: 'muted' });
    out.push({ text: `--- ${from[p] === undefined ? '/dev/null' : 'a/' + p}`, tone: 'muted' });
    out.push({ text: `+++ ${to[p] === undefined ? '/dev/null' : 'b/' + p}`, tone: 'muted' });
    const ops = lineDiff(from[p], to[p]);
    const a = ops.filter((o) => o.op !== '+').length;
    const b = ops.filter((o) => o.op !== '-').length;
    out.push({ text: `@@ -1,${a} +1,${b} @@`, tone: 'hunk' });
    for (const o of ops) out.push({ text: o.op + o.line, tone: o.op === '+' ? 'add' : o.op === '-' ? 'del' : 'out' });
  }
  return out;
}

// ---------- core mutations ----------

function record(s: RepoState, kind: string) {
  s.ran.push(kind);
  s.ranTotal++;
  if (s.ran.length > LIMITS.ran) s.ran.splice(0, s.ran.length - LIMITS.ran);
}

function logRef(s: RepoState, id: string, msg: string) {
  s.reflog.unshift({ id, msg });
  if (s.reflog.length > 60) s.reflog.length = 60;
}

function makeCommit(s: RepoState, parents: string[], message: string, tree: Files, author?: string): Commit {
  const seq = ++s.seq;
  const commit: Commit = {
    id: hashId({ parents, message, tree, seq }),
    parents,
    message,
    tree: { ...tree },
    seq,
    author: author ?? `${s.user.name} <${s.user.email}>`,
  };
  s.commits[commit.id] = commit;
  return commit;
}

function moveHead(s: RepoState, id: string) {
  if (s.detached) s.head = id;
  else s.branches[s.head] = id;
}

function localChanges(s: RepoState, head: Files) {
  return union(head, s.index, s.workdir).filter((p) => s.index[p] !== head[p] || s.workdir[p] !== s.index[p]);
}

// Move index and working tree from HEAD's tree to `target`, carrying local edits that do not collide.
function carryTo(s: RepoState, target: Files, verb: string) {
  const head = headTree(s);
  const local = localChanges(s, head);
  const clash = local.filter((p) => target[p] !== head[p]);
  if (clash.length) {
    const untracked = clash.filter((p) => s.index[p] === undefined && head[p] === undefined);
    const tracked = clash.filter((p) => !untracked.includes(p));
    if (tracked.length)
      fail(
        `error: Your local changes to the following files would be overwritten by ${verb}:\n${tracked
          .map((p) => '\t' + p)
          .join('\n')}\nPlease commit your changes or stash them before you ${verb === 'checkout' ? 'switch branches' : verb}.\nAborting`,
      );
    fail(
      `error: The following untracked working tree files would be overwritten by ${verb}:\n${untracked
        .map((p) => '\t' + p)
        .join('\n')}\nPlease move or remove them before you ${verb === 'checkout' ? 'switch branches' : verb}.\nAborting`,
    );
  }
  const index: Files = {};
  const workdir: Files = {};
  for (const p of union(head, s.index, s.workdir, target)) {
    setFile(index, p, s.index[p] !== head[p] ? s.index[p] : target[p]);
    setFile(workdir, p, local.includes(p) ? s.workdir[p] : target[p]);
  }
  s.index = index;
  s.workdir = workdir;
}

// Three-way combine used by merge, revert and cherry-pick. Leaves conflict markers in the working tree.
function combine(
  s: RepoState,
  base: Files,
  theirs: Files,
  label: string,
  verb: string,
): { tree: Files; conflicts: string[]; lines: Line[] } {
  const ours = headTree(s);
  const tree: Files = {};
  const conflicts: string[] = [];
  const lines: Line[] = [];
  for (const p of union(base, ours, theirs)) {
    const r = merge3(base[p], ours[p], theirs[p], label);
    setFile(tree, p, r.text);
    if (ours[p] !== theirs[p] && base[p] !== undefined && ours[p] !== base[p] && theirs[p] !== base[p])
      lines.push({ text: `Auto-merging ${p}` });
    if (r.conflict) {
      conflicts.push(p);
      lines.push({
        text:
          ours[p] === undefined || theirs[p] === undefined
            ? `CONFLICT (modify/delete): ${p} deleted in one side and modified in the other.`
            : `CONFLICT (content): Merge conflict in ${p}`,
        tone: 'err',
      });
    }
  }
  const local = localChanges(s, ours);
  const touched = union(ours, tree).filter((p) => ours[p] !== tree[p] || conflicts.includes(p));
  const clash = local.filter((p) => touched.includes(p));
  if (clash.length)
    fail(
      `error: Your local changes to the following files would be overwritten by ${verb}:\n${clash
        .map((p) => '\t' + p)
        .join('\n')}\nPlease commit your changes or stash them before you ${verb}.\nAborting`,
    );
  for (const p of touched) {
    setFile(s.workdir, p, tree[p]);
    setFile(s.index, p, conflicts.includes(p) ? ours[p] : tree[p]);
  }
  return { tree, conflicts, lines };
}

// ---------- git subcommands ----------

type Out = Line[];

function requireRepo(s: RepoState) {
  if (!s.initialized) fail('fatal: not a git repository (or any of the parent directories): .git\nRun "git init" first.');
}

function requireCommit(s: RepoState): string {
  return headId(s) ?? fail(`fatal: your current branch '${s.head}' does not have any commits yet`);
}

function noMergeInProgress(s: RepoState) {
  if (s.merge)
    fail(
      s.merge.kind === 'merge'
        ? 'fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you continue, or run "git merge --abort".'
        : `error: a ${s.merge.kind} is in progress. Resolve the conflicts and run "git commit", or reset with "git reset --hard".`,
    );
}

function validatePath(p: string) {
  if (!/^[A-Za-z0-9_.\-/]{1,80}$/.test(p) || p.includes('..') || p.startsWith('/') || p.endsWith('/') || p === '.git' || p.startsWith('.git/'))
    fail(`"${p}" is not a file name this sandbox accepts. Use letters, numbers, dots, dashes and slashes.`);
}

export function writeFile(state: RepoState, path: string, content: string): RunResult {
  const s = structuredClone(state);
  try {
    validatePath(path);
    if (content.length > LIMITS.fileBytes) fail(`File is too large for the sandbox (max ${LIMITS.fileBytes} characters).`);
    if (s.workdir[path] === undefined && Object.keys(s.workdir).length >= LIMITS.files)
      fail(`The sandbox holds at most ${LIMITS.files} files.`);
    s.workdir[path] = content === '' || content.endsWith('\n') ? content : content + '\n';
    record(s, 'edit');
    return { state: s, ok: true, lines: [{ text: `Saved ${path} in the working tree.`, tone: 'info' }] };
  } catch (e) {
    return failure(state, e);
  }
}

function matchPaths(s: RepoState, specs: string[], pool: string[], cmd: string): string[] {
  const out = new Set<string>();
  for (const spec of specs) {
    if (spec === '.' || spec === '*') {
      pool.forEach((p) => out.add(p));
      continue;
    }
    const hits = pool.filter((p) => p === spec || p.startsWith(spec.replace(/\/?$/, '/')));
    if (!hits.length)
      fail(
        cmd === 'add'
          ? `fatal: pathspec '${spec}' did not match any files`
          : `error: pathspec '${spec}' did not match any file(s) known to git`,
      );
    hits.forEach((p) => out.add(p));
  }
  return [...out];
}

function gitAdd(s: RepoState, args: string[], out: Out) {
  if (args.includes('-p') || args.includes('--patch'))
    fail('git add -p is interactive and is not simulated here. Stage whole files with git add <file>.');
  const { flags, pos } = parseArgs('git add', args, ['-A', '--all', '-u', '--update', '-v']);
  const all = flags['-A'] || flags['--all'];
  const update = flags['-u'] || flags['--update'];
  if (!pos.length && !all && !update) fail('Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?');
  const pool = union(s.index, s.workdir).filter((p) => !update || s.index[p] !== undefined);
  const paths = all || update ? pool : matchPaths(s, pos, pool, 'add');
  for (const p of paths) {
    setFile(s.index, p, s.workdir[p]);
    if (s.merge) s.merge.conflicts = s.merge.conflicts.filter((c) => c !== p);
    if (flags['-v']) out.push({ text: `add '${p}'` });
  }
  if (s.merge && paths.some((p) => hasConflictMarkers(s.workdir[p])))
    out.push({ text: 'Note: a staged file still contains conflict markers. Git allows this, but the result is broken.', tone: 'info' });
}

function gitCommit(s: RepoState, args: string[], out: Out) {
  const { flags } = parseArgs('git commit', args, ['-m:', '--message:', '-a', '--all', '--amend', '--no-edit', '--allow-empty']);
  let message = (flags['-m'] ?? flags['--message']) as string | undefined;
  if (s.merge?.conflicts.length)
    fail(
      'error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use \'git add <file>\'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.',
    );
  if (!s.user.name || !s.user.email)
    fail('Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"');
  if (flags['-a'] || flags['--all']) for (const p of Object.keys(s.index)) setFile(s.index, p, s.workdir[p]);
  const head = headId(s);
  const amend = flags['--amend'];
  if (amend && !head) fail('fatal: You have nothing to amend.');
  if (amend && s.merge) fail('fatal: You are in the middle of a merge -- cannot amend.');
  if (message === undefined) {
    if (s.merge) {
      message = s.merge.message;
      out.push({ text: 'Using the prepared merge message (this sandbox skips the text editor).', tone: 'info' });
    } else if (amend && flags['--no-edit']) message = s.commits[head!].message;
    else fail('This sandbox has no text editor. Add a message with -m, for example: git commit -m "Describe the change"');
  }
  if (!message!.trim()) fail('Aborting commit due to empty commit message.');
  const parentTree = amend ? (s.commits[head!].parents[0] ? s.commits[s.commits[head!].parents[0]].tree : {}) : headTree(s);
  if (!s.merge && !amend && !flags['--allow-empty'] && sameTree(parentTree, s.index)) {
    const st = fileStates(s);
    if (st.some((f) => f.unstaged || f.label === 'untracked'))
      fail(
        `On branch ${s.head}\n${st.some((f) => f.unstaged) ? 'Changes not staged for commit.\n' : ''}no changes added to commit (use "git add" and/or "git commit -a")`,
      );
    fail(`On branch ${s.head}\nnothing to commit, working tree clean`);
  }
  const parents = amend ? s.commits[head!].parents : head ? [head] : [];
  if (s.merge?.kind === 'merge') parents.push(s.merge.theirs);
  const c = makeCommit(s, parents, message!, s.index);
  moveHead(s, c.id);
  const kind = amend ? ' (amend)' : !head ? ' (initial)' : s.merge?.kind === 'merge' ? ' (merge)' : '';
  logRef(s, c.id, `commit${kind}: ${message!.split('\n')[0]}`);
  s.merge = null;
  out.push({ text: `[${currentBranch(s) ?? 'detached HEAD'}${head ? '' : ' (root-commit)'} ${short(c.id)}] ${message!.split('\n')[0]}` });
  out.push(...changeSummary(parentTree, c.tree));
}

function statusLines(s: RepoState, shortFormat: boolean): Line[] {
  const st = fileStates(s);
  if (shortFormat) {
    if (!st.some((f) => f.label !== 'unmodified')) return [];
    return st
      .filter((f) => f.label !== 'unmodified')
      .map((f) => {
        if (f.label === 'conflicted') return { text: `UU ${f.path}`, tone: 'del' as Tone };
        if (f.label === 'untracked') return { text: `?? ${f.path}`, tone: 'del' as Tone };
        const x = !f.staged ? ' ' : f.head === undefined ? 'A' : f.index === undefined ? 'D' : 'M';
        const y = !f.unstaged ? ' ' : f.workdir === undefined ? 'D' : 'M';
        return { text: `${x}${y} ${f.path}`, tone: (f.unstaged ? 'del' : 'add') as Tone };
      });
  }
  const out: Line[] = [];
  const branch = currentBranch(s);
  out.push({ text: branch ? `On branch ${branch}` : `HEAD detached at ${short(s.head)}` });
  const up = branch && s.upstream[branch];
  const local = headId(s);
  if (up && local && s.tracking[up]) {
    const { ahead, behind } = aheadBehind(s, local, s.tracking[up]);
    if (!ahead && !behind) out.push({ text: `Your branch is up to date with '${up}'.` });
    else if (ahead && !behind)
      out.push({ text: `Your branch is ahead of '${up}' by ${plural(ahead, 'commit')}.` }, { text: '  (use "git push" to publish your local commits)' });
    else if (behind && !ahead)
      out.push(
        { text: `Your branch is behind '${up}' by ${plural(behind, 'commit')}, and can be fast-forwarded.` },
        { text: '  (use "git pull" to update your local branch)' },
      );
    else
      out.push(
        { text: `Your branch and '${up}' have diverged,` },
        { text: `and have ${ahead} and ${behind} different commits each, respectively.` },
        { text: '  (use "git pull" if you want to integrate the remote branch with yours)' },
      );
  }
  if (!local) out.push({ text: '' }, { text: 'No commits yet' });
  if (s.merge?.conflicts.length)
    out.push(
      { text: '' },
      { text: 'You have unmerged paths.' },
      { text: '  (fix conflicts and run "git commit")' },
      { text: s.merge.kind === 'merge' ? '  (use "git merge --abort" to abort the merge)' : '  (use "git reset --hard" to cancel)' },
    );
  else if (s.merge) out.push({ text: '' }, { text: 'All conflicts fixed but you are still merging.' }, { text: '  (use "git commit" to conclude merge)' });
  const section = (title: string, hint: string[], rows: Line[]) => {
    if (!rows.length) return;
    out.push({ text: '' }, { text: title }, ...hint.map((h) => ({ text: h })), ...rows);
  };
  section(
    'Unmerged paths:',
    ['  (use "git add <file>..." to mark resolution)'],
    st.filter((f) => f.label === 'conflicted').map((f) => ({ text: `\tboth modified:   ${f.path}`, tone: 'del' })),
  );
  section(
    'Changes to be committed:',
    ['  (use "git restore --staged <file>..." to unstage)'],
    st
      .filter((f) => f.staged && f.label !== 'conflicted')
      .map((f) => ({
        text: `\t${f.head === undefined ? 'new file:   ' : f.index === undefined ? 'deleted:    ' : 'modified:   '}${f.path}`,
        tone: 'add',
      })),
  );
  section(
    'Changes not staged for commit:',
    ['  (use "git add <file>..." to update what will be committed)', '  (use "git restore <file>..." to discard changes in working directory)'],
    st
      .filter((f) => f.unstaged && f.label !== 'conflicted')
      .map((f) => ({ text: `\t${f.workdir === undefined ? 'deleted:    ' : 'modified:   '}${f.path}`, tone: 'del' })),
  );
  section(
    'Untracked files:',
    ['  (use "git add <file>..." to include in what will be committed)'],
    st.filter((f) => f.label === 'untracked').map((f) => ({ text: `\t${f.path}`, tone: 'del' })),
  );
  if (!st.some((f) => f.label !== 'unmodified') && !s.merge)
    out.push({ text: '' }, { text: local ? 'nothing to commit, working tree clean' : 'nothing to commit (create/copy files and use "git add" to track)' });
  else if (!st.some((f) => f.staged) && !s.merge)
    out.push({ text: '' }, { text: st.some((f) => f.unstaged) ? 'no changes added to commit (use "git add" and/or "git commit -a")' : 'nothing added to commit but untracked files present (use "git add" to track)' });
  return out;
}

function walk(s: RepoState, include: string[], exclude: string[]): Commit[] {
  const skip = new Set(exclude.flatMap((id) => [...ancestors(s, id)]));
  const ids = new Set(include.flatMap((id) => [...ancestors(s, id)]));
  return [...ids].filter((id) => !skip.has(id)).map((id) => s.commits[id]).sort((a, b) => b.seq - a.seq);
}

function allRefTips(s: RepoState): string[] {
  return [
    ...Object.values(s.branches),
    ...Object.values(s.tracking),
    ...Object.values(s.tags),
    ...(headId(s) ? [headId(s)!] : []),
  ];
}

function gitLog(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git log', args, ['--oneline', '--graph', '--all', '--decorate', '-n:', '-N', '-p', '--author:', '--grep:']);
  if (!headId(s) && !flags['--all']) fail(`fatal: your current branch '${s.head}' does not have any commits yet`);
  let include: string[] = [];
  let exclude: string[] = [];
  const paths: string[] = [];
  for (const p of pos) {
    if (p.includes('..')) {
      const [a, b] = p.split('..');
      exclude.push(resolve(s, a || 'HEAD'));
      include.push(resolve(s, b || 'HEAD'));
    } else if (flags['--'] || (tryResolve(s, p) === undefined && union(headTree(s), s.workdir).includes(p))) paths.push(p);
    else include.push(resolve(s, p));
  }
  if (flags['--all']) include.push(...allRefTips(s));
  if (!include.length) include = [headId(s)!];
  let commits = walk(s, include, exclude);
  if (paths.length)
    commits = commits.filter((c) => {
      const parent = c.parents[0] ? s.commits[c.parents[0]].tree : {};
      return paths.some((p) => parent[p] !== c.tree[p]);
    });
  if (flags['--author']) commits = commits.filter((c) => c.author.toLowerCase().includes(String(flags['--author']).toLowerCase()));
  if (flags['--grep']) commits = commits.filter((c) => c.message.toLowerCase().includes(String(flags['--grep']).toLowerCase()));
  if (flags['-n']) commits = commits.slice(0, Number(flags['-n']) || 0);
  if (!commits.length && (exclude.length || paths.length)) {
    out.push({ text: '(no commits in that range)', tone: 'muted' });
    return;
  }
  const graph = flags['--graph'];
  for (const c of commits) {
    const deco = decorations(s, c.id);
    const decoText = deco.length ? ` (${deco.join(', ')})` : '';
    const mark = graph ? (c.parents.length > 1 ? '*   ' : '* ') : '';
    if (flags['--oneline']) {
      out.push({ text: `${mark}${short(c.id)}${decoText} ${c.message.split('\n')[0]}`, tone: 'out' });
      continue;
    }
    out.push({ text: `${mark}commit ${c.id}${decoText}`, tone: 'hunk' });
    if (c.parents.length > 1) out.push({ text: `Merge: ${c.parents.map(short).join(' ')}` });
    out.push({ text: `Author: ${c.author}` }, { text: `Date:   ${commitDate(c.seq)}` }, { text: '' });
    for (const l of c.message.split('\n')) out.push({ text: '    ' + l });
    out.push({ text: '' });
    if (flags['-p']) out.push(...diffLines(c.parents[0] ? s.commits[c.parents[0]].tree : {}, c.tree));
  }
  if (graph) out.push({ text: 'Tip: the Repository panel draws the full commit graph.', tone: 'muted' });
}

function gitDiff(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git diff', args, ['--staged', '--cached', '--stat', '--name-only']);
  const refs: string[] = [];
  const paths: string[] = [];
  for (const p of pos) {
    if (p.includes('..')) refs.push(...p.split('..').map((x) => x || 'HEAD'));
    else if (!flags['--'] && tryResolve(s, p) !== undefined) refs.push(p);
    else paths.push(p);
  }
  let from: Files;
  let to: Files;
  const staged = flags['--staged'] || flags['--cached'];
  if (refs.length >= 2) {
    from = s.commits[resolve(s, refs[0])].tree;
    to = s.commits[resolve(s, refs[1])].tree;
  } else if (refs.length === 1) {
    from = s.commits[resolve(s, refs[0])].tree;
    to = staged ? s.index : workTracked(s);
  } else if (staged) {
    from = headTree(s);
    to = s.index;
  } else {
    from = s.index;
    to = workTracked(s);
  }
  const lines = diffLines(from, to, paths.length ? paths : undefined);
  if (flags['--stat'] || flags['--name-only']) {
    const changed = union(from, to).filter((p) => from[p] !== to[p] && (!paths.length || paths.includes(p)));
    out.push(...changed.map((p) => ({ text: flags['--name-only'] ? p : ` ${p} | ${countChanges(from[p], to[p]).ins + countChanges(from[p], to[p]).del}` })));
    return;
  }
  if (!lines.length)
    out.push({
      text: staged ? '(no staged changes: nothing differs between HEAD and the staging area)' : refs.length ? '(no differences)' : '(no unstaged changes: the working tree matches the staging area)',
      tone: 'muted',
    });
  out.push(...lines);
}

// Working tree restricted to tracked paths (untracked files never appear in git diff).
function workTracked(s: RepoState): Files {
  const out: Files = {};
  for (const p of union(s.index, headTree(s))) setFile(out, p, s.workdir[p]);
  return out;
}

function gitShow(s: RepoState, args: string[], out: Out) {
  const { pos } = parseArgs('git show', args, ['--stat', '--oneline']);
  const ref = pos[0] ?? 'HEAD';
  if (ref.includes(':')) {
    const [r, path] = ref.split(':');
    const tree = s.commits[resolve(s, r || 'HEAD')].tree;
    if (tree[path] === undefined) fail(`fatal: path '${path}' does not exist in '${r || 'HEAD'}'`);
    out.push(...tree[path].replace(/\n$/, '').split('\n').map((t) => ({ text: t })));
    return;
  }
  const c = s.commits[resolve(s, ref)];
  const deco = decorations(s, c.id);
  out.push({ text: `commit ${c.id}${deco.length ? ` (${deco.join(', ')})` : ''}`, tone: 'hunk' });
  if (c.parents.length > 1) out.push({ text: `Merge: ${c.parents.map(short).join(' ')}` });
  out.push({ text: `Author: ${c.author}` }, { text: `Date:   ${commitDate(c.seq)}` }, { text: '' });
  for (const l of c.message.split('\n')) out.push({ text: '    ' + l });
  out.push({ text: '' });
  if (c.parents.length <= 1) out.push(...diffLines(c.parents[0] ? s.commits[c.parents[0]].tree : {}, c.tree));
}

function gitBranch(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git branch', args, ['-a', '--all', '-r', '-v', '-d', '-D', '--delete', '-m', '-M', '--list']);
  if (flags['-d'] || flags['-D'] || flags['--delete']) {
    if (!pos.length) fail('fatal: branch name required');
    for (const name of pos) {
      if (!s.branches[name]) fail(`error: branch '${name}' not found.`);
      if (!s.detached && s.head === name) fail(`error: Cannot delete branch '${name}' checked out at '/home/learner/${s.folder}'`);
      const h = headId(s);
      if (!flags['-D'] && (!h || !isAncestor(s, s.branches[name], h)))
        fail(`error: the branch '${name}' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D ${name}'`);
      out.push({ text: `Deleted branch ${name} (was ${short(s.branches[name])}).` });
      delete s.branches[name];
      delete s.upstream[name];
    }
    return;
  }
  if (flags['-m'] || flags['-M']) {
    const [oldName, newName] = pos.length === 2 ? pos : [currentBranch(s) ?? fail('fatal: cannot rename the current branch while not on any'), pos[0]];
    if (!newName) fail('fatal: branch name required');
    validateBranchName(newName);
    if (s.branches[newName] && newName !== oldName && !flags['-M']) fail(`fatal: a branch named '${newName}' already exists`);
    const unbornCurrent = !s.detached && s.head === oldName && !s.branches[oldName];
    if (!s.branches[oldName] && !unbornCurrent) fail(`error: refname refs/heads/${oldName} not found`);
    if (s.branches[oldName]) {
      s.branches[newName] = s.branches[oldName];
      if (newName !== oldName) delete s.branches[oldName];
    }
    if (s.upstream[oldName]) {
      s.upstream[newName] = s.upstream[oldName];
      if (newName !== oldName) delete s.upstream[oldName];
    }
    if (!s.detached && s.head === oldName) s.head = newName;
    return;
  }
  if (pos.length && !flags['--list']) {
    const [name, start] = pos;
    validateBranchName(name);
    if (s.branches[name]) fail(`fatal: a branch named '${name}' already exists`);
    const id = start ? resolve(s, start) : headId(s) ?? fail(`fatal: not a valid object name: '${s.head}'`);
    s.branches[name] = id;
    return;
  }
  const names = Object.keys(s.branches).sort();
  if (!flags['-r'])
    for (const n of names) {
      const cur = !s.detached && s.head === n;
      out.push({ text: `${cur ? '* ' : '  '}${n}${flags['-v'] ? `  ${short(s.branches[n])} ${s.commits[s.branches[n]].message.split('\n')[0]}` : ''}`, tone: cur ? 'add' : 'out' });
    }
  if (s.detached && !flags['-r']) out.unshift({ text: `* (HEAD detached at ${short(s.head)})`, tone: 'add' });
  if (flags['-a'] || flags['--all'] || flags['-r'])
    for (const n of Object.keys(s.tracking).sort()) out.push({ text: `  ${flags['-r'] ? '' : 'remotes/'}${n}`, tone: 'del' });
  if (!out.length) out.push({ text: '(no branches yet: make a first commit to create main)', tone: 'muted' });
}

function validateBranchName(name: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.\-/]{0,60}$/.test(name) || name.includes('..') || name.endsWith('/') || name.endsWith('.lock') || name === 'HEAD')
    fail(`fatal: '${name}' is not a valid branch name`);
}

function switchTo(s: RepoState, target: string, out: Out, opts: { create?: boolean; force?: boolean; start?: string; detach?: boolean }) {
  noMergeInProgress(s);
  const from = currentBranch(s) ?? short(s.head);
  if (opts.create) {
    validateBranchName(target);
    if (s.branches[target] && !opts.force) fail(`fatal: a branch named '${target}' already exists`);
    const id = opts.start ? resolve(s, opts.start) : headId(s);
    if (!id) {
      // unborn branch: just rename what HEAD points to
      s.head = target;
      out.push({ text: `Switched to a new branch '${target}'` });
      return;
    }
    carryTo(s, s.commits[id].tree, 'checkout');
    s.branches[target] = id;
    s.head = target;
    s.detached = false;
    logRef(s, id, `checkout: moving from ${from} to ${target}`);
    out.push({ text: `Switched to a new branch '${target}'` });
    return;
  }
  if (!opts.detach && s.branches[target]) {
    if (!s.detached && s.head === target) {
      out.push({ text: `Already on '${target}'` });
      return;
    }
    carryTo(s, s.commits[s.branches[target]].tree, 'checkout');
    s.head = target;
    s.detached = false;
    logRef(s, s.branches[target], `checkout: moving from ${from} to ${target}`);
    out.push({ text: `Switched to branch '${target}'` });
    const up = s.upstream[target];
    if (up && s.tracking[up]) {
      const { ahead, behind } = aheadBehind(s, s.branches[target], s.tracking[up]);
      if (!ahead && !behind) out.push({ text: `Your branch is up to date with '${up}'.` });
      else if (ahead && !behind) out.push({ text: `Your branch is ahead of '${up}' by ${plural(ahead, 'commit')}.` });
      else if (behind && !ahead) out.push({ text: `Your branch is behind '${up}' by ${plural(behind, 'commit')}, and can be fast-forwarded.` });
    }
    return;
  }
  if (!opts.detach && s.tracking[`origin/${target}`]) {
    // DWIM: create a local branch that tracks origin/<name>
    const id = s.tracking[`origin/${target}`];
    carryTo(s, s.commits[id].tree, 'checkout');
    s.branches[target] = id;
    s.upstream[target] = `origin/${target}`;
    s.head = target;
    s.detached = false;
    logRef(s, id, `checkout: moving from ${from} to ${target}`);
    out.push({ text: `branch '${target}' set up to track 'origin/${target}'.` }, { text: `Switched to a new branch '${target}'` });
    return;
  }
  const id = tryResolve(s, target);
  if (!id) fail(`fatal: invalid reference: ${target}${target === 'main' && s.branches.master ? '\nhint: this repository calls its default branch "master".' : ''}`);
  if (!opts.detach) fail(`fatal: a branch is expected, got '${target}'\nhint: to look at an old commit, use git switch --detach ${target}`);
  carryTo(s, s.commits[id!].tree, 'checkout');
  s.head = id!;
  s.detached = true;
  logRef(s, id!, `checkout: moving from ${from} to ${short(id!)}`);
  out.push(
    { text: `Note: switching to '${target}'.`, tone: 'info' },
    { text: "You are in 'detached HEAD' state. You can look around and make experimental commits." },
    { text: 'To keep commits you make here, create a branch: git switch -c <new-branch-name>' },
    { text: `HEAD is now at ${short(id!)} ${s.commits[id!].message.split('\n')[0]}` },
  );
}

function gitSwitch(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git switch', args, ['-c:', '--create:', '-C:', '--detach', '-d']);
  const create = (flags['-c'] ?? flags['--create'] ?? flags['-C']) as string | undefined;
  if (create) return switchTo(s, create, out, { create: true, force: !!flags['-C'], start: pos[0] });
  if (!pos[0]) fail('fatal: missing branch or commit argument');
  switchTo(s, pos[0], out, { detach: !!(flags['--detach'] || flags['-d']) });
}

function gitCheckout(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git checkout', args, ['-b:', '-B:', '--ours', '--theirs']);
  const create = (flags['-b'] ?? flags['-B']) as string | undefined;
  if (create) return switchTo(s, create, out, { create: true, force: !!flags['-B'], start: pos[0] });
  if (flags['--ours'] || flags['--theirs']) {
    if (!s.merge) return fail('error: --ours/--theirs only make sense while resolving a conflict.');
    for (const p of pos) {
      if (!s.merge.conflicts.includes(p)) fail(`error: path '${p}' does not have a conflict`);
      const tree = flags['--ours'] ? headTree(s) : s.commits[s.merge.theirs].tree;
      setFile(s.workdir, p, tree[p]);
    }
    out.push({ text: `Updated ${plural(pos.length, 'path')} from the index` }, { text: 'Now stage the file with git add to mark the conflict resolved.', tone: 'info' });
    return;
  }
  if (flags['--'] || (pos.length && tryResolve(s, pos[0]) === undefined && !s.branches[pos[0]] && !s.tracking[`origin/${pos[0]}`])) {
    const pool = union(s.index);
    for (const p of matchPaths(s, pos, pool, 'checkout')) setFile(s.workdir, p, s.index[p]);
    out.push({ text: `Updated ${plural(pos.length, 'path')} from the index` });
    return;
  }
  if (!pos[0]) fail('fatal: you must specify a branch, commit or file');
  const isBranch = !!s.branches[pos[0]] || !!s.tracking[`origin/${pos[0]}`];
  switchTo(s, pos[0], out, { detach: !isBranch });
}

function gitRestore(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git restore', args, ['--staged', '-S', '--worktree', '-W', '--source:', '-s:']);
  if (!pos.length) fail('fatal: you must specify path(s) to restore');
  const staged = flags['--staged'] || flags['-S'];
  const worktree = flags['--worktree'] || flags['-W'] || !staged;
  const source = (flags['--source'] ?? flags['-s']) as string | undefined;
  const srcTree = source ? s.commits[resolve(s, source)].tree : undefined;
  const pool = union(headTree(s), s.index, srcTree ?? {});
  const paths = matchPaths(s, pos, pool, 'restore');
  for (const p of paths) {
    if (staged) setFile(s.index, p, (srcTree ?? headTree(s))[p]);
    if (worktree) setFile(s.workdir, p, srcTree ? srcTree[p] : s.index[p]);
    if (s.merge) s.merge.conflicts = s.merge.conflicts.filter((c) => c !== p || !staged);
  }
  if (worktree && !staged) out.push({ text: `Discarded working-tree changes in ${paths.join(', ')}. They cannot be recovered with Git.`, tone: 'info' });
  else if (staged && !worktree) out.push({ text: `Unstaged ${paths.join(', ')}. Your edits are still in the working tree.`, tone: 'info' });
}

function gitReset(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git reset', args, ['--soft', '--mixed', '--hard', '--merge', '-q']);
  const mode = flags['--soft'] ? 'soft' : flags['--hard'] || flags['--merge'] ? 'hard' : 'mixed';
  // `git reset <file>` / `git reset HEAD <file>` unstages
  const fileArgs = pos.filter((p) => tryResolve(s, p) === undefined);
  if (fileArgs.length || flags['--']) {
    if (mode !== 'mixed') fail('fatal: Cannot do hard/soft reset with paths.');
    const paths = matchPaths(s, flags['--'] ? pos : fileArgs, union(headTree(s), s.index), 'reset');
    for (const p of paths) setFile(s.index, p, headTree(s)[p]);
    out.push({ text: 'Unstaged changes after reset:' }, ...paths.filter((p) => s.workdir[p] !== s.index[p]).map((p) => ({ text: `M\t${p}` })));
    return;
  }
  const target = resolve(s, pos[0] ?? 'HEAD');
  requireCommit(s);
  const tree = s.commits[target].tree;
  if (mode === 'soft' && s.merge) fail('fatal: Cannot do a soft reset in the middle of a merge.');
  const oldTree = headTree(s);
  moveHead(s, target);
  logRef(s, target, `reset: moving to ${pos[0] ?? 'HEAD'}`);
  if (mode !== 'soft') {
    const oldIndex = s.index;
    s.index = { ...tree };
    if (mode === 'hard') {
      for (const p of union(oldTree, oldIndex, s.workdir, tree)) {
        const tracked = oldTree[p] !== undefined || oldIndex[p] !== undefined || tree[p] !== undefined;
        if (tracked) setFile(s.workdir, p, tree[p]);
      }
    }
    s.merge = null;
  }
  if (mode === 'hard') out.push({ text: `HEAD is now at ${short(target)} ${s.commits[target].message.split('\n')[0]}` });
  else if (mode === 'mixed') {
    const changed = fileStates(s).filter((f) => f.unstaged);
    if (changed.length) out.push({ text: 'Unstaged changes after reset:' }, ...changed.map((f) => ({ text: `M\t${f.path}` })));
  }
}

function finishPick(s: RepoState, kind: 'revert' | 'cherry-pick', commit: Commit, message: string, base: Files, theirs: Files, out: Out) {
  if (!sameTree(s.index, headTree(s)))
    fail(`error: your local changes would be overwritten by ${kind}.\nhint: commit your changes or stash them to proceed.\nfatal: ${kind} failed`);
  const label = `${short(commit.id)} (${commit.message.split('\n')[0]})`;
  const r = combine(s, base, theirs, label, kind);
  out.push(...r.lines);
  if (r.conflicts.length) {
    s.merge = { kind, theirs: commit.id, label, message, conflicts: r.conflicts };
    out.push(
      { text: `error: could not ${kind} ${short(commit.id)}... ${commit.message.split('\n')[0]}`, tone: 'err' },
      { text: 'hint: After resolving the conflicts, mark them with "git add <paths>" and run "git commit".' },
    );
    return;
  }
  if (sameTree(r.tree, headTree(s))) fail(`On branch ${s.head}\nnothing to commit: the ${kind} produced no changes.`);
  const prev = headTree(s);
  const c = makeCommit(s, [headId(s)!], message, r.tree);
  s.index = { ...s.index, ...r.tree };
  for (const p of union(s.index)) if (r.tree[p] === undefined) delete s.index[p];
  moveHead(s, c.id);
  logRef(s, c.id, `${kind}: ${message.split('\n')[0]}`);
  out.push({ text: `[${currentBranch(s) ?? 'detached HEAD'} ${short(c.id)}] ${message.split('\n')[0]}` }, ...changeSummary(prev, c.tree));
}

function gitRevert(s: RepoState, args: string[], out: Out) {
  const { pos } = parseArgs('git revert', args, ['--no-edit']);
  noMergeInProgress(s);
  requireCommit(s);
  if (!pos[0]) fail('usage: git revert <commit>');
  const c = s.commits[resolve(s, pos[0])];
  if (c.parents.length > 1) fail(`error: commit ${short(c.id)} is a merge but no -m option was given.\nfatal: revert failed`);
  const parentTree = c.parents[0] ? s.commits[c.parents[0]].tree : {};
  const subject = c.message.split('\n')[0];
  finishPick(s, 'revert', c, `Revert "${subject}"\n\nThis reverts commit ${c.id}.`, c.tree, parentTree, out);
}

function gitCherryPick(s: RepoState, args: string[], out: Out) {
  const { pos } = parseArgs('git cherry-pick', args, []);
  noMergeInProgress(s);
  requireCommit(s);
  if (!pos[0]) fail('usage: git cherry-pick <commit>');
  const c = s.commits[resolve(s, pos[0])];
  if (c.parents.length > 1) fail(`error: commit ${short(c.id)} is a merge but no -m option was given.`);
  finishPick(s, 'cherry-pick', c, c.message, c.parents[0] ? s.commits[c.parents[0]].tree : {}, c.tree, out);
}

function mergeInto(s: RepoState, ref: string, out: Out, opts: { noFf?: boolean; ffOnly?: boolean; message?: string; reflogVerb: string; label?: string }) {
  const ours = requireCommit(s);
  const theirs = resolve(s, ref);
  if (isAncestor(s, theirs, ours)) {
    out.push({ text: 'Already up to date.' });
    return;
  }
  const label = opts.label ?? ref;
  const defaultMsg = opts.message ?? (s.tracking[ref] ? `Merge remote-tracking branch '${ref}'` : `Merge branch '${ref}'`);
  if (isAncestor(s, ours, theirs) && !opts.noFf) {
    const prev = headTree(s);
    carryTo(s, s.commits[theirs].tree, 'merge');
    moveHead(s, theirs);
    logRef(s, theirs, `${opts.reflogVerb}: Fast-forward`);
    out.push({ text: `Updating ${short(ours)}..${short(theirs)}` }, { text: 'Fast-forward' }, ...changeSummary(prev, s.commits[theirs].tree));
    return;
  }
  if (opts.ffOnly) fail('fatal: Not possible to fast-forward, aborting.');
  const base = mergeBase(s, ours, theirs);
  const r = combine(s, base ? s.commits[base].tree : {}, s.commits[theirs].tree, label, 'merge');
  out.push(...r.lines);
  if (r.conflicts.length) {
    s.merge = { kind: 'merge', theirs, label, message: defaultMsg, conflicts: r.conflicts };
    out.push({ text: 'Automatic merge failed; fix conflicts and then commit the result.', tone: 'err' });
    return;
  }
  const prev = headTree(s);
  const c = makeCommit(s, [ours, theirs], defaultMsg, r.tree);
  moveHead(s, c.id);
  logRef(s, c.id, `${opts.reflogVerb}: Merge made by the 'ort' strategy.`);
  out.push({ text: "Merge made by the 'ort' strategy." }, ...changeSummary(prev, c.tree));
}

function gitMerge(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git merge', args, ['--abort', '--continue', '--no-ff', '--ff-only', '-m:', '--no-edit']);
  if (flags['--abort']) {
    if (!s.merge) fail('fatal: There is no merge to abort (MERGE_HEAD missing).');
    const head = headTree(s);
    for (const p of union(head, s.index, s.workdir)) {
      const tracked = head[p] !== undefined || s.index[p] !== undefined;
      if (tracked) {
        setFile(s.index, p, head[p]);
        setFile(s.workdir, p, head[p]);
      }
    }
    s.merge = null;
    out.push({ text: 'Merge aborted. Your branch is back to how it was before the merge.', tone: 'info' });
    return;
  }
  if (flags['--continue']) {
    if (!s.merge) fail('fatal: There is no merge in progress (MERGE_HEAD missing).');
    return gitCommit(s, [], out);
  }
  if (s.merge) noMergeInProgress(s);
  if (!pos[0]) fail('fatal: No remote for the current branch.\nhint: name the branch to merge, for example: git merge feature');
  if (!s.detached && pos[0] === s.head) {
    out.push({ text: 'Already up to date.' });
    return;
  }
  mergeInto(s, pos[0], out, {
    noFf: !!flags['--no-ff'],
    ffOnly: !!flags['--ff-only'],
    message: flags['-m'] as string | undefined,
    reflogVerb: `merge ${pos[0]}`,
  });
}

function gitReflog(s: RepoState, args: string[], out: Out) {
  parseArgs('git reflog', args.filter((a) => a !== 'show' && a !== 'HEAD'), []);
  if (!s.reflog.length) out.push({ text: '(the reflog is empty: HEAD has not moved yet)', tone: 'muted' });
  s.reflog.forEach((e, i) => {
    const deco = decorations(s, e.id);
    out.push({ text: `${short(e.id)}${deco.length ? ` (${deco.join(', ')})` : ''} HEAD@{${i}}: ${e.msg}` });
  });
}

function gitStash(s: RepoState, args: string[], out: Out) {
  const sub = args[0] && !args[0].startsWith('-') ? args[0] : 'push';
  const rest = sub === 'push' && args[0] !== 'push' ? args : args.slice(1);
  const pickIndex = (ref?: string) => {
    const n = ref ? Number(/^stash@\{(\d+)\}$/.exec(ref)?.[1] ?? NaN) : 0;
    if (!s.stash[n]) fail(ref ? `error: ${ref} is not a valid reference` : 'No stash entries found.');
    return n;
  };
  if (sub === 'list') {
    s.stash.forEach((e, i) => out.push({ text: `stash@{${i}}: ${e.msg}` }));
    if (!s.stash.length) out.push({ text: '(no stash entries)', tone: 'muted' });
    return;
  }
  if (sub === 'push' || sub === 'save') {
    const { flags } = parseArgs('git stash', rest, ['-u', '--include-untracked', '-m:', '--message:']);
    const head = requireCommit(s);
    noMergeInProgress(s);
    const ht = headTree(s);
    const untracked = flags['-u'] || flags['--include-untracked'];
    const paths = union(ht, s.index, s.workdir).filter((p) => {
      const tracked = ht[p] !== undefined || s.index[p] !== undefined;
      return (tracked || untracked) && (s.index[p] !== ht[p] || s.workdir[p] !== s.index[p]);
    });
    if (!paths.length) {
      out.push({ text: 'No local changes to save' });
      return;
    }
    const entry = { index: {} as Files, workdir: {} as Files, base: head, msg: '', paths };
    for (const p of paths) {
      if (s.index[p] !== undefined) entry.index[p] = s.index[p];
      if (s.workdir[p] !== undefined) entry.workdir[p] = s.workdir[p];
      setFile(s.index, p, ht[p]);
      setFile(s.workdir, p, ht[p]);
    }
    const msg = (flags['-m'] ?? flags['--message']) as string | undefined;
    entry.msg = msg ? `On ${currentBranch(s) ?? 'HEAD'}: ${msg}` : `WIP on ${currentBranch(s) ?? 'HEAD'}: ${short(head)} ${s.commits[head].message.split('\n')[0]}`;
    s.stash.unshift(entry);
    out.push({ text: `Saved working directory and index state ${entry.msg}` });
    return;
  }
  if (sub === 'pop' || sub === 'apply' || sub === 'drop') {
    const { pos } = parseArgs(`git stash ${sub}`, rest, ['--index']);
    const n = pickIndex(pos[0]);
    const entry = s.stash[n];
    if (sub !== 'drop') {
      const ht = headTree(s);
      const paths = entry.paths;
      const busy = localChanges(s, ht).filter((p) => paths.includes(p));
      if (busy.length) fail(`error: Your local changes to the following files would be overwritten by merge:\n${busy.map((p) => '\t' + p).join('\n')}\nPlease commit your changes or stash them before you merge.\nAborting`);
      for (const p of paths) {
        setFile(s.workdir, p, entry.workdir[p]);
        // like real Git without --index: new files come back staged, modifications come back unstaged
        setFile(s.index, p, ht[p] === undefined ? entry.index[p] : ht[p]);
      }
      out.push(...statusLines(s, false));
    }
    if (sub !== 'apply') {
      s.stash.splice(n, 1);
      out.push({ text: `Dropped stash@{${n}}` });
    }
    return;
  }
  fail(`The practice sandbox does not simulate "git stash ${sub}". Try: git stash, git stash list, git stash pop.`);
}

function gitTag(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git tag', args, ['-a', '-m:', '-d', '-l', '--list']);
  if (flags['-d']) {
    for (const t of pos) {
      if (!s.tags[t]) fail(`error: tag '${t}' not found.`);
      out.push({ text: `Deleted tag '${t}' (was ${short(s.tags[t])})` });
      delete s.tags[t];
    }
    return;
  }
  if (!pos.length || flags['-l'] || flags['--list']) {
    for (const t of Object.keys(s.tags).sort()) out.push({ text: t });
    return;
  }
  if (flags['-a'] && !flags['-m']) fail('This sandbox has no text editor. Add a tag message with -m, for example: git tag -a v1.0.0 -m "First release"');
  validateBranchName(pos[0]);
  if (s.tags[pos[0]]) fail(`fatal: tag '${pos[0]}' already exists`);
  s.tags[pos[0]] = pos[1] ? resolve(s, pos[1]) : requireCommit(s);
}

function gitRemote(s: RepoState, args: string[], out: Out) {
  const sub = args[0];
  if (!sub || sub === '-v' || sub === '--verbose') {
    for (const [name, r] of Object.entries(s.remotes)) {
      if (sub) out.push({ text: `${name}\t${r.url} (fetch)` }, { text: `${name}\t${r.url} (push)` });
      else out.push({ text: name });
    }
    if (!Object.keys(s.remotes).length) out.push({ text: '(no remotes configured)', tone: 'muted' });
    return;
  }
  if (sub === 'add') {
    const [name, url] = args.slice(1);
    if (!name || !url) fail('usage: git remote add <name> <url>');
    if (s.remotes[name]) fail(`error: remote ${name} already exists.`);
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(name)) fail(`fatal: '${name}' is not a valid remote name`);
    s.remotes[name] = { url, branches: {}, commits: {} };
    out.push({ text: `Added remote '${name}' (simulated: nothing leaves your browser).`, tone: 'info' });
    return;
  }
  if (sub === 'remove' || sub === 'rm') {
    const name = args[1];
    if (!s.remotes[name]) fail(`error: No such remote: '${name}'`);
    delete s.remotes[name];
    for (const k of Object.keys(s.tracking)) if (k.startsWith(name + '/')) delete s.tracking[k];
    return;
  }
  fail(`The practice sandbox does not simulate "git remote ${sub}". Try: git remote -v or git remote add <name> <url>.`);
}

function getRemote(s: RepoState, name: string): Remote {
  return s.remotes[name] ?? fail(`fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.`);
}

function doFetch(s: RepoState, name: string, out: Out) {
  const r = getRemote(s, name);
  const lines: Line[] = [];
  for (const [branch, tip] of Object.entries(r.branches)) {
    for (const id of ancestors(s, tip, r.commits)) if (!s.commits[id]) s.commits[id] = structuredClone(r.commits[id]);
    const key = `${name}/${branch}`;
    const old = s.tracking[key];
    if (old === tip) continue;
    lines.push({ text: old ? `   ${short(old)}..${short(tip)}  ${branch.padEnd(10)} -> ${key}` : ` * [new branch]      ${branch.padEnd(10)} -> ${key}` });
    s.tracking[key] = tip;
  }
  if (lines.length) out.push({ text: `From ${r.url.replace(/\.git$/, '')}` }, ...lines);
}

function gitFetch(s: RepoState, args: string[], out: Out) {
  const { pos } = parseArgs('git fetch', args, ['--all', '--prune', '-p']);
  const names = pos[0] ? [pos[0]] : Object.keys(s.remotes);
  if (!names.length) fail('fatal: No remote repository specified. Add one with git remote add origin <url>.');
  const before = out.length;
  for (const n of names) doFetch(s, n, out);
  if (out.length === before) out.push({ text: '(already up to date: the remote has nothing new)', tone: 'muted' });
}

function gitPull(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git pull', args, ['--rebase', '--ff-only', '--no-rebase', '--allow-unrelated-histories']);
  if (flags['--rebase']) fail('git pull --rebase is covered in the advanced elective but is not simulated in this sandbox. Use git pull (fetch + merge).');
  noMergeInProgress(s);
  const branch = currentBranch(s) ?? fail('You are not currently on a branch.');
  let remoteName = pos[0];
  let remoteBranch = pos[1];
  if (!remoteName) {
    const up = s.upstream[branch];
    if (!up)
      fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=origin/${branch} ${branch}`);
    [remoteName, remoteBranch] = [up.split('/')[0], up.split('/').slice(1).join('/')];
  }
  remoteBranch ??= branch;
  const r = getRemote(s, remoteName);
  doFetch(s, remoteName, out);
  const key = `${remoteName}/${remoteBranch}`;
  if (!r.branches[remoteBranch]) fail(`fatal: couldn't find remote ref ${remoteBranch}`);
  if (!headId(s)) {
    carryTo(s, s.commits[s.tracking[key]].tree, 'checkout');
    s.branches[branch] = s.tracking[key];
    return;
  }
  mergeInto(s, key, out, {
    ffOnly: !!flags['--ff-only'],
    message: `Merge branch '${remoteBranch}' of ${r.url.replace(/\.git$/, '')}`,
    reflogVerb: 'pull',
    label: key,
  });
}

function gitPush(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git push', args, ['-u', '--set-upstream', '--force', '-f', '--force-with-lease', '--tags', '--delete', '-d', '--all']);
  const branch = currentBranch(s);
  let [remoteName, refName] = pos;
  if (!remoteName) {
    const up = branch && s.upstream[branch];
    if (!up) {
      if (!Object.keys(s.remotes).length) fail('fatal: No configured push destination.\nAdd one with: git remote add origin <url>');
      return fail(`fatal: The current branch ${branch ?? 'HEAD'} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin ${branch ?? 'HEAD'}\n`);
    }
    remoteName = up.split('/')[0];
    refName = up.split('/').slice(1).join('/');
  }
  const r = getRemote(s, remoteName);
  if (flags['--delete'] || flags['-d']) {
    if (!refName || !r.branches[refName]) fail(`error: unable to delete '${refName}': remote ref does not exist`);
    delete r.branches[refName];
    delete s.tracking[`${remoteName}/${refName}`];
    out.push({ text: `To ${r.url}` }, { text: ` - [deleted]         ${refName}` });
    return;
  }
  if (flags['--tags'] || (refName && s.tags[refName] && !s.branches[refName])) {
    const names = flags['--tags'] ? Object.keys(s.tags) : [refName!];
    out.push({ text: `To ${r.url}` });
    for (const t of names) {
      for (const id of ancestors(s, s.tags[t])) r.commits[id] ??= structuredClone(s.commits[id]);
      out.push({ text: ` * [new tag]         ${t} -> ${t}` });
    }
    return;
  }
  const local = refName ?? branch ?? fail('fatal: You are not currently on a branch.');
  const tip = s.branches[local] ?? fail(`error: src refspec ${local} does not match any`);
  const remoteTip = r.branches[local];
  const trackKey = `${remoteName}/${local}`;
  out.push({ text: `To ${r.url}` });
  if (remoteTip === tip) {
    out.splice(out.length - 1, 1, { text: 'Everything up-to-date' });
  } else {
    const fastForward = !remoteTip || isAncestor({ ...s, commits: { ...r.commits, ...s.commits } }, remoteTip, tip);
    const lease = flags['--force-with-lease'];
    if (!fastForward && lease && s.tracking[trackKey] !== remoteTip)
      fail(`To ${r.url}\n ! [rejected]        ${local} -> ${local} (stale info)\nerror: failed to push some refs to '${r.url}'\nhint: the remote changed since your last fetch, so --force-with-lease refused to overwrite it.`);
    if (!fastForward && !flags['--force'] && !flags['-f'] && !lease) {
      const known = s.commits[remoteTip];
      record(s, 'git push:rejected');
      throw new GitRejected(
        [
          `To ${r.url}`,
          known ? ` ! [rejected]        ${local} -> ${local} (non-fast-forward)` : ` ! [rejected]        ${local} -> ${local} (fetch first)`,
          `error: failed to push some refs to '${r.url}'`,
          known
            ? 'hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. Integrate the remote changes (e.g.\nhint: \'git pull ...\') before pushing again.'
            : 'hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. Integrate the remote changes (e.g. \'git pull ...\')\nhint: before pushing again.',
        ].join('\n'),
        s,
      );
    }
    for (const id of ancestors(s, tip)) r.commits[id] ??= structuredClone(s.commits[id]);
    r.branches[local] = tip;
    out.push({ text: remoteTip ? `   ${short(remoteTip)}${fastForward ? '..' : '...'}${short(tip)}  ${local} -> ${local}${fastForward ? '' : ' (forced update)'}` : ` * [new branch]      ${local} -> ${local}` });
  }
  s.tracking[trackKey] = tip;
  if (flags['-u'] || flags['--set-upstream']) {
    s.upstream[local] = trackKey;
    out.push({ text: `branch '${local}' set up to track '${trackKey}'.` });
  }
}

// A rejected push still records the attempt, so the state change must survive the error path.
class GitRejected extends GitError {
  state: RepoState;
  constructor(text: string, state: RepoState) {
    super(text);
    this.state = state;
  }
}

function gitConfig(s: RepoState, args: string[], out: Out) {
  const a = args.filter((x) => x !== '--global' && x !== '--local');
  if (a[0] === '--list' || a[0] === '-l') {
    out.push({ text: `user.name=${s.user.name}` }, { text: `user.email=${s.user.email}` }, { text: 'init.defaultbranch=main' }, { text: 'pull.rebase=false' });
    return;
  }
  const [key, value] = a;
  if (key === 'user.name' || key === 'user.email') {
    const field = key === 'user.name' ? 'name' : 'email';
    if (value === undefined) out.push({ text: s.user[field] || '' });
    else {
      if (value.length > 80) fail('Value too long.');
      s.user[field] = value;
    }
    return;
  }
  if (['init.defaultBranch', 'core.editor', 'pull.rebase', 'color.ui', 'core.excludesFile'].includes(key)) {
    out.push({ text: `Noted. The sandbox already behaves as if ${key} is set sensibly.`, tone: 'info' });
    return;
  }
  fail(`The practice sandbox only simulates user.name and user.email for git config.`);
}

function gitRm(s: RepoState, args: string[], out: Out) {
  const { flags, pos } = parseArgs('git rm', args, ['--cached', '-r', '-f']);
  const paths = matchPaths(s, pos, union(s.index), 'rm');
  for (const p of paths) {
    delete s.index[p];
    if (!flags['--cached']) delete s.workdir[p];
    out.push({ text: `rm '${p}'` });
  }
}

function gitMv(s: RepoState, args: string[], out: Out) {
  const { pos } = parseArgs('git mv', args, []);
  const [from, to] = pos;
  if (!from || !to) fail('usage: git mv <source> <destination>');
  validatePath(to);
  if (s.index[from] === undefined) fail(`fatal: not under version control, source=${from}, destination=${to}`);
  if (s.workdir[to] !== undefined) fail(`fatal: destination exists, source=${from}, destination=${to}`);
  s.workdir[to] = s.workdir[from];
  s.index[to] = s.workdir[to];
  delete s.workdir[from];
  delete s.index[from];
  out.push({ text: `Renamed ${from} to ${to} and staged the rename.`, tone: 'info' });
}

function gitInit(s: RepoState, args: string[], out: Out) {
  parseArgs('git init', args, ['-q']);
  if (s.initialized) {
    out.push({ text: `Reinitialized existing Git repository in /home/learner/${s.folder}/.git/` });
    return;
  }
  s.initialized = true;
  s.head = 'main';
  out.push({ text: `Initialized empty Git repository in /home/learner/${s.folder}/.git/` });
}

const ELECTIVE_ONLY: Record<string, string> = {
  rebase: 'Rebase is taught in the advanced elective. This sandbox does not simulate it, so you cannot lose work here by accident.',
  bisect: 'Bisect is taught in the advanced elective. This sandbox does not simulate it.',
  clone: 'In this sandbox the project is already on your machine. The Remote collaboration lab starts from a clone of a fictional origin.',
  mergetool: 'There is no visual merge tool in the sandbox. Open the file from the Repository panel to edit it, then git add it.',
  'filter-repo': 'History rewriting with git filter-repo is not simulated. Read the .gitignore and secrets lesson for the safe order of steps.',
  blame: 'git blame is described in the Inspecting history lesson. This sandbox shows the same information with git log -- <file>.',
};

const GIT: Record<string, (s: RepoState, args: string[], out: Out) => void> = {
  init: gitInit,
  config: gitConfig,
  status: (s, a, out) => out.push(...statusLines(s, parseArgs('git status', a, ['-s', '--short', '-sb', '-b']).flags['-s'] !== undefined || a.includes('--short') || a.includes('-sb'))),
  add: gitAdd,
  commit: gitCommit,
  diff: gitDiff,
  log: gitLog,
  show: gitShow,
  branch: gitBranch,
  switch: gitSwitch,
  checkout: gitCheckout,
  restore: gitRestore,
  reset: gitReset,
  revert: gitRevert,
  'cherry-pick': gitCherryPick,
  merge: gitMerge,
  reflog: gitReflog,
  stash: gitStash,
  tag: gitTag,
  remote: gitRemote,
  fetch: gitFetch,
  pull: gitPull,
  push: gitPush,
  rm: gitRm,
  mv: gitMv,
};

export const SUPPORTED_GIT = Object.keys(GIT);

export const HELP_LINES: Line[] = [
  { text: 'Practice terminal: every command is simulated in your browser.', tone: 'info' },
  { text: 'Git:   init status add commit diff log show branch switch checkout restore reset' },
  { text: '       revert cherry-pick merge reflog stash tag remote fetch pull push rm mv config' },
  { text: 'Files: ls, cat <file>, echo "text" > file, echo "text" >> file, touch <file>, rm <file>, edit <file>' },
  { text: 'Other: clear, help, hint (shows the next hint in a lab)' },
  { text: 'Unsupported: pipes, &&, ;, rebase, bisect and interactive commands.', tone: 'muted' },
];

function kindOf(sub: string, args: string[]): string[] {
  if (sub === 'diff' && (args.includes('--staged') || args.includes('--cached'))) return ['git diff --staged'];
  const kinds = [`git ${sub}`];
  if (sub === 'log' && args.includes('--graph')) kinds.push('git log --graph');
  if (sub === 'log' && args.some((a) => a.includes('..'))) kinds.push('git log range');
  if (sub === 'remote' && (args[0] === '-v' || args[0] === '--verbose')) kinds.push('git remote -v');
  return kinds;
}

function failure(state: RepoState, e: unknown): RunResult {
  if (e instanceof GitRejected) return { state: e.state, ok: false, lines: e.lines };
  if (e instanceof GitError) return { state, ok: false, lines: e.lines };
  return { state, ok: false, lines: [{ text: `Simulator error: ${(e as Error).message}`, tone: 'err' }] };
}

export function run(state: RepoState, input: string): RunResult {
  const s = structuredClone(state);
  const out: Out = [];
  try {
    const trimmed = input.trim();
    if (!trimmed) return { state, ok: true, lines: [] };
    if (trimmed.length > LIMITS.input) fail(`Command is too long (max ${LIMITS.input} characters).`);
    if (trimmed.startsWith('#')) return { state, ok: true, lines: [] };
    const tokens = tokenize(trimmed);
    const redirect = tokens.findIndex((t) => t.op);
    const words = (redirect >= 0 ? tokens.slice(0, redirect) : tokens).map((t) => t.v);
    const [cmd, ...args] = words;
    if (redirect >= 0 && cmd !== 'echo') fail('Redirection (> or >>) only works with echo in this sandbox.');
    switch (cmd) {
      case 'help':
        return { state, ok: true, lines: HELP_LINES };
      case 'clear':
        return { state, ok: true, lines: [], clear: true };
      case 'pwd':
        return { state, ok: true, lines: [{ text: `/home/learner/${s.folder}` }] };
      case 'ls': {
        const files = Object.keys(s.workdir).sort();
        const all = args.includes('-a') || args.includes('-la');
        const lines = [...(all && s.initialized ? ['.git/'] : []), ...files];
        return { state, ok: true, lines: lines.length ? [{ text: lines.join('  ') }] : [{ text: '(empty folder)', tone: 'muted' }] };
      }
      case 'cat': {
        if (!args.length) fail('usage: cat <file>');
        for (const p of args) {
          if (s.workdir[p] === undefined) fail(`cat: ${p}: No such file or directory`);
          out.push(...s.workdir[p].replace(/\n$/, '').split('\n').map((text) => ({ text })));
        }
        return { state, ok: true, lines: out };
      }
      case 'echo': {
        const text = args.join(' ');
        if (redirect < 0) return { state, ok: true, lines: [{ text }] };
        const target = tokens[redirect + 1]?.v;
        if (!target || tokens.length > redirect + 2) fail('usage: echo "text" > file   (or >> to append)');
        validatePath(target);
        const prev = s.workdir[target];
        const next = tokens[redirect].op === '>>' ? (prev ?? '') + text + '\n' : text + '\n';
        if (prev === undefined && Object.keys(s.workdir).length >= LIMITS.files) fail(`The sandbox holds at most ${LIMITS.files} files.`);
        if (next.length > LIMITS.fileBytes) fail('File is too large for the sandbox.');
        s.workdir[target] = next;
        record(s, 'edit');
        return { state: s, ok: true, lines: [] };
      }
      case 'touch': {
        for (const p of args) {
          validatePath(p);
          s.workdir[p] ??= '';
        }
        record(s, 'edit');
        return { state: s, ok: true, lines: [] };
      }
      case 'rm': {
        const paths = args.filter((a) => !a.startsWith('-'));
        if (!paths.length) fail('usage: rm <file>');
        for (const p of paths) {
          if (s.workdir[p] === undefined) fail(`rm: cannot remove '${p}': No such file or directory`);
          delete s.workdir[p];
        }
        record(s, 'edit');
        return { state: s, ok: true, lines: [] };
      }
      case 'edit':
      case 'nano':
      case 'vim':
      case 'code':
      case 'open': {
        if (!args[0]) fail('usage: edit <file>');
        validatePath(args[0]);
        return { state, ok: true, lines: [{ text: `Opening ${args[0]} in the file editor…`, tone: 'info' }], edit: args[0] };
      }
      case 'mkdir':
      case 'cd':
        fail('This sandbox already works inside the project folder, so mkdir and cd are not needed here.');
        break;
      case 'git': {
        const [sub, ...rest] = args;
        if (!sub || sub === 'help' || sub === '--help') return { state, ok: true, lines: HELP_LINES };
        if (sub === '--version' || sub === 'version') return { state, ok: true, lines: [{ text: GIT_VERSION }] };
        if (rest.includes('--help') || rest.includes('-h'))
          return { state, ok: true, lines: [{ text: `Help for git ${sub} lives in the Cheat sheet and the lessons. Real Git shows its manual page here.`, tone: 'info' }] };
        if (ELECTIVE_ONLY[sub]) fail(ELECTIVE_ONLY[sub]);
        const handler = GIT[sub];
        if (!handler)
          fail(`git: '${sub}' is not a git command this practice sandbox supports.\nType "help" to see the supported commands.`);
        if (sub !== 'init' && sub !== 'config') requireRepo(s);
        handler(s, rest, out);
        for (const k of kindOf(sub, rest)) record(s, k);
        return { state: s, ok: true, lines: out };
      }
      default:
        fail(`${cmd}: command not found in the practice terminal.\nType "help" to see what this terminal supports.`);
    }
    return { state: s, ok: true, lines: out };
  } catch (e) {
    return failure(state, e);
  }
}

// Run a fixed script, throwing on the first failure. Used to build deterministic lab fixtures.
export function script(state: RepoState, commands: string[]): RepoState {
  let s = state;
  for (const c of commands) {
    const r = run(s, c);
    if (!r.ok) throw new Error(`fixture command failed: ${c}\n${r.lines.map((l) => l.text).join('\n')}`);
    s = r.state;
  }
  return { ...s, ran: [], ranTotal: 0 };
}

export function scriptWrite(state: RepoState, files: Files): RepoState {
  let s = state;
  for (const [p, c] of Object.entries(files)) s = writeFile(s, p, c).state;
  return s;
}

// A fictional teammate pushes a commit straight to the remote; the learner sees it only after a fetch.
export function teammatePush(state: RepoState, opts: { remote: string; branch: string; files: Files; message: string; author: string }): RepoState {
  const s = structuredClone(state);
  const r = s.remotes[opts.remote];
  const parent = r.branches[opts.branch];
  const tree = { ...r.commits[parent].tree, ...opts.files };
  const seq = ++s.seq;
  const c: Commit = { id: hashId({ parents: [parent], message: opts.message, tree, seq }), parents: [parent], message: opts.message, tree, seq, author: opts.author };
  r.commits[c.id] = c;
  r.branches[opts.branch] = c.id;
  return s;
}

export const findCommit = (s: RepoState, subject: string): Commit | undefined =>
  Object.values(s.commits).find((c) => c.message.split('\n')[0] === subject);

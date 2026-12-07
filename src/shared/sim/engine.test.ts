import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LABS } from '../content/labs.ts';
import { advance, startProgress } from '../content/runner.ts';
import { createRepo, fileStates, headId, headTree, run, writeFile, type RepoState } from './engine.ts';
import { layoutGraph } from './graph.ts';
import { merge3 } from './diff.ts';

function sh(s: RepoState, ...cmds: string[]): RepoState {
  for (const c of cmds) {
    const r = run(s, c);
    assert.ok(r.ok, `${c} failed:\n${r.lines.map((l) => l.text).join('\n')}`);
    s = r.state;
  }
  return s;
}
const text = (s: RepoState, cmd: string) => run(s, cmd).lines.map((l) => l.text).join('\n');
const label = (s: RepoState, p: string) => fileStates(s).find((f) => f.path === p)?.label;

test('staging versus unstaged edits are tracked separately', () => {
  let s = sh(createRepo({ folder: 'x', files: { 'a.txt': 'one\n' } }), 'git init', 'git add a.txt', 'git commit -m "first"');
  s = sh(s, 'echo two >> a.txt');
  assert.equal(label(s, 'a.txt'), 'modified');
  s = sh(s, 'git add a.txt', 'echo three >> a.txt');
  assert.equal(label(s, 'a.txt'), 'staged + modified');
  assert.match(text(s, 'git diff'), /\+three/);
  assert.doesNotMatch(text(s, 'git diff'), /\+two/);
  assert.match(text(s, 'git diff --staged'), /\+two/);
  s = sh(s, 'git commit -m "second"');
  assert.equal(headTree(s)['a.txt'], 'one\ntwo\n');
  assert.equal(s.workdir['a.txt'], 'one\ntwo\nthree\n');
  s = sh(s, 'git restore a.txt');
  assert.equal(label(s, 'a.txt'), 'unmodified');
});

test('commit -a skips untracked files; failing commands leave state untouched', () => {
  let s = sh(createRepo({ folder: 'x', files: { 'a.txt': '1\n' } }), 'git init', 'git add .', 'git commit -m c1', 'echo n > new.txt', 'echo 2 >> a.txt');
  s = sh(s, 'git commit -am "c2"');
  assert.equal(label(s, 'new.txt'), 'untracked');
  const before = JSON.stringify(s);
  const r = run(s, 'git switch nope');
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(r.state), before);
});

test('unsupported input gets a helpful message and never executes', () => {
  const s = createRepo({ folder: 'x' });
  for (const cmd of ['ls | rm', 'git init && rm -rf /', 'git rebase main', 'git log --stat', 'curl http://example.test', 'echo $(whoami)']) {
    const r = run(s, cmd);
    assert.equal(r.ok, false, cmd);
    assert.ok(r.lines.length > 0);
  }
  assert.match(text(s, 'git status'), /not a git repository/);
});

test('switch refuses to overwrite local changes', () => {
  let s = sh(createRepo({ folder: 'x', files: { 'a.txt': '1\n' } }), 'git init', 'git add .', 'git commit -m c1', 'git switch -c b', 'echo b >> a.txt', 'git commit -am b1', 'git switch main', 'echo local >> a.txt');
  const r = run(s, 'git switch b');
  assert.equal(r.ok, false);
  assert.match(r.lines.map((l) => l.text).join('\n'), /would be overwritten/);
  s = sh(s, 'git stash', 'git switch b', 'git switch main', 'git stash pop');
  assert.equal(s.workdir['a.txt'], '1\nlocal\n');
});

test('merge: fast-forward, three-way and conflict resolution', () => {
  let s = sh(createRepo({ folder: 'x', files: { 'a.txt': 'top\nmid\nend\n' } }), 'git init', 'git add .', 'git commit -m base', 'git switch -c f', 'echo more > f.txt', 'git add f.txt', 'git commit -m f1', 'git switch main', 'git merge f');
  assert.equal(s.branches.main, s.branches.f);
  s = sh(s, 'git switch -c g');
  s = writeFile(s, 'a.txt', 'TOP\nmid\nend\n').state;
  s = sh(s, 'git commit -am g1', 'git switch main');
  s = writeFile(s, 'a.txt', 'top\nmid\nEND\n').state;
  s = sh(s, 'git commit -am m1', 'git merge g');
  assert.equal(s.commits[headId(s)!].parents.length, 2);
  assert.equal(headTree(s)['a.txt'], 'TOP\nmid\nEND\n');
  // now a real conflict on the same line
  s = sh(s, 'git switch -c h');
  s = writeFile(s, 'a.txt', 'H\nmid\nEND\n').state;
  s = sh(s, 'git commit -am h1', 'git switch main');
  s = writeFile(s, 'a.txt', 'M\nmid\nEND\n').state;
  s = sh(s, 'git commit -am m2');
  const r = run(s, 'git merge h');
  assert.equal(r.ok, true);
  s = r.state;
  assert.deepEqual(s.merge?.conflicts, ['a.txt']);
  assert.equal(s.workdir['a.txt'], '<<<<<<< HEAD\nM\n=======\nH\n>>>>>>> h\nmid\nEND\n');
  assert.equal(run(s, 'git commit -m x').ok, false);
  const aborted = sh(s, 'git merge --abort');
  assert.equal(aborted.merge, null);
  assert.equal(aborted.workdir['a.txt'], 'M\nmid\nEND\n');
  s = writeFile(s, 'a.txt', 'MH\nmid\nEND\n').state;
  s = sh(s, 'git add a.txt', 'git commit');
  assert.equal(s.merge, null);
  assert.equal(s.commits[headId(s)!].parents.length, 2);
});

test('reset, reflog recovery and revert', () => {
  let s = sh(createRepo({ folder: 'x', files: { 'a.txt': '1\n' } }), 'git init', 'git add .', 'git commit -m c1', 'echo 2 >> a.txt', 'git commit -am c2', 'echo 3 >> a.txt', 'git commit -am c3');
  const c3 = headId(s)!;
  s = sh(s, 'git reset --soft HEAD~1');
  assert.equal(label(s, 'a.txt'), 'staged');
  s = sh(s, 'git reset HEAD@{1}');
  assert.equal(headId(s), c3);
  s = sh(s, 'git reset --hard HEAD~2');
  assert.equal(s.workdir['a.txt'], '1\n');
  assert.match(text(s, 'git reflog'), /HEAD@\{1\}: reset/);
  s = sh(s, `git reset --hard ${c3.slice(0, 7)}`);
  assert.equal(s.workdir['a.txt'], '1\n2\n3\n');
  // reverting c2 conflicts with c3's adjacent edit, exactly as real Git does
  assert.deepEqual(sh(s, 'git revert HEAD~1').merge?.conflicts, ['a.txt']);
  s = sh(s, 'git revert HEAD');
  assert.equal(headTree(s)['a.txt'], '1\n2\n');
  assert.match(s.commits[headId(s)!].message, /^Revert "c3"/);
});

test('remote: rejected push, fetch, merge, push', () => {
  const lab = LABS.find((l) => l.id === 'lab-remote')!;
  let s = lab.fixture();
  s = sh(s, 'echo "- coffee" >> todo.md', 'git commit -am local');
  const r = run(s, 'git push');
  assert.equal(r.ok, false);
  assert.match(r.lines.map((l) => l.text).join('\n'), /\(fetch first\)/);
  s = r.state;
  assert.ok(s.ran.includes('git push:rejected'));
  s = sh(s, 'git fetch');
  assert.match(text(s, 'git status'), /have diverged/);
  assert.match(text(s, 'git log --oneline main..origin/main'), /Thursday demo/);
  s = sh(s, 'git pull', 'git push');
  assert.equal(s.remotes.origin.branches.main, s.branches.main);
});

test('fixtures are deterministic', () => {
  for (const lab of LABS) assert.equal(JSON.stringify(lab.fixture()), JSON.stringify(lab.fixture()), lab.id);
});

const WALKTHROUGHS: Record<string, (string | [string, string])[]> = {
  'lab-first-commit': ['git init', 'git status', 'echo "Meeting notes" >> README.md', 'git add README.md', 'git commit -m "Add notes"', 'git log --oneline'],
  'lab-staging-diffs': ['echo "- sugar" >> recipe.md', 'git add recipe.md', 'echo "- salt" >> recipe.md', 'git diff', 'git diff --staged', 'git commit -m "Add sugar"', 'git status'],
  'lab-branch-merge': [
    'git switch -c add-contact', 'echo "<h1>Contact</h1>" > contact.html', 'git add contact.html', 'git commit -m "Add contact"',
    'git switch main', 'git merge add-contact', 'git switch -c add-footer', 'echo "<footer/>" > footer.html', 'git add footer.html',
    'git commit -m "Add footer"', 'git switch main', 'echo "<p>Boats</p>" >> index.html', 'git commit -am "Boats"', 'git merge add-footer',
    'git log --oneline --graph --all',
  ],
  'lab-merge-conflict': ['git merge update-greeting', 'git status', ['greeting.txt', 'Welcome back, explorer!\nHave a nice day\n'], 'git add greeting.txt', 'git commit'],
  'lab-remote': ['git remote -v', 'echo "- coffee" >> todo.md', 'git commit -am "Coffee"', 'git push', 'git fetch', 'git log main..origin/main', 'git merge origin/main', 'git push'],
  'lab-undo': ['git restore index.html', 'git reset --hard HEAD~1', 'git reflog', 'git reset --hard HEAD@{1}', 'REVERT', 'git push'],
};

for (const lab of LABS) {
  test(`walkthrough completes ${lab.id}`, () => {
    let s = lab.fixture();
    let p = startProgress(s);
    for (const step of WALKTHROUGHS[lab.id]) {
      if (Array.isArray(step)) s = writeFile(s, step[0], step[1]).state;
      else {
        const cmd = step === 'REVERT' ? `git revert ${Object.values(s.commits).find((c) => c.message.startsWith('Change heading'))!.id.slice(0, 7)}` : step;
        s = run(s, cmd).state;
      }
      p = advance(lab, s, p).progress;
      const g = layoutGraph(s);
      assert.ok(g.rows.every((r) => r.lane < g.lanes));
    }
    assert.equal(p.step, lab.steps.length, `${lab.id} stopped at ${lab.steps[p.step]?.id}`);
  });
}

test('merge3 merges separate hunks and conflicts overlapping ones', () => {
  assert.deepEqual(merge3('a\nb\nc\n', 'A\nb\nc\n', 'a\nb\nC\n', 't'), { text: 'A\nb\nC\n', conflict: false });
  assert.equal(merge3('a\n', 'b\n', 'c\n', 't').conflict, true);
});

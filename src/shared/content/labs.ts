import { hasConflictMarkers } from '../sim/diff.ts';
import {
  createRepo,
  findCommit,
  headId,
  headTree,
  isAncestor,
  script,
  scriptWrite,
  teammatePush,
  type RepoState,
} from '../sim/engine.ts';
import type { Lab } from './types.ts';

const ranAny = (ran: string[], ...kinds: string[]) => ran.some((r) => kinds.includes(r));
const headCommit = (s: RepoState) => (headId(s) ? s.commits[headId(s)!] : undefined);
const onMain = (s: RepoState) => !s.detached && s.head === 'main';

const README = '# Team Notes\n';

const RECIPE = '# Pancakes\n\n- 2 eggs\n- 1 cup flour\n- 1 cup milk\n';

const TEAM_URL = 'https://git.example.test/workshop/team-notes.git';
const BAKERY_URL = 'https://git.example.test/workshop/bakery-site.git';
const ALEX = 'Alex Kim <alex@example.test>';

export const LABS: Lab[] = [
  {
    id: 'lab-first-commit',
    unitId: 'u2-first-project',
    title: 'Your first commit',
    summary: 'Turn a folder into a repository, edit README.md, stage it, commit it and read the history.',
    lessonIds: ['l-init-status', 'l-stage-commit', 'l-first-history'],
    fixture: () => createRepo({ folder: 'team-notes', files: { 'README.md': README } }),
    steps: [
      {
        id: 'init',
        title: 'Create the repository',
        instruction: 'The `team-notes` folder already holds `README.md`, but Git is not tracking it yet. Turn the folder into a repository.',
        hints: ['Repositories start with one command.', 'Type `git init`.'],
        check: (s) => s.initialized,
        success: 'Git created a hidden `.git` folder. Your history will live there.',
      },
      {
        id: 'status',
        title: 'Ask Git what it sees',
        instruction: 'Check the state of the folder. Look for where `README.md` is listed.',
        hints: ['One command tells you what is going on in a repository.', 'Type `git status`. README.md appears under "Untracked files".'],
        check: (_s, ran) => ranAny(ran, 'git status'),
        success: '`README.md` is untracked: Git sees it but will not save it until you stage it.',
      },
      {
        id: 'edit',
        title: 'Edit README.md',
        instruction: 'Add a line to `README.md`. Use **Edit** next to the file in the Repository panel, or append a line from the terminal.',
        hints: ['`>>` adds a line to the end of a file. A single `>` would replace everything.', 'Type `echo "Notes from our weekly meeting" >> README.md`.'],
        check: (s) => s.workdir['README.md'] !== undefined && s.workdir['README.md'] !== README,
        success: 'The working tree changed. Nothing is staged or saved in history yet.',
      },
      {
        id: 'stage',
        title: 'Stage the file',
        instruction: 'Put the current version of `README.md` into the staging area, so it goes into your next snapshot.',
        hints: ['Staging uses `git add`.', 'Type `git add README.md`, then `git status` to see it in green.'],
        check: (s) => s.index['README.md'] !== undefined && s.index['README.md'] === s.workdir['README.md'],
        success: '`README.md` is staged. The inspector shows it under "Staged".',
      },
      {
        id: 'commit',
        title: 'Commit the snapshot',
        instruction: 'Save the staged snapshot with a short message that says what changed.',
        hints: ['Commits need a message after `-m`.', 'Type `git commit -m "Add README with meeting notes"`.'],
        check: (s) => headTree(s)['README.md'] !== undefined && headTree(s)['README.md'] !== README,
        success: 'Your first commit exists. Its ID appears in the graph, and `main` points at it.',
      },
      {
        id: 'inspect',
        title: 'Inspect the result',
        instruction: 'Look at the history to confirm the commit is there, with your message.',
        hints: ['History is shown by `git log`.', 'Type `git log --oneline`, or `git show` for the full change.'],
        check: (_s, ran) => ranAny(ran, 'git log', 'git show'),
        success: 'One line per commit, newest first. That line is your snapshot.',
      },
    ],
    wrapUp: 'You used the core loop: change a file, stage it, commit it and check the history. Next, the Everyday Git unit shows how staged and unstaged changes differ.',
  },
  {
    id: 'lab-staging-diffs',
    unitId: 'u3-everyday',
    title: 'Staging and diffs',
    summary: 'Stage one version of a file, keep editing it, and compare staged and unstaged changes.',
    lessonIds: ['l-daily-loop', 'l-diff-staged'],
    fixture: () =>
      script(createRepo({ folder: 'recipe-box', files: { 'recipe.md': RECIPE, 'shopping.md': '- eggs\n- flour\n- milk\n' } }), [
        'git init',
        'git add .',
        'git commit -m "Add pancake recipe"',
      ]),
    steps: [
      {
        id: 'edit-1',
        title: 'Change the recipe',
        instruction: 'Add an ingredient to `recipe.md`.',
        hints: ['Edit the file in the Repository panel, or use echo with `>>`.', 'Type `echo "- 1 tbsp sugar" >> recipe.md`.'],
        check: (s) => s.workdir['recipe.md'] !== headTree(s)['recipe.md'],
        success: 'The change is in the working tree only. `git diff` would show it.',
      },
      {
        id: 'stage',
        title: 'Stage that version',
        instruction: 'Stage `recipe.md` exactly as it is now.',
        hints: ['Type `git add recipe.md`.'],
        check: (s) => s.index['recipe.md'] !== headTree(s)['recipe.md'] && s.index['recipe.md'] === s.workdir['recipe.md'],
        success: 'The staging area now holds this version of `recipe.md`.',
      },
      {
        id: 'edit-2',
        title: 'Edit the same file again',
        instruction: 'Add one more line to `recipe.md` without staging it.',
        hints: ['Type `echo "- a pinch of salt" >> recipe.md`.'],
        check: (s) => s.index['recipe.md'] !== headTree(s)['recipe.md'] && s.workdir['recipe.md'] !== s.index['recipe.md'],
        success: 'The inspector shows "staged + modified": one version is staged and a newer one sits in the working tree.',
      },
      {
        id: 'compare',
        title: 'Compare both diffs',
        instruction: 'Show what is **unstaged** and what is **staged**. Run both commands and compare their output.',
        hints: ['`git diff` compares the working tree with the staging area.', '`git diff --staged` compares the staging area with the last commit. Run both.'],
        check: (_s, ran) => ranAny(ran, 'git diff') && ranAny(ran, 'git diff --staged'),
        success: 'Plain `git diff` showed the salt line only. `--staged` showed the sugar line that will be committed.',
      },
      {
        id: 'commit-staged',
        title: 'Commit only what is staged',
        instruction: 'Commit the staged version. Leave the newer edit out of this commit.',
        hints: ['Avoid `-a`, which would stage every tracked change first.', 'Type `git commit -m "Add sugar to pancakes"`.'],
        check: (s) => {
          const base = findCommit(s, 'Add pancake recipe');
          return !!base && headId(s) !== base.id && headTree(s)['recipe.md'] !== base.tree['recipe.md'] && s.workdir['recipe.md'] !== headTree(s)['recipe.md'];
        },
        success: 'The commit holds the staged version. The salt line is still waiting in the working tree.',
      },
      {
        id: 'confirm',
        title: 'Confirm what is left',
        instruction: 'Check that the second edit is still an unstaged change.',
        hints: ['Type `git status` or `git diff`.'],
        check: (_s, ran) => ranAny(ran, 'git status', 'git diff'),
        success: 'The salt line is listed under "Changes not staged for commit".',
      },
    ],
    wrapUp: 'The staging area lets you choose exactly what goes into each commit. Run `git diff --staged` before committing to check the contents.',
  },
  {
    id: 'lab-branch-merge',
    unitId: 'u4-branching',
    title: 'Branching and merging',
    summary: 'Create branches, then compare a fast-forward merge with a merge of diverged histories.',
    lessonIds: ['l-branches', 'l-merge-types'],
    fixture: () =>
      script(
        createRepo({
          folder: 'travel-site',
          files: { 'index.html': '<h1>Lisbon Trips</h1>\n<p>Walking tours every day.</p>\n', 'about.html': '<h1>About us</h1>\n' },
        }),
        ['git init', 'git add index.html', 'git commit -m "Add homepage"', 'git add about.html', 'git commit -m "Add about page"'],
      ),
    steps: [
      {
        id: 'create',
        title: 'Create and switch to a branch',
        instruction: 'Start a branch for a contact page and move onto it.',
        hints: ['`git switch -c <name>` creates a branch and switches to it.', 'Type `git switch -c add-contact`.'],
        check: (s) => !s.detached && s.head !== 'main' && !!s.branches[s.head],
        success: 'HEAD now points at your new branch. Both branch labels sit on the same commit.',
      },
      {
        id: 'commit-branch',
        title: 'Commit on the branch',
        instruction: 'Create `contact.html`, stage it and commit it on this branch.',
        hints: ['Type `echo "<h1>Contact us</h1>" > contact.html`.', 'Then `git add contact.html` and `git commit -m "Add contact page"`.'],
        check: (s) => !s.detached && s.head !== 'main' && !!s.branches[s.head] && s.branches[s.head] !== s.branches.main && isAncestor(s, s.branches.main, s.branches[s.head]),
        success: 'Your branch is one commit ahead of `main`. `main` has not moved.',
      },
      {
        id: 'fast-forward',
        title: 'Fast-forward main',
        instruction: 'Switch back to `main` and merge your branch. `main` has no new commits, so watch what kind of merge happens.',
        hints: ['Type `git switch main`.', 'Then `git merge add-contact` (use your branch name).'],
        check: (s) => s.reflog.some((e) => /^merge .*: Fast-forward$/.test(e.msg)),
        success: 'Git moved the `main` label forward. No merge commit was needed.',
      },
      {
        id: 'diverge',
        title: 'Make the histories diverge',
        instruction:
          'Create a second branch and commit `footer.html` on it. Then switch to `main` and commit a change to `index.html`. Both branches now have commits the other lacks.',
        hints: [
          '`git switch -c add-footer`, then `echo "<footer>See you soon</footer>" > footer.html`, `git add footer.html`, `git commit -m "Add footer"`.',
          '`git switch main`, then `echo "<p>Boat trips on Sundays.</p>" >> index.html`, `git commit -am "Mention boat trips"`.',
        ],
        check: (s) =>
          !!s.branches.main &&
          Object.entries(s.branches).some(([n, id]) => n !== 'main' && !isAncestor(s, id, s.branches.main) && !isAncestor(s, s.branches.main, id)),
        success: 'The graph now forks: two lines of work share a common ancestor.',
      },
      {
        id: 'merge-commit',
        title: 'Merge the diverged branch',
        instruction: 'On `main`, merge the footer branch. This time Git needs a merge commit with two parents.',
        hints: ['Make sure you are on main: `git switch main`.', 'Type `git merge add-footer`.'],
        check: (s) => onMain(s) && (headCommit(s)?.parents.length ?? 0) > 1,
        success: 'Git created a merge commit. The graph joins the two lines again.',
      },
      {
        id: 'graph',
        title: 'Read the graph',
        instruction: 'Print the history with its branch structure.',
        hints: ['Type `git log --oneline --graph --all`.'],
        check: (_s, ran) => ranAny(ran, 'git log'),
        success: 'Compare the straight fast-forward section with the fork and merge above it.',
      },
    ],
    wrapUp: 'A fast-forward only moves a label. Diverged histories need a merge commit. Use `git merge --no-ff` when you want a merge commit even if a fast-forward is possible.',
  },
  {
    id: 'lab-merge-conflict',
    unitId: 'u4-branching',
    title: 'Resolving a merge conflict',
    summary: 'Two branches changed the same line. Resolve the conflict markers, stage the file and finish the merge.',
    lessonIds: ['l-conflicts'],
    fixture: () => {
      let s = script(createRepo({ folder: 'greeting-app', files: { 'greeting.txt': 'Welcome to the app\nHave a nice day\n' } }), [
        'git init',
        'git add greeting.txt',
        'git commit -m "Add greeting"',
        'git switch -c update-greeting',
      ]);
      s = scriptWrite(s, { 'greeting.txt': 'Welcome back, explorer!\nHave a nice day\n' });
      s = script(s, ['git commit -am "Make greeting friendlier"', 'git switch main']);
      s = scriptWrite(s, { 'greeting.txt': 'Hello and welcome\nHave a nice day\n' });
      return script(s, ['git commit -am "Use a shorter greeting"']);
    },
    steps: [
      {
        id: 'merge',
        title: 'Start the merge',
        instruction: 'You are on `main`. Merge the `update-greeting` branch.',
        hints: ['Type `git merge update-greeting`.'],
        check: (s) => !!s.merge?.conflicts.includes('greeting.txt'),
        success: 'Git paused the merge. Both branches changed the first line, so it needs your decision.',
      },
      {
        id: 'status',
        title: 'List the conflicted files',
        instruction: 'Find out which files need attention.',
        hints: ['Type `git status`. Look under "Unmerged paths".'],
        check: (s, ran) => !!s.merge && ranAny(ran, 'git status'),
        success: '`greeting.txt` is listed as "both modified".',
      },
      {
        id: 'resolve',
        title: 'Resolve the markers',
        instruction:
          'Open `greeting.txt` with **Edit**. Keep the text you want and delete all three marker lines: `<<<<<<< HEAD`, `=======` and `>>>>>>> update-greeting`. Then save.',
        hints: [
          'The part above `=======` is your current branch (main). The part below is the incoming branch.',
          'A valid result is two lines: `Welcome back, explorer!` and `Have a nice day`.',
        ],
        check: (s) => (!!s.merge && s.workdir['greeting.txt'] !== undefined && !hasConflictMarkers(s.workdir['greeting.txt']) && s.workdir['greeting.txt'].trim() !== '') || (headCommit(s)?.parents.length ?? 0) > 1,
        success: 'No markers remain. Git still needs you to mark the file as resolved.',
      },
      {
        id: 'stage',
        title: 'Mark it resolved',
        instruction: 'Stage the resolved file.',
        hints: ['Type `git add greeting.txt`.'],
        check: (s) => (!!s.merge && s.merge.conflicts.length === 0) || (headCommit(s)?.parents.length ?? 0) > 1,
        success: 'Git now reports "All conflicts fixed but you are still merging".',
      },
      {
        id: 'commit',
        title: 'Complete the merge',
        instruction: 'Create the merge commit. The message is already prepared.',
        hints: ['Type `git commit`. The sandbox uses the prepared message instead of opening an editor.'],
        check: (s) => (headCommit(s)?.parents.length ?? 0) > 1 && !hasConflictMarkers(headTree(s)['greeting.txt']),
        success: 'The merge is complete. The graph shows a merge commit with two parents.',
      },
    ],
    wrapUp: 'Conflicts are normal. Read both sides, choose the final text, delete the markers, `git add`, then `git commit`. Changed your mind mid-way? `git merge --abort` returns to the state before the merge.',
  },
  {
    id: 'lab-remote',
    unitId: 'u5-remotes',
    title: 'Remote collaboration',
    summary: 'Work against a fictional origin: get a push rejected, fetch, inspect incoming work, integrate it and push.',
    lessonIds: ['l-remotes', 'l-fetch-pull-push', 'l-pull-requests'],
    fixture: () => {
      let s = script(
        createRepo({
          folder: 'team-notes',
          files: { 'README.md': '# Team Notes\n', 'schedule.md': '# Schedule\n\n- Monday: planning\n', 'todo.md': '# To do\n\n- Book the meeting room\n' },
        }),
        ['git init', 'git add .', 'git commit -m "Start team notes"', `git remote add origin ${TEAM_URL}`, 'git push -u origin main'],
      );
      s = teammatePush(s, {
        remote: 'origin',
        branch: 'main',
        files: { 'schedule.md': '# Schedule\n\n- Monday: planning\n- Thursday: demo\n' },
        message: 'Add Thursday demo to schedule',
        author: ALEX,
      });
      return s;
    },
    steps: [
      {
        id: 'remote',
        title: 'Look at the remote',
        instruction: 'This project was cloned from a fictional server. List the remote and its URL.',
        hints: ['Type `git remote -v`.'],
        check: (_s, ran) => ranAny(ran, 'git remote -v'),
        success: '`origin` points at the team server. Nothing in this lab leaves your browser.',
      },
      {
        id: 'local-commit',
        title: 'Commit locally',
        instruction: 'Add an item to `todo.md` and commit it.',
        hints: ['Type `echo "- Order coffee" >> todo.md`.', 'Then `git commit -am "Add coffee to the to-do list"`.'],
        check: (s) => !!s.tracking['origin/main'] && s.branches.main !== s.tracking['origin/main'] && isAncestor(s, s.tracking['origin/main'], s.branches.main),
        success: 'Your `main` is one commit ahead of `origin/main`, as far as your clone knows.',
      },
      {
        id: 'push-rejected',
        title: 'Try to push',
        instruction: 'Upload your commit.',
        hints: ['Type `git push`.'],
        check: (_s, ran) => ranAny(ran, 'git push:rejected'),
        success: 'Rejected: a teammate pushed first, and the server will not overwrite their work.',
      },
      {
        id: 'fetch',
        title: 'Fetch without merging',
        instruction: 'Download what is new on the server without changing your files.',
        hints: ['Type `git fetch`.'],
        check: (s) => s.tracking['origin/main'] === s.remotes.origin?.branches.main,
        success: '`origin/main` moved. Your `main` and your files did not.',
      },
      {
        id: 'inspect',
        title: 'Inspect the incoming changes',
        instruction: 'Look at the commits that `origin/main` has and your `main` lacks.',
        hints: ['`main..origin/main` means "in origin/main but not in main".', 'Type `git log main..origin/main`, or `git diff main origin/main`.'],
        check: (_s, ran) => ranAny(ran, 'git log', 'git diff', 'git show'),
        success: 'Alex added a Thursday demo to `schedule.md`. It does not touch your file.',
      },
      {
        id: 'integrate',
        title: 'Integrate their work',
        instruction: 'Bring the fetched commit into your `main`.',
        hints: ['You already fetched, so `git merge origin/main` is enough.', '`git pull` also works: it fetches again, then merges.'],
        check: (s) => !!s.tracking['origin/main'] && !!s.branches.main && isAncestor(s, s.tracking['origin/main'], s.branches.main),
        success: 'Your `main` now contains both your commit and Alex’s.',
      },
      {
        id: 'push',
        title: 'Push again',
        instruction: 'Upload your branch now that it includes the server’s commits.',
        hints: ['Type `git push`.'],
        check: (s) => s.remotes.origin?.branches.main === s.branches.main,
        success: 'Accepted. The server, `origin/main` and your `main` all point at the same commit.',
      },
    ],
    wrapUp:
      'On a team you would usually push a feature branch instead of `main`, then open a pull request on the hosting site. Teammates review it there, and merging the pull request updates `main` on the server. You then `git pull` to bring that result home.',
  },
  {
    id: 'lab-undo',
    unitId: 'u6-undo',
    title: 'Undo and recovery',
    summary: 'Discard an edit, drop and recover a local commit through the reflog, and safely revert a shared commit.',
    lessonIds: ['l-restore', 'l-reset', 'l-revert', 'l-reflog'],
    fixture: () => {
      let s = script(
        createRepo({
          folder: 'bakery-site',
          files: { 'index.html': '<h1>Corner Bakery</h1>\n<p>Fresh bread every morning.</p>\n', 'style.css': 'h1 { color: brown; }\n' },
        }),
        ['git init', 'git add .', 'git commit -m "Add homepage"'],
      );
      s = scriptWrite(s, { 'style.css': 'h1 { color: limegreen; }\n' });
      s = script(s, ['git commit -am "Change heading color to lime green"', `git remote add origin ${BAKERY_URL}`, 'git push -u origin main']);
      s = scriptWrite(s, { 'pricing.html': '<h2>Prices</h2>\n<p>Sourdough loaf: 6.50</p>\n' });
      s = script(s, ['git add pricing.html', 'git commit -m "Add draft pricing page"']);
      return scriptWrite(s, { 'index.html': '<h1>Corner Bakery</h1>\n<p>asdfjkl;</p>\n' });
    },
    steps: [
      {
        id: 'restore',
        title: 'Discard an accidental edit',
        instruction: 'Someone typed nonsense into `index.html`. The edit is not staged. Throw it away.',
        hints: ['`git restore <file>` copies the staged version back over the working tree.', 'Type `git restore index.html`. The discarded text cannot be recovered.'],
        check: (s) => s.workdir['index.html'] === s.index['index.html'],
        success: '`index.html` matches the last commit again. Discarded edits never reach the reflog.',
      },
      {
        id: 'reset',
        title: 'Drop the local draft commit',
        instruction:
          'The "Add draft pricing page" commit was never pushed. Remove it from `main` with a hard reset to see what happens. Check the graph afterwards.',
        hints: ['`HEAD~1` means "one commit before HEAD".', 'Type `git reset --hard HEAD~1`.'],
        check: (s) => s.branches.main === findCommit(s, 'Change heading color to lime green')?.id,
        success: 'The draft commit vanished from the graph and `pricing.html` is gone. It is not lost yet.',
      },
      {
        id: 'reflog',
        title: 'Recover it from the reflog',
        instruction: 'Find where HEAD was before the reset and move `main` back there.',
        hints: ['Type `git reflog` and find the line "commit: Add draft pricing page".', 'Type `git reset --hard HEAD@{1}`, or use the commit ID from the reflog.'],
        check: (s) => {
          const draft = findCommit(s, 'Add draft pricing page');
          return !!draft && !!s.branches.main && isAncestor(s, draft.id, s.branches.main);
        },
        success: 'The draft commit is back, with `pricing.html`. The reflog remembered it.',
      },
      {
        id: 'revert',
        title: 'Revert the shared commit',
        instruction:
          'The lime-green heading was already pushed, so teammates may have it. Undo it with a new commit instead of rewriting history.',
        hints: [
          'Find its ID in the graph or with `git log --oneline`.',
          'Type `git revert <id>`, using the ID of "Change heading color to lime green".',
        ],
        check: (s) => {
          const c = headCommit(s);
          return !!c && c.message.startsWith('Revert "Change heading color to lime green"') && headTree(s)['style.css'] === 'h1 { color: brown; }\n';
        },
        success: 'A new commit cancels the change. The original commit stays in history, so nobody’s copy breaks.',
      },
      {
        id: 'push',
        title: 'Share the fix',
        instruction: 'Push `main`. The revert is an ordinary new commit, so the push is a fast-forward.',
        hints: ['Type `git push`.'],
        check: (s) => s.remotes.origin?.branches.main === s.branches.main,
        success: 'Accepted without force. Reverts are safe on shared branches.',
      },
    ],
    wrapUp:
      'Work from least to most destructive: restore for unstaged edits, reset only for commits that never left your machine, revert for anything shared, and the reflog when a reset went too far.',
  },
];

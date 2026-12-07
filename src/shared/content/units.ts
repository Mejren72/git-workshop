import type { Unit } from './types.ts';

export const UNITS: Unit[] = [
  { id: 'u1-basics', number: 1, title: 'Git basics and setup', summary: 'What Git is, how it differs from GitHub, and the three areas your work moves through.', labIds: [] },
  { id: 'u2-first-project', number: 2, title: 'Your first project', summary: 'Initialize a repository, check its status, stage, commit and read the history.', labIds: ['lab-first-commit'] },
  { id: 'u3-everyday', number: 3, title: 'Everyday Git', summary: 'The edit, stage, commit loop with status, diff and log.', labIds: ['lab-staging-diffs'] },
  { id: 'u4-branching', number: 4, title: 'Branching, merging and conflicts', summary: 'Branches, fast-forward and three-way merges, and resolving conflicts.', labIds: ['lab-branch-merge', 'lab-merge-conflict'] },
  { id: 'u5-remotes', number: 5, title: 'Remotes and collaboration', summary: 'Clone, fetch, pull, push and the pull request workflow.', labIds: ['lab-remote'] },
  { id: 'u6-undo', number: 6, title: 'Undo and recovery', summary: 'Restore, reset, revert and the reflog, and what each one changes.', labIds: ['lab-undo'] },
  { id: 'u7-habits', number: 7, title: 'Practical habits', summary: 'Stash, tags, .gitignore, commit messages, troubleshooting and the cheat sheet.', labIds: [] },
  { id: 'u8-advanced', number: 8, title: 'Advanced elective', summary: 'Rebase, interactive rebase, cherry-pick, bisect and the fork workflow.', elective: true, labIds: [] },
];

import type { DiagnosticQuestion } from './types.ts';

// The recommended starting unit is the unit of the first question answered incorrectly.
export const DIAGNOSTIC: DiagnosticQuestion[] = [
  {
    id: 'd-basics',
    unitId: 'u1-basics',
    prompt: 'What is the difference between Git and GitHub?',
    choices: [
      { id: 'a', text: 'Git tracks history on your computer; GitHub hosts repositories online', correct: true, why: 'Right: Git is the tool, GitHub a hosting site.' },
      { id: 'b', text: 'They are the same thing', why: 'Unit 1 explains how they differ.' },
      { id: 'c', text: 'I am not sure yet', why: 'Unit 1 is the right place to start.' },
    ],
  },
  {
    id: 'd-commit',
    unitId: 'u2-first-project',
    prompt: 'Which commands save a new file in the history?',
    choices: [
      { id: 'a', text: 'git add <file>, then git commit -m "message"', correct: true, why: 'Right: stage, then commit.' },
      { id: 'b', text: 'git commit -m "message" on its own', why: 'A new file must be staged first. Unit 2 walks through it.' },
      { id: 'c', text: 'git push', why: 'Push uploads commits; it does not create them. Unit 2 covers committing.' },
    ],
  },
  {
    id: 'd-staged',
    unitId: 'u3-everyday',
    prompt: 'What does git diff --staged show?',
    choices: [
      { id: 'a', text: 'What will go into the next commit', correct: true, why: 'Right: staging area compared with the last commit.' },
      { id: 'b', text: 'Changes you have not staged', why: 'That is plain git diff. Unit 3 compares the two.' },
      { id: 'c', text: 'Commits not yet pushed', why: 'That is git log origin/main..main. Unit 3 covers diffs.' },
    ],
  },
  {
    id: 'd-merge',
    unitId: 'u4-branching',
    prompt: 'You merge a branch and both sides changed the same line. What happens?',
    choices: [
      { id: 'a', text: 'Git pauses with conflict markers for you to resolve', correct: true, why: 'Right: you edit, git add, then commit.' },
      { id: 'b', text: 'Git keeps the newest change automatically', why: 'Git never guesses here. Unit 4 shows how to resolve it.' },
      { id: 'c', text: 'The merge is refused and nothing changes', why: 'Git starts the merge and asks you. Unit 4 practises this.' },
    ],
  },
  {
    id: 'd-fetch',
    unitId: 'u5-remotes',
    prompt: 'What is the difference between git fetch and git pull?',
    choices: [
      { id: 'a', text: 'fetch only downloads; pull downloads and merges', correct: true, why: 'Right.' },
      { id: 'b', text: 'fetch uploads; pull downloads', why: 'Both download. Unit 5 explains the difference.' },
      { id: 'c', text: 'They are identical', why: 'pull also merges. Unit 5 practises both.' },
    ],
  },
  {
    id: 'd-undo',
    unitId: 'u6-undo',
    prompt: 'A bad commit is already pushed to a shared branch. What is the safe way to undo it?',
    choices: [
      { id: 'a', text: 'git revert <commit>', correct: true, why: 'Right: it adds a new commit and rewrites nothing.' },
      { id: 'b', text: 'git reset --hard HEAD~1 and force-push', why: 'That rewrites shared history. Unit 6 explains why to avoid it.' },
      { id: 'c', text: 'Delete the repository and clone again', why: 'Unnecessary and risky. Unit 6 covers safe undo.' },
    ],
  },
  {
    id: 'd-habits',
    unitId: 'u7-habits',
    prompt: 'You need to switch branches but have half-finished edits. What do you use?',
    choices: [
      { id: 'a', text: 'git stash, then git stash pop later', correct: true, why: 'Right.' },
      { id: 'b', text: 'git reset --hard', why: 'That throws the edits away. Unit 7 covers stash.' },
      { id: 'c', text: 'git tag', why: 'Tags label commits. Unit 7 covers stash.' },
    ],
  },
];

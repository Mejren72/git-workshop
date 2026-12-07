# Coverage map: guide to curriculum

Source: `content/source/The Complete Guide to Using Git.md`. This is a copy; the original on the Desktop was not changed.
Every guide section maps to at least one lesson, lab, reference entry or elective.
`validateCurriculum()` checks this automatically at test time and at server startup, so a section can never silently drop out.

| Guide section | Lessons | Labs | Other |
|---|---|---|---|
| §1 Introduction | l-what-is-git | | Diagnostic d-basics |
| §2 Installing and Setting Up Git (install, config, SSH key) | l-install-config | | SSH covered as reading only. The sandbox has no network. |
| §3 Core Concepts | l-three-areas | | Inspector shows working tree / staging area / HEAD in every lab |
| §4 Your First Project (steps 1–10) | l-init-status, l-stage-commit, l-first-history | lab-first-commit | Step 9 (branch) → l-branches. Step 10 (GitHub) → l-remotes. |
| §5 Everyday Commands | l-stage-commit, l-daily-loop, l-diff-staged | lab-first-commit, lab-staging-diffs | Cheat sheet "Everyday" category |
| §6 Branching and Merging | l-branches, l-merge-types | lab-branch-merge | |
| §7 Working with Remotes (fetch vs pull, rejected push) | l-remotes, l-fetch-pull-push | lab-remote | Error entry: rejected push |
| §8 Resolving Merge Conflicts | l-conflicts | lab-merge-conflict | Error entry: CONFLICT (content) |
| §9 Undoing Things Safely, reflog | l-restore, l-reset, l-revert, l-reflog | lab-undo | |
| §10 Inspecting History | l-inspect-history | Graph and inspector in every lab | |
| §11 Stash and Tags | l-stash, l-tags | Practised in lab-staging-diffs sandbox | |
| §12 Pull Requests | l-pull-requests | lab-remote (push of a feature branch) | Pull requests are hosting-site features, so this is taught without a fake web UI. |
| §13 .gitignore and Best Practices | l-gitignore, l-commit-messages | | |
| §14 Troubleshooting | l-troubleshooting, l-reflog | lab-undo | 14 error entries in the cheat sheet |
| §15 Command Cheat Sheet | | | Searchable cheat sheet (56 entries: 42 commands, 14 errors), each linked to a lesson |
| Appendix: Rebase | l-rebase (elective) | | Unit 8 |
| Appendix: Interactive rebase | l-rebase (elective) | | |
| Appendix: Cherry-pick | l-cherry-pick (elective) | Practised in lab-branch-merge sandbox | |
| Appendix: Bisect | l-bisect (elective) | | |
| Appendix: Fork workflow | l-fork-workflow (elective) | Practised in lab-remote sandbox (`git remote add upstream`) | |
| Appendix: Branching strategies at a glance | l-fork-workflow (elective) | | |

## Corrections and additions to the guide

These items correct or extend the source guide. Each was verified against Git 2.56.1 while building the workshop, or is cited from Git's documented defaults. The lessons teach the corrected behaviour.

| No. | Guide topic | Issue | What the workshop teaches |
|---|---|---|---|
| 1 | §9 reflog retention | The guide gives a single expiry period. | Reachable reflog entries expire after 90 days (`gc.reflogExpire`). Unreachable entries expire after 30 days (`gc.reflogExpireUnreachable`). Recovery of a dropped commit is therefore time-limited. |
| 2 | §7 fetch vs pull | The guide implies `git pull` always merges. | When local and remote branches have diverged and `pull.rebase` is unset, current Git stops with "fatal: Need to specify how to reconcile divergent branches." Git for Windows sets `pull.rebase=false` in its system config, so Windows users often never see this. The workshop teaches `git config --global pull.rebase false` (merge) or `true` (rebase) as an explicit choice. |
| 3 | §8 conflicts | `git checkout --ours/--theirs` is shown as resolving the file. | The command only rewrites the working-tree file. The file stays unmerged (`UU`) until `git add`. |
| 4 | Appendix rebase | Not mentioned. | During a rebase, "ours" is the branch being rebased onto and "theirs" is your own commit. This is the reverse of a merge. |
| 5 | §14 "Committed to the wrong branch" | The order of steps can lose work. | Safe sequence: `git branch right-branch`, then `git reset --hard origin/main`, then `git switch right-branch`. `--hard` discards uncommitted edits, so commit or stash them first. |
| 6 | §8 conflicts | Not mentioned. | Git lets you stage a file that still contains conflict markers. Search for `<<<<<<<` before `git add`. The sandbox shows a warning. |
| 7 | §9 revert | Implied to always apply cleanly. | Reverting a commit whose lines were later edited nearby conflicts, just like a merge. The Undo lab uses a revert that applies cleanly. The simulator test suite checks the conflicting case. |
| 8 | §2 SSH | Addition. | The sandbox uses fictitious HTTPS remotes (`git.example.test`). No keys or network access are involved. |

## Simulator limits

The practice terminal is a deterministic simulation. Learner input is never passed to a shell, real Git, Docker or the network.
These commands are taught as reading only and return an explanatory message in the sandbox:

- `git add -p`, `git rebase` (including `-i`), `git bisect`, `git blame`, `git clone`, `git mergetool`, `git filter-repo`.
- `git log --since`, `git log -S` and `git shortlog`.
- Pipes, `;`, `&&` and `$(...)`.

Other limits:

- Merges use one changed region per side. Two edits on the same or adjacent lines conflict, as in real Git. Several separate regions in one file conflict more often than real Git would. This is marked `ponytail:` in `src/shared/sim/diff.ts`.
- Only one in-progress operation (merge, revert or cherry-pick) at a time.
- A sandbox holds at most 40 files of 8,000 bytes each.

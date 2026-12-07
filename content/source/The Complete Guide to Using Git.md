# The Complete Guide to Using Git

Dec 7, 2026 · @Mejren

## 1. Introduction

Git is a free, open-source version control system that records every change to your files, so you can review history, undo mistakes and work with others without overwriting each other's work.

**New to Git? Think of it as a save-game system for your files.** Each time you reach a good point, you save a snapshot with a note. Later you can look back at any snapshot, return to it, or compare it with today's version. You do not need any programming experience, only the ability to open a terminal and type short commands.

**Git vs GitHub.** Git is the tool that runs on your computer. GitHub, GitLab and Bitbucket are websites that host Git repositories so teams can share them. You can use Git alone, with no website at all.

**What Git gives you:**

- A full history of every change, with who made it, when and why
- Cheap branches, so you can try ideas without risking working code
- Safe collaboration: many people edit the same project and merge their work
- A backup: every clone is a complete copy of the project history

**How to use this guide.** Read sections 1 to 5 in order. Section 4 is a hands-on project: type the commands as you go and you will have used Git for real. Sections 6 to 9 add branches, GitHub, conflicts and undoing mistakes. Sections 10 to 14 are useful extras and fixes, and section 15 is a one-page cheat sheet. Rarely needed, more advanced tools (rebase, cherry-pick, bisect, forks) are collected in the appendix at the end, so you can ignore them until you are comfortable. Every command is in a code block you can copy.

## 2. Installing and Setting Up Git

### Install

| System | Command or source |
| --- | --- |
| Windows | Download Git for Windows from git-scm.com, or run `winget install --id Git.Git` |
| macOS | `brew install git`, or run `git --version` and accept the Xcode tools prompt |
| Debian / Ubuntu | `sudo apt install git` |
| Fedora | `sudo dnf install git` |

Check it worked:

```bash
git --version
```

### First-time configuration

Set your identity once. Git stamps it on every commit you make.

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

Useful extras:

```bash
git config --global init.defaultBranch main     # name new branches main
git config --global core.editor "code --wait"   # use VS Code for commit messages
git config --global pull.rebase false           # pull = fetch + merge (default behaviour)
git config --global color.ui auto               # coloured output
```

List your settings with `git config --list`. Settings live in three levels: `--system` (all users), `--global` (your user, stored in `~/.gitconfig`) and `--local` (one repository, stored in `.git/config`). The most specific level wins.

### Optional: SSH key for GitHub

An SSH key lets you push and pull without typing a password.

```bash
ssh-keygen -t ed25519 -C "you@example.com"
```

Press Enter to accept the default location, and set a passphrase if you like. Then copy the contents of `~/.ssh/id_ed25519.pub`, open GitHub, go to Settings, then SSH and GPG keys, then New SSH key, and paste it. Test it with:

```bash
ssh -T git@github.com
```

## 3. Core Concepts

Git moves your work through three local areas, then out to a remote copy. Understanding this flow explains most Git commands.

```text
Working tree  --git add-->  Staging area  --git commit-->  Local repository  --git push-->  Remote
 (your files)               (next snapshot)                  (full history)                 (GitHub etc.)
      <--------------------------- git restore / git checkout ----------------------------
                                 <-------------------- git fetch / git pull --------------
```

| Term | Meaning |
| --- | --- |
| Repository (repo) | A project folder plus its hidden `.git` directory, which stores the full history |
| Working tree | The files you see and edit on disk |
| Staging area (index) | A holding area where you choose exactly which changes go into the next commit |
| Commit | A permanent snapshot of the staged changes, with a message, author, time and a unique ID (a SHA hash such as `a1b2c3d`) |
| Branch | A movable label pointing at a commit. Making a branch costs almost nothing |
| HEAD | A pointer to your current position, normally the tip of the branch you have checked out |
| Remote | Another copy of the repo, usually on a server. The default remote is named `origin` |
| Tag | A fixed label on a commit, typically a release such as `v1.0.0` |

**Every file is in one of four states:** untracked (Git does not know it yet), unmodified (matches the last commit), modified (changed but not staged) or staged (queued for the next commit).

## 4. Your First Project, Step by Step

In about 20 minutes you will create a small project, save snapshots, try a branch, and put the project on GitHub. Type each command yourself. After every step, the line starting with "You should see" tells you what success looks like.

### Step 1: Open a terminal

A terminal is a window where you type commands. On Windows, open **Git Bash** (installed with Git). On macOS, open **Terminal**. On Linux, open your terminal app. Lines starting with `#` in the code below are notes for you: you do not type them.

### Step 2: Create a project folder

```bash
mkdir git-practice      # make a new folder
cd git-practice         # move into it
```

You should see: your prompt now ends with `git-practice`.

### Step 3: Turn the folder into a Git repository

```bash
git init
```

You should see: `Initialized empty Git repository`. Git created a hidden `.git` folder where it keeps your history. Never edit that folder by hand.

### Step 4: Create a file and check the status

```bash
echo "My first Git project" > notes.txt
git status
```

You should see: `notes.txt` listed in red under "Untracked files". Git sees the file but is not tracking it yet. Get used to running `git status`: it is the command that tells you what is going on.

### Step 5: Stage the file

```bash
git add notes.txt
git status
```

You should see: `notes.txt` now in green under "Changes to be committed". Staging means "include this in my next snapshot".

### Step 6: Make your first commit

```bash
git commit -m "Add notes file"
```

You should see: a line such as `1 file changed, 1 insertion(+)`. You saved your first snapshot. The text in quotes is the message that describes it. If Git says "Please tell me who you are", go back to section 2 and set your name and email.

### Step 7: Change the file and commit again

```bash
echo "Learning how to save snapshots" >> notes.txt
git diff                 # shows the line you added
git add notes.txt
git commit -m "Add a second line to notes"
```

The `>>` adds a line to the end of the file, while `>` would replace everything. Press `q` to leave the `git diff` screen if it does not return to the prompt.

### Step 8: Look at your history

```bash
git log --oneline
```

You should see: two lines, newest first, each with a short ID and your message. Those are your two snapshots.

### Step 9: Try a branch without risk

A branch lets you experiment while your main work stays safe.

```bash
git switch -c experiment                   # create and move to a new branch
echo "An experimental idea" >> notes.txt
git add notes.txt
git commit -m "Try an experimental idea"
cat notes.txt                              # shows all three lines
git switch main                            # go back to the main branch
cat notes.txt                              # the experimental line is gone
```

If `git switch main` says the branch does not exist, your default branch may be called `master`: use that name instead. Your experiment is not lost, it is waiting on the `experiment` branch. Happy with it? Bring it in:

```bash
git merge experiment
git log --oneline
```

You should see: three commits, and `notes.txt` on `main` now includes the experimental line.

### Step 10: Put the project on GitHub

1. Create a free account at github.com and sign in.
2. Click **New repository**. Name it `git-practice`. Leave "Add a README" **unticked**, then click **Create repository**.
3. Copy the repository address that GitHub shows (the HTTPS one is easiest for beginners).
4. Back in the terminal, connect and upload:

```bash
git remote add origin https://github.com/YOUR-USERNAME/git-practice.git
git branch -M main
git push -u origin main
```

GitHub may ask you to sign in the first time. Refresh the repository page: you should see `notes.txt` and your three commits. Your project is now backed up online.

### What you just learned

| You did | Command |
| --- | --- |
| Created a repository | `git init` |
| Checked what changed | `git status`, `git diff` |
| Saved snapshots | `git add`, then `git commit` |
| Viewed history | `git log --oneline` |
| Worked on a branch and merged it | `git switch -c`, `git merge` |
| Uploaded to GitHub | `git remote add`, `git push` |

These commands cover most everyday use. The rest of this guide explains each one in more detail and shows what to do when something goes wrong.

## 5. Everyday Commands

The daily loop is: change files, check status, stage, commit. Section 4 walks you through a first project; this section is the reference you will come back to.

### Start a repository

```bash
mkdir my-project && cd my-project
git init                      # create a new repo here
```

To copy an existing project instead:

```bash
git clone https://github.com/user/repo.git
git clone git@github.com:user/repo.git my-folder   # SSH, custom folder name
```

### Make your first commit

```bash
echo "# My Project" > README.md
git status                    # README.md shows as untracked
git add README.md             # stage it
git commit -m "Add README"    # save the snapshot
```

### The commands you will use every day

| Command | What it does |
| --- | --- |
| `git status` | Shows which files are modified, staged or untracked. Run it often |
| `git add <file>` | Stages one file |
| `git add .` | Stages all changes in the current folder |
| `git add -p` | Stages changes piece by piece, so you review each chunk |
| `git commit -m "message"` | Commits the staged changes |
| `git commit -am "message"` | Stages all modified tracked files and commits (does not include new files) |
| `git diff` | Shows unstaged changes |
| `git diff --staged` | Shows what will go into the next commit |
| `git log` | Shows commit history |
| `git log --oneline` | Shows one line per commit |
| `git rm <file>` | Deletes a file and stages the deletion |
| `git mv old new` | Renames or moves a file and stages it |

### A typical cycle

```bash
# edit some files...
git status
git diff                      # review what changed
git add src/app.py tests/test_app.py
git diff --staged             # double-check the commit contents
git commit -m "Validate email addresses on signup"
```

**Tip:** commit small and often. Each commit should be one logical change that you can describe in a single sentence.

## 6. Branching and Merging

A branch is an independent line of work. Use one branch per feature or fix, and keep `main` stable.

### Create, switch and list

```bash
git branch                    # list local branches (* marks the current one)
git branch feature-login      # create a branch
git switch feature-login      # move to it
git switch -c feature-login   # create and switch in one step
git branch -a                 # include remote branches
```

`git checkout` does the same job as `git switch` (and more), and you will see it in older tutorials. `switch` and `restore` are the clearer modern commands.

### Merge a branch back

```bash
git switch main
git merge feature-login
```

Git merges in one of two ways:

| Type | When it happens | Result |
| --- | --- | --- |
| Fast-forward | `main` has no new commits since you branched | Git just moves the `main` label forward. No merge commit |
| Three-way merge | Both branches have new commits | Git creates a merge commit with two parents |

Force a merge commit even when a fast-forward is possible with `git merge --no-ff feature-login`. This keeps the feature visible in history.

### Clean up

```bash
git branch -d feature-login   # delete a merged branch (safe)
git branch -D feature-login   # force delete, even if unmerged
git branch -m new-name        # rename the current branch
```

If the merge hits a conflict, see section 8.

## 7. Working with Remotes

A remote is a copy of your repository hosted elsewhere, such as GitHub. Your local repo and the remote only sync when you ask.

### Connect a local repo to GitHub

1. Create an empty repository on GitHub (no README, so histories do not clash).
2. Link it and push:

```bash
git remote add origin git@github.com:user/my-project.git
git branch -M main
git push -u origin main       # -u remembers origin/main as the default for this branch
```

After that first push, plain `git push` and `git pull` work on this branch.

### Remote commands

| Command | What it does |
| --- | --- |
| `git remote -v` | Lists remotes and their URLs |
| `git remote add <name> <url>` | Adds a remote |
| `git fetch` | Downloads new commits from the remote but does not change your files |
| `git pull` | Fetches, then merges into your current branch |
| `git push` | Uploads your local commits to the remote |
| `git push -u origin <branch>` | Pushes a new branch and sets it to track the remote one |
| `git push origin --delete <branch>` | Deletes a remote branch |

### Fetch vs pull

`git fetch` is the safe, look-first option: it updates your view of the remote (`origin/main`) without touching your work. Compare with `git log main..origin/main`, then merge when ready. `git pull` does both steps at once. If you prefer a linear history, use `git pull --rebase`.

### If your push is rejected

A rejection such as `! [rejected] main -> main (fetch first)` means the remote has commits you do not have. Run `git pull`, resolve any conflicts, then push again. Avoid `git push --force` on shared branches. If you must, use `git push --force-with-lease`, which refuses to overwrite work you have not seen.

## 8. Resolving Merge Conflicts

A conflict happens when two branches change the same lines, or one edits a file the other deleted. Git cannot choose, so it pauses the merge and asks you.

1. **Start the merge and see the conflict.**

```bash
git merge feature-login
# CONFLICT (content): Merge conflict in app.py
# Automatic merge failed; fix conflicts and then commit the result.
```

2. **List the conflicted files.** They appear under "Unmerged paths":

```bash
git status
```

3. **Open each file and find the markers.**

```text
<<<<<<< HEAD
print("Hello from main")
=======
print("Hello from feature")
>>>>>>> feature-login
```

The part above `=======` is your current branch. The part below is the incoming branch.

4. **Edit the file** to the final text you want, and delete all three marker lines. You can keep one side, the other, or a blend.
5. **Stage and finish.**

```bash
git add app.py
git commit                    # the merge message is pre-filled; save and close
```

**Changed your mind?** Abort and return to the state before the merge with `git merge --abort`.

**Shortcuts:** `git checkout --ours <file>` keeps your side and `git checkout --theirs <file>` keeps the incoming side. To use a visual tool, run `git mergetool`. VS Code and most IDEs also show conflicts with one-click "accept current / incoming / both" buttons.

**Reduce conflicts:** pull often, keep branches short-lived, and avoid reformatting whole files in unrelated commits.

## 9. Undoing Things Safely

The right undo depends on where the change is. Work from the least to the most destructive option.

| Situation | Command | Safe on shared history? |
| --- | --- | --- |
| Discard edits to a file you have not staged | `git restore <file>` | Yes, but the edits are lost for good |
| Unstage a file but keep the edits | `git restore --staged <file>` | Yes |
| Fix the last commit message or add a forgotten file | `git commit --amend` | Only if not yet pushed |
| Undo a commit but keep the changes staged | `git reset --soft HEAD~1` | Only if not yet pushed |
| Undo a commit and keep the changes unstaged | `git reset HEAD~1` (same as `--mixed`) | Only if not yet pushed |
| Undo a commit and throw the changes away | `git reset --hard HEAD~1` | Only if not yet pushed. Destructive |
| Undo a commit that is already shared | `git revert <commit>` | Yes. Adds a new commit that cancels the old one |

### Examples

```bash
git restore index.html                 # throw away unstaged edits
git restore --staged index.html        # unstage
git commit --amend -m "Better message" # rewrite the last commit
git revert a1b2c3d                     # safely undo a pushed commit
```

### The safety net: reflog

Git records every move of HEAD for about 90 days by default. If you reset too far or delete a branch by mistake, you can usually get it back:

```bash
git reflog                    # list where HEAD has been
git reset --hard HEAD@{2}     # return to that point
```

**Rule of thumb:** `reset` and `amend` rewrite history, so use them only on commits that exist just on your machine. For anything already pushed, use `revert`. Before any `--hard` command, run `git status` and `git stash` if you have work you want to keep.

## 10. Inspecting History

### Reading the log

```bash
git log                                  # full history, newest first
git log --oneline --graph --decorate --all   # compact branch graph
git log -5                               # last 5 commits
git log --author="Alice"                 # by author
git log --since="2 weeks ago"            # by date
git log --grep="login"                   # by message text
git log -S"calculate_tax"                # commits that added or removed this text
git log -p                               # include the diff of each commit
git log -- path/to/file                  # history of one file
```

### Looking at specific changes

| Command | Shows |
| --- | --- |
| `git show <commit>` | The message and diff of one commit |
| `git show <commit>:path/to/file` | A file as it was in that commit |
| `git diff main..feature` | Differences between two branches |
| `git diff <commit1> <commit2>` | Differences between two commits |
| `git blame <file>` | Who last changed each line, and in which commit |
| `git shortlog -sn` | Number of commits per author |

## 11. Stash and Tags

### Stash: park unfinished work

You are mid-change and need to switch branches. Stash saves your edits and gives you a clean working tree.

```bash
git stash                     # save tracked changes
git stash -u                  # also save untracked files
git stash list                # see saved stashes
git stash pop                 # reapply the newest stash and remove it
git stash apply stash@{1}     # reapply a specific one and keep it
git stash drop stash@{0}      # delete one
```

### Tags: mark releases

```bash
git tag v1.0.0                          # lightweight tag on the current commit
git tag -a v1.0.0 -m "First release"     # annotated tag (recommended for releases)
git tag                                 # list tags
git push origin v1.0.0                  # tags are not pushed by default
git push origin --tags                  # push all tags
```

## 12. Collaborating with Pull Requests

### Feature-branch workflow with pull requests

This is the most common team workflow. `main` always holds working code, and all changes arrive through reviewed pull requests (PRs). GitLab calls them merge requests.

1. Update your local `main`:

```bash
git switch main
git pull
```

2. Create a branch for the task:

```bash
git switch -c fix-signup-validation
```

3. Commit your work in small steps, then push the branch:

```bash
git push -u origin fix-signup-validation
```

4. Open a pull request on GitHub. Describe what changed and why, and link the issue.
5. Teammates review. Respond to comments by committing more changes to the same branch and pushing. The PR updates automatically.
6. Once approved and checks pass, merge the PR (merge commit, squash or rebase, depending on team policy).
7. Clean up:

```bash
git switch main
git pull
git branch -d fix-signup-validation
```

## 13. .gitignore and Best Practices

### .gitignore

A `.gitignore` file in the repo root lists files Git should never track: build output, dependencies, logs and secrets.

```text
# dependencies and build output
node_modules/
dist/
__pycache__/
*.pyc

# logs and OS files
*.log
.DS_Store
Thumbs.db

# secrets and local config
.env
*.key

# keep an otherwise-ignored file
!important.log
```

Patterns ending in `/` match folders, `*` matches any characters, and `!` re-includes a file. Ignoring only affects untracked files. If you committed a file by mistake, stop tracking it with `git rm --cached <file>`, then commit. For global patterns across all repos (editor files, for example), set `git config --global core.excludesFile ~/.gitignore_global`.

**Secrets warning:** if a password or API key reaches a commit, deleting it in a later commit does not remove it from history. Treat it as exposed: revoke and replace the key first, then clean history if needed.

### Writing good commit messages

Use a short summary line of about 50 characters in the imperative mood, then a blank line, then an optional body explaining why the change was made.

```text
Fix crash when profile photo is missing

The avatar component assumed user.photo was always set. Fall back
to the default image so new accounts without a photo can load.
```

Good: "Add password reset email". Weak: "fixed stuff", "updates", "asdf".

### Best practices

- Commit small, focused changes, one purpose per commit
- Pull before you start work and before you push
- Never commit directly to `main` on a team project; use branches and pull requests
- Run `git status` and `git diff --staged` before every commit
- Do not commit generated files, dependencies, large binaries or secrets
- Never rewrite history (`reset`, `rebase`, `--force`) on branches other people use
- Push regularly so your work is backed up
- Delete branches after they are merged

## 14. Troubleshooting Common Problems

| Problem or message | Cause | Fix |
| --- | --- | --- |
| `fatal: not a git repository` | You are outside a repo folder | `cd` into the project, or run `git init` |
| `Please tell me who you are` | `user.name` and `user.email` are not set | Run the two `git config --global` commands from section 2 |
| `nothing to commit, working tree clean` | No changes since the last commit | Edit a file, or check you saved it |
| `Changes not staged for commit` | You edited files but did not `git add` them | `git add <file>`, then commit |
| `You are in 'detached HEAD' state` | You checked out a commit or tag instead of a branch | To keep work, `git switch -c new-branch`. To leave, `git switch main` |
| `! [rejected] ... (fetch first)` | The remote has commits you lack | `git pull`, then `git push` |
| `refusing to merge unrelated histories` | The two repos started separately | `git pull origin main --allow-unrelated-histories` |
| `Your local changes would be overwritten by checkout` | Unsaved edits conflict with the target branch | Commit them, or `git stash` first |
| `Permission denied (publickey)` | SSH key missing or not added to GitHub | Redo the SSH steps in section 2, or use the HTTPS URL |
| Committed to the wrong branch | Forgot to switch first | `git switch -c right-branch`, then on the old branch `git reset --hard origin/main` (only if the commit was never pushed) |
| A file you ignored still shows as tracked | It was committed before it was ignored | `git rm --cached <file>`, then commit |
| Pushed a secret | Credential is in history | Revoke the credential immediately. Then rewrite history with `git filter-repo` and force-push |

**When something goes badly wrong,** do not panic and do not delete the folder. Run `git status`, then `git reflog`. Almost every committed change can be recovered from the reflog.

## 15. Command Cheat Sheet

| Task | Command |
| --- | --- |
| **Setup** |  |
| Set name and email | `git config --global user.name "Name"` and `git config --global user.email "you@example.com"` |
| Start a repo | `git init` |
| Copy a repo | `git clone <url>` |
| **Snapshot** |  |
| Check state | `git status` |
| Stage changes | `git add <file>` or `git add .` |
| Commit | `git commit -m "message"` |
| Unstage | `git restore --staged <file>` |
| Discard edits | `git restore <file>` |
| **Branches** |  |
| List | `git branch` |
| Create and switch | `git switch -c <name>` |
| Switch | `git switch <name>` |
| Merge into current | `git merge <name>` |
| Delete (merged) | `git branch -d <name>` |
| **Remotes** |  |
| List remotes | `git remote -v` |
| Download only | `git fetch` |
| Download and merge | `git pull` |
| Upload | `git push` |
| First push of a branch | `git push -u origin <name>` |
| **History** |  |
| Compact log | `git log --oneline --graph --all` |
| Show a commit | `git show <commit>` |
| Unstaged diff | `git diff` |
| Staged diff | `git diff --staged` |
| Who changed a line | `git blame <file>` |
| **Undo** |  |
| Amend last commit | `git commit --amend` |
| Undo a local commit, keep changes | `git reset --soft HEAD~1` |
| Undo a shared commit | `git revert <commit>` |
| Recover lost work | `git reflog` |
| **Extras** |  |
| Park work | `git stash` and `git stash pop` |
| Tag a release | `git tag -a v1.0.0 -m "msg"` |
| Replay commits on main | `git rebase main` |
| Copy one commit | `git cherry-pick <commit>` |
| Cancel a merge | `git merge --abort` |

**Learn more:** the free [Pro Git book](https://git-scm.com/book) and the official [Git reference](https://git-scm.com/docs) are the best next stops. Built-in help is always available with `git help <command>` or `git <command> --help`.

## Appendix: Going Further

You do not need anything in this appendix to use Git well. Come back to it when your projects or teams grow.

### Rebase: a tidier history

Rebase moves your branch's commits so they sit on top of the latest `main`. The result is a straight line of history instead of a merge commit.

```bash
git switch feature-login
git rebase main
```

If a conflict appears, fix the files, run `git add <file>`, then `git rebase --continue`. To cancel, run `git rebase --abort`.

**Golden rule:** never rebase commits that other people have already downloaded. Rebasing changes commit IDs, which breaks their copies. Use it only on your own private branches.

### Interactive rebase: clean up your own commits

```bash
git rebase -i HEAD~4          # edit the last 4 commits: squash, reword, reorder
```

### Cherry-pick: copy one commit

Copy a single commit onto the branch you are on. It is useful for applying a bug fix to a release branch.

```bash
git switch release-1.0
git cherry-pick a1b2c3d       # apply that one commit here
```

### Bisect: find the commit that broke something

`git bisect` does a binary search through history. You mark one good commit and one bad one, and Git checks out the middle for you to test.

```bash
git bisect start
git bisect bad                # the current commit is broken
git bisect good v1.0.0        # this older one worked
# Git checks out a middle commit. Test it, then run:
git bisect good               # or: git bisect bad
# repeat until Git names the first bad commit
git bisect reset              # return to where you started
```

Bisecting 1,000 commits takes about 10 steps.

### Fork workflow (contributing to open-source projects)

When you cannot push to the original repository, you work on your own copy, called a fork.

```bash
# 1. Fork the repo on GitHub, then clone YOUR fork
git clone https://github.com/you/project.git
cd project

# 2. Add the original as a second remote, conventionally named upstream
git remote add upstream https://github.com/original-owner/project.git

# 3. Keep your fork current
git fetch upstream
git switch main
git merge upstream/main

# 4. Branch, commit, push to your fork, then open a pull request from it
```

### Branching strategies at a glance

| Strategy | How it works | Best for |
| --- | --- | --- |
| GitHub Flow | Short feature branches off `main`, merged via pull request | Most teams and web projects |
| Trunk-based | Very small changes merged to `main` daily, often behind feature flags | Teams with strong automated tests |
| Git Flow | Long-lived `develop` plus `release` and `hotfix` branches | Versioned software with scheduled releases |

# Build status: Git Workshop

Last updated: 07-Dec-2026 (security hardening added)

## Summary

| Item | Value |
|---|---|
| Project folder | `F:\Claude_Code_Projects\Git` |
| Start command | `docker compose up --build` (PowerShell, in the project folder) |
| URL | <http://localhost:8080> (bound to 127.0.0.1; set `HOST_PORT` to change it) |
| Progress storage | Docker volume `git-workshop_git-workshop-data` (SQLite) |
| Status | Phases 1–4 complete. All checks listed below pass. |

## Completed work

| Phase | Work |
|---|---|
| 1. Content | Guide copied to `content/source/`. 8 units, 28 lessons (each with outcome, example, practice, quick check), 6 labs, 56 cheat-sheet entries, 7-question diagnostic. Coverage map and corrections in `docs/COVERAGE.md`. |
| 2. Simulator | Deterministic Git simulator (`src/shared/sim/engine.ts`), 3-way merge, commit-graph layout, state-based lab checks, hints, retry and reset. |
| 3. API | Node HTTP server with built-in `node:sqlite`, explicit migrations, server-side validation, lab state and completion saved in one transaction, curriculum validated at startup. |
| 4. Frontend and Docker | Dashboard, lesson, lab workspace, cheat sheet, progress, diagnostic and 404 screens. Multi-stage Dockerfile (runs tests during build), `compose.yaml` with healthcheck and named volume, `.dockerignore`, Windows-first README. |

## Commands run

```text
npm ci
npx tsc -p tsconfig.json          # clean
npm test                          # 18 tests, 18 pass, 0 fail
npm run build                     # Vite production build
docker compose up --build -d      # image built (tests run inside the build), container healthy
```

## Verification results

### Automated (outside Docker)

| Check | Result |
|---|---|
| TypeScript strict type check | Pass |
| Simulator tests: staging, atomic failures, unsupported input, merges, conflicts, reset/reflog/revert, remotes, deterministic fixtures | Pass |
| Walkthrough of all 6 labs completes every step | Pass |
| Curriculum validation (IDs, cross-references, one correct choice, explanation for every choice, every guide section covered) | Pass |
| API tests: 404/400/415/405, quiz feedback, diagnostic, restart keeps progress, reset affects one lab only | Pass |

### Docker and browser (against the running container)

| Check | Result |
|---|---|
| Image builds; tests pass inside the build | Pass |
| Container reports `healthy`; port published on `127.0.0.1:8080` only | Pass |
| Progress survives `docker compose up --build` (container recreated) | Pass |
| All 6 labs completed in the browser: first commit, staging and diffs (second edit made in the file editor; diffs run in reverse order still pass), branch/merge, merge conflict (in-browser editor), remote collaboration (mobile width), undo/recovery | Pass |
| Graph, files and refs update together; HEAD, branches and `origin/*` chips shown | Pass |
| Retry step restores the step start; Reset sandbox resets only the selected lab and keeps completion history | Pass |
| Unsupported input (`&&`, pipes, `rebase -i`, typos) gives a short explanation and changes nothing | Pass |
| Invalid API requests return JSON errors (404, 400, 415, 405); path traversal does not read files | Pass |
| Quick check shows an explanation for every choice; "Try again" works | Pass |
| Cheat sheet search by command, task and error text; empty state; query kept in the URL | Pass |
| Diagnostic recommends a unit; override saved and shown on the dashboard | Pass |
| Keyboard: Alt+1/2/3 move between panels, Alt+H hint, Tab leaves the terminal, skip link | Pass |
| Mobile (375 px): tabs switch Instructions / Terminal / Repository; no page-level horizontal scroll | Pass |
| Security headers: CSP `default-src 'self'`, nosniff, frame DENY, no-referrer | Pass |
| DNS rebinding: requests with a foreign `Host` get 421 (API and pages); `localhost`, `127.0.0.1`, `[::1]` on any port pass | Pass |
| Cross-site writes: foreign or `null` `Origin`, or `Sec-Fetch-Site: cross-site`, get 403; same-origin and non-browser (curl, healthcheck) writes pass; the app still saves normally | Pass |
| Container hardening: read-only root filesystem (`/app` not writable, `/data` writable), all capabilities dropped, `no-new-privileges`, user `node`; container healthy | Pass |

Test progress created during verification was removed with `docker compose down -v`. The volume starts empty.

## Fixes made during verification

- Vite inlined small font files as `data:` URLs, which the CSP blocked. Set `assetsInlineLimit: 0`.
- Mobile: header no longer sticky so the lab tabs stay visible; file actions wrap; the commit graph scrolls sideways instead of clipping branch chips.
- Merge banner now warns when a staged file still contains conflict markers.
- Cheat-sheet error fixes render as text with inline commands instead of a misleading Copy button.
- Compose project name pinned to `git-workshop` so the volume name is predictable.
- Alt+1/2/3 now move focus during the key press, so a command typed straight after Alt+2 is no longer lost.

## Security hardening (added after the first release)

- `Host` allowlist against DNS rebinding and `Origin`/`Sec-Fetch-Site` check against cross-site writes in `src/server/app.ts`. Extra hostnames via `ALLOWED_HOSTS`. Covered by `src/server/api.test.ts`.
- `compose.yaml`: `read_only`, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges`.

## Known limits

- Simulator limits are listed in `docs/COVERAGE.md` (no `add -p`, rebase, bisect, blame; single-region merges).
- Lab completion trusts the client's step counter (marked `ponytail:` in `src/server/app.ts`). Acceptable for a single-user local app.
- Not tested with a screen reader. Semantic structure and labels were checked through the accessibility tree.

## Next task

None required. Optional: test with NVDA or Narrator.

# Git Workshop

An interactive Git course that runs on your own computer. It has short lessons, six hands-on labs with a simulated terminal, a live commit graph and repository inspector, a searchable cheat sheet, and saved progress.

- Works offline. No accounts, API keys or cloud services.
- The practice terminal is a safe simulation. Nothing you type reaches a real shell, real Git, Docker or the network.
- All names, emails and remotes in the labs are fictitious.

## Requirements (Windows)

- Docker Desktop, running.
- Node.js, Git and SQLite are **not** required on Windows. Everything runs inside the container.

## Start

Open PowerShell in this folder (`F:\Claude_Code_Projects\Git`) and run:

```powershell
docker compose up --build
```

When the log shows `Git Workshop listening`, open <http://localhost:8080>.

To run it in the background instead, add `-d`:

```powershell
docker compose up --build -d
```

## Everyday commands (PowerShell)

| Task | Command |
|---|---|
| Check status and health | `docker compose ps` |
| Follow the logs | `docker compose logs -f` |
| Stop (progress is kept) | `docker compose down` |
| Start again later | `docker compose up -d` |
| Rebuild after code changes | `docker compose up --build -d` |

## Use a different port

The app listens only on `127.0.0.1`, so other computers on your network cannot reach it. If port 8080 is taken, pick another port:

```powershell
$env:HOST_PORT = "8090"; docker compose up --build -d
```

Then open <http://localhost:8090>. To keep the setting, put `HOST_PORT=8090` in a `.env` file next to `compose.yaml`.

## Your progress and how to delete it

Progress is stored in a SQLite database inside the Docker named volume `git-workshop_git-workshop-data`.

- `docker compose down` stops the app and **keeps** your progress.
- Rebuilding or recreating the container also keeps it.
- These commands **permanently delete all progress**:

```powershell
docker compose down -v
```

```powershell
docker volume rm git-workshop_git-workshop-data
```

To reset a single lab, use **Reset sandbox** on that lab's page. It resets only that lab and keeps your completion history.

## Security

The app is built for one person on one computer.

- **Local only.** The port is published on `127.0.0.1`, so other devices on your network cannot connect.
- **Safe practice terminal.** Commands are simulated. Nothing you type reaches a shell, real Git, Docker or the network.
- **DNS-rebinding protection.** The server answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]` (any port). A website that points its own domain at your computer gets `421` instead of your progress. To allow another name, such as one from your hosts file, set `ALLOWED_HOSTS` (comma-separated) on the service in `compose.yaml`.
- **Cross-site request protection.** Saves, resets and quiz answers are refused (`403`) when a browser marks them as coming from another site.
- **Hardened container.** It runs as a non-root user with a read-only filesystem (only the `/data` volume and a small `/tmp` are writable), no Linux capabilities and `no-new-privileges`.
- **Strict browser headers.** Content Security Policy limited to the app itself, no framing, no MIME sniffing, no referrer.

## Development (optional, needs Node.js 22.18 or later)

```powershell
npm ci
```

```powershell
npm test
```

```powershell
npm run dev:api
```

In a second terminal, run `npm run dev` and open <http://localhost:5173>. The Vite dev server forwards `/api` to the API on port 8080.

## Project layout

| Path | Contents |
|---|---|
| `src/shared/sim` | Deterministic Git simulator and commit-graph layout |
| `src/shared/content` | Versioned curriculum: units, lessons, labs, cheat sheet, diagnostic |
| `src/server` | Node HTTP API and SQLite migrations (built-in `node:sqlite`) |
| `src/client` | React frontend |
| `content/source` | Copy of the source guide |
| `docs/COVERAGE.md` | Guide-to-lesson map, corrections to the guide and simulator limits |
| `BUILD_STATUS.md` | Build log, verification results and next steps |

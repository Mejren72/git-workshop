import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  CURRICULUM_VERSION,
  DIAGNOSTIC,
  LABS,
  labById,
  lessonById,
  questionById,
  unitById,
} from '../shared/content/index.ts';
import { schemaVersion, tx } from './db.ts';

const MAX_BODY = 512 * 1024;
const now = () => new Date().toISOString();

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function bad(msg: string): never {
  throw new HttpError(400, msg);
}

// ---------- input validation (all learner-facing data is checked here, server-side) ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min: number, max: number): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const isStrMap = (x: unknown) => isObj(x) && Object.values(x).every((v) => typeof v === 'string');

function checkRepoState(x: unknown): asserts x is Record<string, unknown> & { ranTotal: number } {
  if (!isObj(x) || x.v !== 1) bad('state must be a simulator state object (v: 1)');
  const s = x as Record<string, unknown>;
  const ok =
    typeof s.folder === 'string' &&
    typeof s.initialized === 'boolean' &&
    typeof s.head === 'string' &&
    typeof s.detached === 'boolean' &&
    isObj(s.user) &&
    isStrMap(s.workdir) &&
    isStrMap(s.index) &&
    isStrMap(s.branches) &&
    isStrMap(s.tags) &&
    isStrMap(s.tracking) &&
    isStrMap(s.upstream) &&
    isObj(s.commits) &&
    Object.values(s.commits).every((c) => isObj(c) && typeof c.id === 'string' && Array.isArray(c.parents) && isStrMap(c.tree)) &&
    isObj(s.remotes) &&
    Array.isArray(s.reflog) &&
    Array.isArray(s.stash) &&
    Array.isArray(s.ran) &&
    (s.merge === null || isObj(s.merge)) &&
    isInt(s.seq, 0, 1e6) &&
    isInt(s.ranTotal, 0, 1e7);
  if (!ok) bad('state is missing fields or has the wrong types');
}

function checkTerminal(x: unknown): asserts x is { text: string; tone?: string }[] {
  if (!Array.isArray(x) || x.length > 400) bad('terminal must be an array of at most 400 lines');
  for (const l of x as unknown[]) if (!isObj(l) || typeof l.text !== 'string' || l.text.length > 4000) bad('terminal lines need a text string');
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!(req.headers['content-type'] ?? '').includes('application/json')) throw new HttpError(415, 'Content-Type must be application/json');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'Request body is too large');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Body is not valid JSON');
  }
}

// ---------- API ----------

type Handler = (db: DatabaseSync, params: string[], body: () => Promise<unknown>) => unknown;

function getSetting(db: DatabaseSync, key: string): unknown {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? JSON.parse(row.value) : null;
}
const putSetting = (db: DatabaseSync, key: string, value: unknown) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));

function progress(db: DatabaseSync) {
  const lessons = Object.fromEntries(
    (db.prepare('SELECT lesson_id, completed_at FROM lesson_progress').all() as { lesson_id: string; completed_at: string }[])
      .filter((r) => lessonById.has(r.lesson_id))
      .map((r) => [r.lesson_id, r.completed_at]),
  );
  const events = db.prepare('SELECT lab_id, event, COUNT(*) AS n FROM lab_events GROUP BY lab_id, event').all() as { lab_id: string; event: string; n: number }[];
  const completions = db.prepare('SELECT lab_id, completed_at FROM lab_completion').all() as { lab_id: string; completed_at: string }[];
  const states = db.prepare('SELECT lab_id, step, updated_at, curriculum_version FROM lab_state').all() as { lab_id: string; step: number; updated_at: string; curriculum_version: number }[];
  const labs = Object.fromEntries(
    LABS.map((lab) => {
      const st = states.find((s) => s.lab_id === lab.id && s.curriculum_version === CURRICULUM_VERSION);
      const count = (ev: string) => events.find((e) => e.lab_id === lab.id && e.event === ev)?.n ?? 0;
      return [
        lab.id,
        {
          completedAt: completions.find((c) => c.lab_id === lab.id)?.completed_at ?? null,
          starts: count('start'),
          resets: count('reset'),
          completions: count('complete'),
          step: st?.step ?? null,
          steps: lab.steps.length,
          updatedAt: st?.updated_at ?? null,
        },
      ];
    }),
  );
  const quizRows = db.prepare('SELECT question_id, correct FROM quiz_attempts ORDER BY id').all() as { question_id: string; correct: number }[];
  const quiz: Record<string, { attempts: number; correct: number; firstCorrect: boolean; lastCorrect: boolean }> = {};
  for (const r of quizRows) {
    if (!questionById.has(r.question_id)) continue;
    const q = (quiz[r.question_id] ??= { attempts: 0, correct: 0, firstCorrect: r.correct === 1, lastCorrect: false });
    q.attempts++;
    q.correct += r.correct;
    q.lastCorrect = r.correct === 1;
  }
  return { curriculumVersion: CURRICULUM_VERSION, lessons, labs, quiz, resume: getSetting(db, 'resume'), diagnostic: getSetting(db, 'diagnostic') };
}

const labOr404 = (id: string) => labById.get(id) ?? (() => { throw new HttpError(404, `Unknown lab "${id}"`); })();

const ROUTES: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/health$/, (db) => {
    db.prepare('SELECT 1').get();
    return { ok: true, schema: schemaVersion(db), curriculum: CURRICULUM_VERSION };
  }],
  ['GET', /^\/api\/progress$/, (db) => progress(db)],
  ['POST', /^\/api\/lessons\/([\w.-]+)\/complete$/, (db, [id]) => {
    if (!lessonById.has(id)) throw new HttpError(404, `Unknown lesson "${id}"`);
    db.prepare('INSERT INTO lesson_progress (lesson_id, completed_at) VALUES (?, ?) ON CONFLICT(lesson_id) DO NOTHING').run(id, now());
    return progress(db);
  }],
  ['POST', /^\/api\/quiz-attempts$/, async (db, _p, body) => {
    const b = await body();
    if (!isObj(b) || typeof b.questionId !== 'string' || typeof b.choiceId !== 'string') bad('questionId and choiceId are required strings');
    const { questionId, choiceId } = b as { questionId: string; choiceId: string };
    const q = questionById.get(questionId) ?? bad(`Unknown question "${questionId}"`);
    const choice = q.choices.find((c) => c.id === choiceId) ?? bad(`Unknown choice "${choiceId}" for ${questionId}`);
    db.prepare('INSERT INTO quiz_attempts (question_id, choice_id, correct, created_at) VALUES (?, ?, ?, ?)').run(q.id, choice.id, choice.correct ? 1 : 0, now());
    return { correct: !!choice.correct, explanation: choice.why, correctChoiceId: q.choices.find((c) => c.correct)!.id };
  }],
  ['PUT', /^\/api\/resume$/, async (db, _p, body) => {
    const b = await body();
    if (!isObj(b) || (b.kind !== 'lesson' && b.kind !== 'lab') || typeof b.id !== 'string') bad('resume needs kind "lesson" or "lab" and an id');
    const { kind, id } = b as { kind: 'lesson' | 'lab'; id: string };
    if (kind === 'lesson' ? !lessonById.has(id) : !labById.has(id)) bad(`Unknown ${kind} "${id}"`);
    putSetting(db, 'resume', { kind, id, at: now() });
    return { ok: true };
  }],
  ['PUT', /^\/api\/diagnostic$/, async (db, _p, body) => {
    const b = await body();
    if (!isObj(b) || !isObj(b.answers)) bad('answers must be an object of questionId -> choiceId');
    const answers = (b as { answers: Record<string, unknown> }).answers;
    for (const q of DIAGNOSTIC) {
      const a = answers[q.id];
      if (typeof a !== 'string' || !q.choices.some((c) => c.id === a)) bad(`Answer every question; "${q.id}" is missing or invalid`);
    }
    const firstWrong = DIAGNOSTIC.find((q) => !q.choices.find((c) => c.id === answers[q.id])?.correct);
    const recommended = firstWrong?.unitId ?? 'u8-advanced';
    const chosen = (b as { chosenUnit?: unknown }).chosenUnit ?? recommended;
    if (typeof chosen !== 'string' || !unitById.has(chosen)) bad('chosenUnit must be a unit id');
    const result = { answers, recommended, chosen, at: now() };
    putSetting(db, 'diagnostic', result);
    return result;
  }],
  ['GET', /^\/api\/labs\/([\w.-]+)$/, (db, [id]) => {
    labOr404(id);
    const row = db.prepare('SELECT * FROM lab_state WHERE lab_id = ? AND curriculum_version = ?').get(id, CURRICULUM_VERSION) as
      | { state_json: string; step: number; mark: number; terminal_json: string; updated_at: string }
      | undefined;
    const completed = !!db.prepare('SELECT 1 FROM lab_completion WHERE lab_id = ?').get(id);
    if (!row) return { saved: null, completed };
    return { saved: { state: JSON.parse(row.state_json), step: row.step, mark: row.mark, terminal: JSON.parse(row.terminal_json), updatedAt: row.updated_at }, completed };
  }],
  ['PUT', /^\/api\/labs\/([\w.-]+)$/, async (db, [id], body) => {
    const lab = labOr404(id);
    const b = await body();
    if (!isObj(b)) bad('body must be an object');
    const { state, step, mark, terminal } = b as Record<string, unknown>;
    checkRepoState(state);
    if (!isInt(step, 0, lab.steps.length)) bad(`step must be an integer from 0 to ${lab.steps.length}`);
    if (!isInt(mark, 0, state.ranTotal)) bad('mark must be an integer no larger than state.ranTotal');
    checkTerminal(terminal);
    // ponytail: completion trusts the client's step counter (the checks run in the browser);
    // re-run lab checks here if progress ever needs to be tamper-proof.
    const done = step === lab.steps.length;
    return tx(db, () => {
      const existed = db.prepare('SELECT 1 FROM lab_state WHERE lab_id = ?').get(id);
      db.prepare(
        `INSERT INTO lab_state (lab_id, state_json, step, mark, terminal_json, curriculum_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(lab_id) DO UPDATE SET state_json = excluded.state_json, step = excluded.step, mark = excluded.mark,
           terminal_json = excluded.terminal_json, curriculum_version = excluded.curriculum_version, updated_at = excluded.updated_at`,
      ).run(id, JSON.stringify(state), step, mark, JSON.stringify(terminal), CURRICULUM_VERSION, now());
      if (!existed) db.prepare("INSERT INTO lab_events (lab_id, event, created_at) VALUES (?, 'start', ?)").run(id, now());
      let newlyCompleted = false;
      if (done && !db.prepare('SELECT 1 FROM lab_completion WHERE lab_id = ?').get(id)) {
        db.prepare('INSERT INTO lab_completion (lab_id, completed_at) VALUES (?, ?)').run(id, now());
        db.prepare("INSERT INTO lab_events (lab_id, event, created_at) VALUES (?, 'complete', ?)").run(id, now());
        newlyCompleted = true;
      }
      return { ok: true, completed: done, newlyCompleted };
    });
  }],
  ['DELETE', /^\/api\/labs\/([\w.-]+)$/, (db, [id]) => {
    labOr404(id);
    // Reset touches only the selected lab's sandbox. Completion history is kept.
    tx(db, () => {
      db.prepare('DELETE FROM lab_state WHERE lab_id = ?').run(id);
      db.prepare("INSERT INTO lab_events (lab_id, event, created_at) VALUES (?, 'reset', ?)").run(id, now());
    });
    return { ok: true };
  }],
];

// ---------- static files ----------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function serveStatic(root: string, urlPath: string, res: ServerResponse) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || !extname(rel)) rel = '/index.html';
  const file = resolve(root, '.' + rel);
  if (!file.startsWith(resolve(root) + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain', ...SECURITY_HEADERS }).end('Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...SECURITY_HEADERS,
  });
  createReadStream(file).pipe(res);
}

// ---------- request origin checks ----------
// The app is only for this computer. Any port is accepted because Docker maps the container's 8080 to HOST_PORT.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostnameOf(value: string | undefined, withScheme: boolean): string | null {
  if (!value) return null;
  try {
    return new URL(withScheme ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

// DNS rebinding: a website can point its own domain at 127.0.0.1, but the browser still sends that domain as Host.
export function hostAllowed(host: string | undefined, extra: ReadonlySet<string> = new Set()): boolean {
  const name = hostnameOf(host, false);
  return name !== null && (LOCAL_HOSTS.has(name) || extra.has(name));
}

// Cross-site request forgery: browsers attach Origin (and Sec-Fetch-Site) to cross-site writes.
// Requests without them come from non-browser clients such as curl or the healthcheck, which are not a CSRF risk.
export function originAllowed(origin: string | undefined, fetchSite: string | undefined, extra: ReadonlySet<string> = new Set()): boolean {
  if (fetchSite === 'cross-site') return false;
  if (origin === undefined) return true;
  const name = hostnameOf(origin, true);
  return name !== null && (LOCAL_HOSTS.has(name) || extra.has(name));
}

export function createApp(db: DatabaseSync, staticDir: string, extraHosts: ReadonlySet<string> = new Set()): Server {
  return createServer(async (req, res) => {
    const url = req.url ?? '/';
    const path = url.split('?')[0];
    const send = (status: number, data: unknown) =>
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS }).end(JSON.stringify(data));
    if (!hostAllowed(req.headers.host, extraHosts)) {
      return send(421, { error: 'This app only answers requests addressed to localhost or 127.0.0.1.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !originAllowed(req.headers.origin, req.headers['sec-fetch-site'] as string | undefined, extraHosts)) {
      return send(403, { error: 'Cross-site requests are not allowed.' });
    }
    if (!path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'Method not allowed' });
      return serveStatic(staticDir, path, res);
    }
    try {
      const matches = ROUTES.filter(([, re]) => re.test(path));
      if (!matches.length) return send(404, { error: `No API route for ${path}` });
      const route = matches.find(([m]) => m === req.method);
      if (!route) return send(405, { error: `${req.method} is not allowed on ${path}` });
      const params = route[1].exec(path)!.slice(1);
      send(200, await route[2](db, params, () => readJson(req)));
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.message });
      console.error(e);
      send(500, { error: 'Internal error. Check the container logs.' });
    }
  });
}

export const defaultStaticDir = join(import.meta.dirname, '..', '..', 'dist', 'client');

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { LABS } from '../shared/content/index.ts';
import { run } from '../shared/sim/engine.ts';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

const dir = mkdtempSync(join(tmpdir(), 'gw-'));
after(() => rmSync(dir, { recursive: true, force: true }));

async function withServer<T>(fn: (base: string) => Promise<T>): Promise<T> {
  const db = openDb(dir);
  const server = createApp(db, dir);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
  }
}

const json = (method: string, body?: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
});

test('health, validation errors and persistence across restarts', async () => {
  const lab = LABS[0];
  const state = run(lab.fixture(), 'git init').state;

  await withServer(async (base) => {
    assert.equal((await (await fetch(`${base}/api/health`)).json()).ok, true);
    // invalid requests
    assert.equal((await fetch(`${base}/api/labs/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/labs/${lab.id}`, json('PUT', '{not json'))).status, 400);
    assert.equal((await fetch(`${base}/api/labs/${lab.id}`, { method: 'PUT', body: '{}' })).status, 415);
    assert.equal((await fetch(`${base}/api/labs/${lab.id}`, json('PUT', { state, step: 99, mark: 0, terminal: [] }))).status, 400);
    assert.equal((await fetch(`${base}/api/labs/${lab.id}`, json('PUT', { state: { v: 2 }, step: 0, mark: 0, terminal: [] }))).status, 400);
    assert.equal((await fetch(`${base}/api/quiz-attempts`, json('POST', { questionId: 'q-what-is-git', choiceId: 'zzz' }))).status, 400);
    assert.equal((await fetch(`${base}/api/lessons/does-not-exist/complete`, json('POST'))).status, 404);
    assert.equal((await fetch(`${base}/api/progress`, json('DELETE'))).status, 405);
    assert.equal((await fetch(`${base}/api/diagnostic`, json('PUT', { answers: {} }))).status, 400);
    assert.equal((await fetch(`${base}/api/resume`, json('PUT', { kind: 'lesson', id: '../etc' }))).status, 400);

    // valid writes
    const q = await (await fetch(`${base}/api/quiz-attempts`, json('POST', { questionId: 'q-what-is-git', choiceId: 'b' }))).json();
    assert.equal(q.correct, false);
    assert.match(q.explanation, /Git works/);
    assert.equal((await fetch(`${base}/api/lessons/l-what-is-git/complete`, json('POST'))).status, 200);
    assert.equal((await fetch(`${base}/api/resume`, json('PUT', { kind: 'lab', id: lab.id }))).status, 200);
    const save = await (await fetch(`${base}/api/labs/${lab.id}`, json('PUT', { state, step: lab.steps.length, mark: 0, terminal: [{ text: '$ git init' }] }))).json();
    assert.equal(save.newlyCompleted, true);
    const diag = await (await fetch(`${base}/api/diagnostic`, json('PUT', { answers: { 'd-basics': 'a', 'd-commit': 'a', 'd-staged': 'b', 'd-merge': 'a', 'd-fetch': 'a', 'd-undo': 'a', 'd-habits': 'a' }, chosenUnit: 'u2-first-project' }))).json();
    assert.equal(diag.recommended, 'u3-everyday');
    assert.equal(diag.chosen, 'u2-first-project');
  });

  // DNS rebinding and cross-site requests are refused; local and non-browser requests pass
  await withServer(async (base) => {
    const port = new URL(base).port;
    const raw = (method: string, path: string, headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const r = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
          res.resume();
          resolve(res.statusCode!);
        });
        r.on('error', reject);
        r.end(method === 'GET' ? undefined : JSON.stringify({ questionId: 'q-what-is-git', choiceId: 'a' }));
      });
    const write = { 'Content-Type': 'application/json' };
    assert.equal(await raw('GET', '/api/progress', { Host: 'evil.example:8080' }), 421);
    assert.equal(await raw('GET', '/', { Host: 'evil.example' }), 421);
    assert.equal(await raw('GET', '/api/progress', { Host: `localhost:${port}` }), 200);
    assert.equal(await raw('GET', '/api/health', { Host: `[::1]:${port}` }), 200);
    assert.equal(await raw('POST', '/api/lessons/l-what-is-git/complete', { ...write, Host: `localhost:${port}`, Origin: 'https://evil.example' }), 403);
    assert.equal(await raw('POST', '/api/lessons/l-what-is-git/complete', { ...write, Host: `localhost:${port}`, Origin: 'null' }), 403);
    assert.equal(await raw('POST', '/api/lessons/l-what-is-git/complete', { ...write, Host: `localhost:${port}`, 'Sec-Fetch-Site': 'cross-site' }), 403);
    assert.equal(await raw('POST', '/api/lessons/l-what-is-git/complete', { ...write, Host: `localhost:${port}`, Origin: `http://localhost:${port}`, 'Sec-Fetch-Site': 'same-origin' }), 200);
    assert.equal(await raw('POST', '/api/lessons/l-what-is-git/complete', { ...write, Host: `127.0.0.1:${port}` }), 200); // curl-style, no Origin
  });

  // a fresh server on the same data directory sees everything (like a recreated container)
  await withServer(async (base) => {
    const p = await (await fetch(`${base}/api/progress`)).json();
    assert.ok(p.lessons['l-what-is-git']);
    assert.equal(p.resume.id, lab.id);
    assert.equal(p.labs[lab.id].completions, 1);
    assert.equal(p.quiz['q-what-is-git'].attempts, 1);
    const saved = await (await fetch(`${base}/api/labs/${lab.id}`)).json();
    assert.equal(saved.saved.state.initialized, true);
    // reset affects only the selected lab
    await fetch(`${base}/api/labs/${LABS[1].id}`, json('PUT', { state: LABS[1].fixture(), step: 0, mark: 0, terminal: [] }));
    assert.equal((await fetch(`${base}/api/labs/${lab.id}`, json('DELETE'))).status, 200);
    assert.equal((await (await fetch(`${base}/api/labs/${lab.id}`)).json()).saved, null);
    assert.notEqual((await (await fetch(`${base}/api/labs/${LABS[1].id}`)).json()).saved, null);
    const after = await (await fetch(`${base}/api/progress`)).json();
    assert.equal(after.labs[lab.id].resets, 1);
    assert.ok(after.labs[lab.id].completedAt, 'completion history survives a reset');
  });
});

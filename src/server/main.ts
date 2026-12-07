import { validateCurriculum } from '../shared/content/index.ts';
import { createApp, defaultStaticDir } from './app.ts';
import { openDb } from './db.ts';

const problems = validateCurriculum();
if (problems.length) {
  console.error('Curriculum is invalid:\n' + problems.join('\n'));
  process.exit(1);
}

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '127.0.0.1';
const dataDir = process.env.DATA_DIR ?? 'data';
const db = openDb(dataDir);
// Extra hostnames to accept besides localhost/127.0.0.1, comma-separated (e.g. a name from your hosts file).
const extraHosts = new Set((process.env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
const server = createApp(db, process.env.STATIC_DIR ?? defaultStaticDir, extraHosts);

server.listen(port, host, () => console.log(`Git Workshop listening on http://${host}:${port} (data in ${dataDir})`));

for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  });

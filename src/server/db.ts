import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Explicit, append-only migrations. Startup applies any that are missing, so it is repeatable.
const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE lesson_progress (lesson_id TEXT PRIMARY KEY, completed_at TEXT NOT NULL);
      CREATE TABLE quiz_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        question_id TEXT NOT NULL,
        choice_id TEXT NOT NULL,
        correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
        created_at TEXT NOT NULL
      );
      CREATE INDEX quiz_attempts_question ON quiz_attempts (question_id);
      CREATE TABLE lab_state (
        lab_id TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        step INTEGER NOT NULL,
        mark INTEGER NOT NULL,
        terminal_json TEXT NOT NULL,
        curriculum_version INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE lab_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lab_id TEXT NOT NULL,
        event TEXT NOT NULL CHECK (event IN ('start', 'reset', 'complete')),
        created_at TEXT NOT NULL
      );
      CREATE TABLE lab_completion (lab_id TEXT PRIMARY KEY, completed_at TEXT NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `,
  },
];

export function openDb(dataDir: string): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'workshop.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const row = db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations').get() as { v: number };
  for (const m of MIGRATIONS.filter((m) => m.version > row.v)) {
    tx(db, () => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, new Date().toISOString());
    });
  }
  return db;
}

export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const schemaVersion = (db: DatabaseSync) =>
  (db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v;

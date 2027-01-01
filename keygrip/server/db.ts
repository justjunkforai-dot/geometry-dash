import type { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL,
    width INTEGER NOT NULL, height INTEGER NOT NULL, duration REAL NOT NULL, bytes INTEGER NOT NULL,
    created INTEGER NOT NULL, origin TEXT NOT NULL, recipe TEXT NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS assets_created ON assets (created DESC);
  CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, updated INTEGER NOT NULL, data TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, status TEXT NOT NULL, request TEXT NOT NULL, model_name TEXT NOT NULL, position INTEGER,
    log TEXT NOT NULL, error TEXT, assets TEXT NOT NULL, runs TEXT NOT NULL, created INTEGER NOT NULL, finished INTEGER
  ) STRICT;
  CREATE INDEX IF NOT EXISTS jobs_created ON jobs (created DESC);
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL) STRICT;
`;

/** node:sqlite is stable enough for this but announces itself as experimental on every start. Only that one notice is dropped. */
function loadSqlite(): typeof import('node:sqlite') {
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (!String(warning).includes('SQLite is an experimental feature')) Reflect.apply(emit, process, [warning, ...rest]);
  }) as typeof process.emitWarning;
  try { return process.getBuiltinModule('node:sqlite'); } finally { process.emitWarning = emit; }
}

export function openDatabase(file: string): DatabaseSync {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
export const STORAGE_DIR = path.join(DATA_DIR, 'storage');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');

fs.mkdirSync(STORAGE_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'filehub.db'));

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    parent_id TEXT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    is_starred INTEGER NOT NULL DEFAULT 0,
    is_trashed INTEGER NOT NULL DEFAULT 0,
    trashed_at TEXT,
    original_parent_id TEXT,
    notes TEXT,
    archive_entries TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_nodes_user_parent ON nodes(user_id, parent_id);
  CREATE INDEX IF NOT EXISTS idx_nodes_user_trashed ON nodes(user_id, is_trashed);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
}

export interface NodeRow {
  id: string;
  user_id: string;
  parent_id: string | null;
  name: string;
  kind: 'file' | 'folder';
  mime_type: string;
  size: number;
  is_starred: number;
  is_trashed: number;
  trashed_at: string | null;
  original_parent_id: string | null;
  notes: string | null;
  archive_entries: string | null;
  created_at: string;
  updated_at: string;
}

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getExtension(name: string): string | undefined {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return undefined;
  return name.slice(idx + 1).toLowerCase();
}

export function rowToNode(row: NodeRow, owner: string) {
  let archiveEntries: unknown;
  if (row.archive_entries) {
    try {
      archiveEntries = JSON.parse(row.archive_entries);
    } catch {
      archiveEntries = undefined;
    }
  }

  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    parentId: row.parent_id,
    extension: row.kind === 'file' ? getExtension(row.name) : undefined,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isStarred: !!row.is_starred,
    isTrashed: !!row.is_trashed,
    trashedAt: row.trashed_at,
    originalParentId: row.original_parent_id,
    permissions: row.kind === 'folder' ? 'rwxr-xr-x' : 'rw-r--r--',
    owner,
    notes: row.notes ?? undefined,
    archiveEntries,
  };
}

export function storagePath(userId: string, nodeId: string): string {
  return path.join(STORAGE_DIR, userId, nodeId);
}

export function ensureUserStorage(userId: string): void {
  fs.mkdirSync(path.join(STORAGE_DIR, userId), { recursive: true });
}

import { Router, type Request, type Response } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import AdmZip from 'adm-zip';
import { createShareToken } from './auth';
import {
  db,
  ensureUserStorage,
  getExtension,
  rowToNode,
  storagePath,
  STORAGE_DIR,
  TMP_DIR,
  type NodeRow,
  type UserRow,
} from './db';

const FALLBACK_QUOTA_BYTES = 15 * 1024 * 1024 * 1024;

/** 动态读取存储盘容量，可通过 FILEHUB_QUOTA_BYTES 覆盖。 */
function totalQuotaBytes(): number {
  const configured = Number(process.env.FILEHUB_QUOTA_BYTES || '');
  if (Number.isFinite(configured) && configured > 0) return configured;
  try {
    const stats = fs.statfsSync(STORAGE_DIR);
    const total = Number(stats.bsize) * Number(stats.blocks);
    if (Number.isFinite(total) && total > 0) return total;
  } catch {
    // 读取磁盘信息失败时回退到默认配额
  }
  return FALLBACK_QUOTA_BYTES;
}

const MIME_BY_EXT: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  ts: 'text/plain',
  tsx: 'text/plain',
  jsx: 'text/plain',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  py: 'text/plain',
  sql: 'text/plain',
  sh: 'text/x-sh',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

const TEXT_MIMES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'text/javascript',
  'image/svg+xml',
]);

function inferMime(name: string): string {
  const ext = getExtension(name);
  return (ext && MIME_BY_EXT[ext]) || 'application/octet-stream';
}

/** 按文件头识别真实类型，避免仅有 URL/错误扩展名的图片被存成 octet-stream。 */
export function sniffMimeFromBuffer(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 4) return null;
  const ascii = (start: number, end: number) =>
    buffer.toString('ascii', start, Math.min(end, buffer.length));

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  const head6 = ascii(0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav';
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12).toLowerCase();
    if (brand.startsWith('avi')) return 'image/avif';
    if (brand.startsWith('hei') || brand === 'mif1' || brand === 'msf1') return 'image/heic';
    if (brand === 'qt  ') return 'video/quicktime';
    if (['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'dash'].includes(brand)) return 'video/mp4';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'video/webm';
  }
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05)) {
    return 'application/zip';
  }
  if (ascii(0, 3) === 'ID3') return 'audio/mpeg';
  if (buffer[0] === 0xff && (buffer[1] === 0xfb || buffer[1] === 0xf3 || buffer[1] === 0xf2)) {
    return 'audio/mpeg';
  }
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';

  const text = buffer.toString('utf8', 0, Math.min(512, buffer.length)).trimStart().toLowerCase();
  if (
    text.startsWith('<svg') ||
    ((text.startsWith('<?xml') || text.startsWith('<!--')) && text.includes('<svg'))
  ) {
    return 'image/svg+xml';
  }
  return null;
}

function sniffFileMime(filePath: string): string | null {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buffer = Buffer.alloc(512);
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0);
      return sniffMimeFromBuffer(buffer.subarray(0, bytes));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function isTextMime(mime: string): boolean {
  return mime.startsWith('text/') || TEXT_MIMES.has(mime);
}

function ok(res: Response, data: unknown, status = 200) {
  res.status(status).json({ data });
}

function fail(res: Response, status: number, message: string) {
  res.status(status).type('text/plain; charset=utf-8').send(message);
}

function handle(fn: (req: Request, res: Response) => void) {
  return (req: Request, res: Response) => {
    try {
      fn(req, res);
    } catch (err) {
      fail(res, 500, err instanceof Error ? err.message : '服务器内部错误');
    }
  };
}

function currentUser(res: Response): UserRow {
  return res.locals.user as UserRow;
}

function getNode(userId: string, id: string): NodeRow | undefined {
  return db.prepare('SELECT * FROM nodes WHERE user_id = ? AND id = ?').get(userId, id) as
    | NodeRow
    | undefined;
}

function allNodes(userId: string): NodeRow[] {
  return db.prepare('SELECT * FROM nodes WHERE user_id = ?').all(userId) as unknown as NodeRow[];
}

function childrenOf(userId: string, parentId: string | null): NodeRow[] {
  return (
    parentId === null
      ? db
          .prepare('SELECT * FROM nodes WHERE user_id = ? AND parent_id IS NULL AND is_trashed = 0')
          .all(userId)
      : db
          .prepare(
            'SELECT * FROM nodes WHERE user_id = ? AND parent_id = ? AND is_trashed = 0 ORDER BY created_at'
          )
          .all(userId, parentId)
  ) as unknown as NodeRow[];
}

function insertNode(
  user: UserRow,
  input: {
    parentId: string | null;
    name: string;
    kind: 'file' | 'folder';
    size?: number;
    mimeType?: string;
    notes?: string | null;
    archiveEntries?: unknown;
  }
): NodeRow {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO nodes (id, user_id, parent_id, name, kind, mime_type, size, notes, archive_entries, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    user.id,
    input.parentId,
    input.name,
    input.kind,
    input.mimeType || (input.kind === 'folder' ? 'inode/directory' : inferMime(input.name)),
    input.size ?? 0,
    input.notes ?? null,
    input.archiveEntries ? JSON.stringify(input.archiveEntries) : null,
    now,
    now
  );
  return getNode(user.id, id)!;
}

function uniqueName(
  userId: string,
  parentId: string | null,
  desired: string,
  excludeId?: string
): string {
  const rows = (
    parentId === null
      ? db.prepare('SELECT id, name FROM nodes WHERE user_id = ? AND parent_id IS NULL').all(userId)
      : db
          .prepare('SELECT id, name FROM nodes WHERE user_id = ? AND parent_id = ?')
          .all(userId, parentId)
  ) as unknown as Array<{ id: string; name: string }>;

  const taken = new Set(
    rows.filter((r) => r.id !== excludeId).map((r) => r.name.toLowerCase())
  );
  const clean = desired.trim() || '未命名';
  if (!taken.has(clean.toLowerCase())) return clean;

  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  let counter = 2;
  while (taken.has(`${base} ${counter}${ext}`.toLowerCase())) counter++;
  return `${base} ${counter}${ext}`;
}

function sortNodes(items: ReturnType<typeof rowToNode>[], sortBy?: string, sortOrder?: string) {
  const dir = sortOrder === 'desc' ? -1 : 1;
  return [...items].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    if (sortBy === 'size') return (a.size - b.size) * dir;
    if (sortBy === 'updatedAt') {
      return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
    }
    if (sortBy === 'kind') {
      return (a.extension || a.kind).localeCompare(b.extension || b.kind, 'zh-CN') * dir;
    }
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) * dir;
  });
}

function descendantIds(userId: string, rootIds: string[]): Set<string> {
  const rows = allNodes(userId);
  const set = new Set(rootIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (row.parent_id && set.has(row.parent_id) && !set.has(row.id)) {
        set.add(row.id);
        changed = true;
      }
    }
  }
  return set;
}

function writeStorage(userId: string, nodeId: string, data: Buffer) {
  const target = storagePath(userId, nodeId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

function removeStorage(userId: string, nodeId: string) {
  const target = storagePath(userId, nodeId);
  if (fs.existsSync(target)) fs.rmSync(target, { force: true });
}

function cloneSubtree(
  user: UserRow,
  source: NodeRow,
  targetParentId: string | null,
  nameOverride?: string
): NodeRow {
  const created = insertNode(user, {
    parentId: targetParentId,
    name: uniqueName(user.id, targetParentId, nameOverride || source.name),
    kind: source.kind,
    size: source.size,
    mimeType: source.mime_type,
    notes: source.notes,
    archiveEntries: source.archive_entries ? JSON.parse(source.archive_entries) : undefined,
  });

  if (source.kind === 'file') {
    const from = storagePath(user.id, source.id);
    if (fs.existsSync(from)) {
      writeStorage(user.id, created.id, fs.readFileSync(from));
    }
  } else {
    childrenOf(user.id, source.id).forEach((child) =>
      cloneSubtree(user, child, created.id)
    );
  }
  return created;
}

function collectZipEntries(
  user: UserRow,
  zip: AdmZip,
  row: NodeRow,
  dir: string
): Array<{ name: string; size: number; kind: 'file' | 'folder' }> {
  const prefix = dir ? `${dir}/` : '';
  if (row.kind === 'folder') {
    zip.addFile(`${prefix}${row.name}/`, Buffer.alloc(0));
    const entries: Array<{ name: string; size: number; kind: 'file' | 'folder' }> = [
      { name: `${prefix}${row.name}/`, size: 0, kind: 'folder' },
    ];
    childrenOf(user.id, row.id).forEach((child) =>
      entries.push(...collectZipEntries(user, zip, child, `${prefix}${row.name}`))
    );
    return entries;
  }

  const source = storagePath(user.id, row.id);
  const data = fs.existsSync(source) ? fs.readFileSync(source) : Buffer.alloc(0);
  zip.addFile(`${prefix}${row.name}`, data);
  return [{ name: `${prefix}${row.name}`, size: data.length, kind: 'file' }];
}

function ensureFolder(user: UserRow, parentId: string, name: string): string {
  const existing = db
    .prepare(
      `SELECT id FROM nodes WHERE user_id = ? AND parent_id = ? AND name = ? AND kind = 'folder' AND is_trashed = 0`
    )
    .get(user.id, parentId, name) as { id: string } | undefined;
  if (existing) return existing.id;
  return insertNode(user, { parentId, name, kind: 'folder' }).id;
}

function decodeOriginalName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? name : decoded;
}

const UPLOAD_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/;

interface UploadMeta {
  userId: string;
  parentId: string | null;
  name: string;
  size: number;
  mimeType: string;
  createdAt: string;
}

function uploadPaths(userId: string, uploadId: string) {
  const base = path.join(TMP_DIR, `upload-${userId}-${uploadId}`);
  return { part: `${base}.part`, meta: `${base}.json` };
}

function readUploadMeta(userId: string, uploadId: string): UploadMeta | null {
  if (!UPLOAD_ID_PATTERN.test(uploadId)) return null;
  try {
    const meta = JSON.parse(
      fs.readFileSync(uploadPaths(userId, uploadId).meta, 'utf8')
    ) as UploadMeta;
    return meta.userId === userId ? meta : null;
  } catch {
    return null;
  }
}

function partSizeOf(userId: string, uploadId: string): number {
  const { part } = uploadPaths(userId, uploadId);
  return fs.existsSync(part) ? fs.statSync(part).size : 0;
}

const upload = multer({
  dest: TMP_DIR,
  limits: { fileSize: 512 * 1024 * 1024 },
});

export const filesRouter = Router();

/** 生成文件扫码分享 Token，7 天内有效。 */
filesRouter.post(
  '/files/:id/share-token',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row || row.kind !== 'file') {
      fail(res, 404, '文件不存在');
      return;
    }
    ok(res, { token: createShareToken(user.id, row.id), expiresIn: 7 * 24 * 60 * 60 });
  })
);

/** 一键重置：清空当前用户的所有文件、文件夹与存储内容，并恢复空数据状态。 */
filesRouter.post(
  '/reset',
  handle((_req, res) => {
    const user = currentUser(res);
    const userStorage = path.join(STORAGE_DIR, user.id);
    if (fs.existsSync(userStorage)) fs.rmSync(userStorage, { recursive: true, force: true });
    db.prepare('DELETE FROM nodes WHERE user_id = ?').run(user.id);
    ensureUserStorage(user.id);
    ok(res, { success: true });
  })
);

filesRouter.get(
  '/files',
  handle((req, res) => {
    const user = currentUser(res);
    const parentRaw = String(req.query.parentId || '');
    const parentId = parentRaw && parentRaw !== 'root' ? parentRaw : null;
    const special = req.query.special ? String(req.query.special) : undefined;
    const search = req.query.search ? String(req.query.search).trim() : '';
    const sortBy = req.query.sortBy ? String(req.query.sortBy) : undefined;
    const sortOrder = req.query.sortOrder ? String(req.query.sortOrder) : undefined;

    let rows: NodeRow[];
    if (search) {
      const q = `%${search}%`;
      rows = db
        .prepare(
          'SELECT * FROM nodes WHERE user_id = ? AND is_trashed = 0 AND (name LIKE ? OR notes LIKE ?)'
        )
        .all(user.id, q, q) as unknown as NodeRow[];
    } else if (special === 'trash') {
      rows = db
        .prepare('SELECT * FROM nodes WHERE user_id = ? AND is_trashed = 1')
        .all(user.id) as unknown as NodeRow[];
    } else if (special === 'starred') {
      rows = db
        .prepare('SELECT * FROM nodes WHERE user_id = ? AND is_trashed = 0 AND is_starred = 1')
        .all(user.id) as unknown as NodeRow[];
    } else if (special === 'recents') {
      rows = db
        .prepare("SELECT * FROM nodes WHERE user_id = ? AND is_trashed = 0 AND kind = 'file'")
        .all(user.id) as unknown as NodeRow[];
    } else if (parentId === null) {
      rows = db
        .prepare('SELECT * FROM nodes WHERE user_id = ? AND parent_id IS NULL AND is_trashed = 0')
        .all(user.id) as unknown as NodeRow[];
    } else {
      rows = db
        .prepare('SELECT * FROM nodes WHERE user_id = ? AND parent_id = ? AND is_trashed = 0')
        .all(user.id, parentId) as unknown as NodeRow[];
    }

    const nodes = rows.map((row) => rowToNode(row, user.username));
    if (special === 'recents' && !sortBy) {
      nodes.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      ok(res, nodes);
      return;
    }
    ok(res, sortNodes(nodes, sortBy, sortOrder));
  })
);

filesRouter.get(
  '/files/tree',
  handle((_req, res) => {
    const user = currentUser(res);
    const rows = db
      .prepare("SELECT * FROM nodes WHERE user_id = ? AND is_trashed = 0 AND kind = 'folder'")
      .all(user.id) as unknown as NodeRow[];
    ok(res, rows.map((row) => rowToNode(row, user.username)));
  })
);

filesRouter.post(
  '/files/upload',
  upload.array('files'),
  handle((req, res) => {
    const user = currentUser(res);
    const parentRaw = String(req.body?.parentId || '');
    const parentId = parentRaw && parentRaw !== 'root' ? parentRaw : null;
    const files = (req.files as Express.Multer.File[] | undefined) || [];

    try {
      const created = files.map((file) => {
        const name = uniqueName(user.id, parentId, decodeOriginalName(file.originalname));
        const node = insertNode(user, {
          parentId,
          name,
          kind: 'file',
          size: file.size,
          mimeType: sniffFileMime(file.path) || file.mimetype || inferMime(name),
        });
        fs.mkdirSync(path.dirname(storagePath(user.id, node.id)), { recursive: true });
        fs.renameSync(file.path, storagePath(user.id, node.id));
        return rowToNode(node, user.username);
      });
      ok(res, created, 201);
    } catch (err) {
      files.forEach((file) => {
        if (fs.existsSync(file.path)) fs.rmSync(file.path, { force: true });
      });
      throw err;
    }
  })
);

// ---------- 分片上传（断点续传） ----------
filesRouter.post(
  '/uploads/init',
  handle((req, res) => {
    const user = currentUser(res);
    const uploadId = String(req.body?.uploadId || '');
    const name = String(req.body?.name || '').trim();
    const size = Number(req.body?.size);
    const parentRaw = req.body?.parentId;
    const parentId = parentRaw && parentRaw !== 'root' ? String(parentRaw) : null;

    if (!UPLOAD_ID_PATTERN.test(uploadId) || !name || !Number.isFinite(size) || size < 0) {
      fail(res, 400, '上传参数无效');
      return;
    }
    if (parentId) {
      const parent = getNode(user.id, parentId);
      if (!parent || parent.kind !== 'folder' || parent.is_trashed) {
        fail(res, 404, '目标目录不存在');
        return;
      }
    }

    const paths = uploadPaths(user.id, uploadId);
    const existing = readUploadMeta(user.id, uploadId);
    if (existing && existing.size !== size) {
      fail(res, 409, '断点记录与文件不一致，请重新上传');
      return;
    }

    // 已有断点记录时以本次请求的目标目录/文件名为准，
    // 避免同一 uploadId 续传到上一次选择的目录。
    if (!existing || existing.parentId !== parentId || existing.name !== name) {
      const meta: UploadMeta = {
        userId: user.id,
        parentId,
        name,
        size,
        mimeType: String(req.body?.mimeType || inferMime(name)),
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      fs.writeFileSync(paths.meta, JSON.stringify(meta));
      if (!fs.existsSync(paths.part)) fs.writeFileSync(paths.part, Buffer.alloc(0));
    }

    ok(res, { uploadId, offset: partSizeOf(user.id, uploadId), size });
  })
);

filesRouter.put(
  '/uploads/:uploadId/chunk',
  express.raw({ type: 'application/octet-stream', limit: '16mb' }),
  handle((req, res) => {
    const user = currentUser(res);
    const uploadId = req.params.uploadId;
    const meta = readUploadMeta(user.id, uploadId);
    if (!meta) {
      fail(res, 404, '上传会话不存在或已过期');
      return;
    }

    const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!chunk.length) {
      fail(res, 400, '分片内容为空');
      return;
    }

    const offset = Number(req.query.offset);
    const current = partSizeOf(user.id, uploadId);
    if (!Number.isFinite(offset) || offset < 0 || offset !== current) {
      fail(res, 409, `偏移不一致，当前已接收 ${current} 字节`);
      return;
    }
    if (current + chunk.length > meta.size) {
      fail(res, 400, '分片超出文件总大小');
      return;
    }

    const { part } = uploadPaths(user.id, uploadId);
    fs.appendFileSync(part, chunk);
    ok(res, { uploadId, offset: current + chunk.length, size: meta.size });
  })
);

filesRouter.post(
  '/uploads/:uploadId/complete',
  handle((req, res) => {
    const user = currentUser(res);
    const uploadId = req.params.uploadId;
    const meta = readUploadMeta(user.id, uploadId);
    if (!meta) {
      fail(res, 404, '上传会话不存在或已过期');
      return;
    }

    const paths = uploadPaths(user.id, uploadId);
    const current = partSizeOf(user.id, uploadId);
    if (current !== meta.size) {
      fail(res, 409, `文件尚未上传完成 (${current}/${meta.size})`);
      return;
    }

    const name = uniqueName(user.id, meta.parentId, meta.name);
    const node = insertNode(user, {
      parentId: meta.parentId,
      name,
      kind: 'file',
      size: meta.size,
      mimeType: sniffFileMime(paths.part) || meta.mimeType || inferMime(name),
    });
    fs.mkdirSync(path.dirname(storagePath(user.id, node.id)), { recursive: true });
    fs.renameSync(paths.part, storagePath(user.id, node.id));
    fs.rmSync(paths.meta, { force: true });

    ok(res, rowToNode(node, user.username), 201);
  })
);

filesRouter.delete(
  '/uploads/:uploadId',
  handle((req, res) => {
    const user = currentUser(res);
    const uploadId = req.params.uploadId;
    if (!UPLOAD_ID_PATTERN.test(uploadId)) {
      fail(res, 400, '上传标识无效');
      return;
    }
    const paths = uploadPaths(user.id, uploadId);
    fs.rmSync(paths.part, { force: true });
    fs.rmSync(paths.meta, { force: true });
    ok(res, { canceled: true });
  })
);

filesRouter.post(
  '/files/duplicate',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const created: ReturnType<typeof rowToNode>[] = [];

    nodeIds.forEach((id) => {
      const source = getNode(user.id, id);
      if (!source) return;
      const dot = source.name.lastIndexOf('.');
      const copyName =
        source.kind === 'file' && dot > 0
          ? `${source.name.slice(0, dot)} 副本${source.name.slice(dot)}`
          : `${source.name} 副本`;
      const cloned = cloneSubtree(user, source, source.parent_id, copyName);
      created.push(rowToNode(cloned, user.username));
    });
    ok(res, created);
  })
);

filesRouter.post(
  '/files/move',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const targetRaw = req.body?.targetParentId;
    const targetParentId = targetRaw && targetRaw !== 'root' ? String(targetRaw) : null;
    const moved: ReturnType<typeof rowToNode>[] = [];

    nodeIds.forEach((id) => {
      const row = getNode(user.id, id);
      if (!row) return;
      if (row.kind === 'folder' && targetParentId && descendantIds(user.id, [row.id]).has(targetParentId)) {
        return;
      }
      const name = uniqueName(user.id, targetParentId, row.name, row.id);
      db.prepare('UPDATE nodes SET parent_id = ?, name = ?, updated_at = ? WHERE id = ?').run(
        targetParentId,
        name,
        new Date().toISOString(),
        row.id
      );
      moved.push(rowToNode(getNode(user.id, row.id)!, user.username));
    });
    ok(res, moved);
  })
);

filesRouter.post(
  '/files/copy',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const targetRaw = req.body?.targetParentId;
    const targetParentId = targetRaw && targetRaw !== 'root' ? String(targetRaw) : null;
    const created: ReturnType<typeof rowToNode>[] = [];

    nodeIds.forEach((id) => {
      const source = getNode(user.id, id);
      if (source) created.push(rowToNode(cloneSubtree(user, source, targetParentId), user.username));
    });
    ok(res, created, 201);
  })
);

filesRouter.post(
  '/files/trash',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const ids = descendantIds(user.id, nodeIds);
    const roots = new Set(nodeIds);
    const now = new Date().toISOString();

    ids.forEach((id) => {
      const row = getNode(user.id, id);
      if (!row) return;
      db.prepare(
        `UPDATE nodes SET is_trashed = 1, trashed_at = ?, original_parent_id = ?, updated_at = ? WHERE id = ?`
      ).run(now, roots.has(id) ? row.parent_id : row.original_parent_id ?? row.parent_id, now, id);
    });
    ok(res, { trashed: ids.size });
  })
);

filesRouter.post(
  '/files/restore',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const ids = descendantIds(user.id, nodeIds);

    const isUsableParent = (parentId: string | null) => {
      if (!parentId) return true;
      if (ids.has(parentId)) return true;
      const parent = getNode(user.id, parentId);
      return !!parent && !parent.is_trashed;
    };

    ids.forEach((id) => {
      const row = getNode(user.id, id);
      if (!row) return;
      const target = isUsableParent(row.original_parent_id)
        ? row.original_parent_id
        : isUsableParent(row.parent_id)
          ? row.parent_id
          : null;
      db.prepare(
        `UPDATE nodes SET is_trashed = 0, trashed_at = NULL, parent_id = ?, updated_at = ? WHERE id = ?`
      ).run(target, new Date().toISOString(), id);
    });
    ok(res, { restored: ids.size });
  })
);

filesRouter.post(
  '/files/compress',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const parentRaw = req.body?.parentId;
    const parentId = parentRaw && parentRaw !== 'root' ? String(parentRaw) : null;
    const archiveName = req.body?.archiveName ? String(req.body.archiveName) : '';

    const targets = nodeIds
      .map((id) => getNode(user.id, id))
      .filter((row): row is NodeRow => !!row);
    if (targets.length === 0) {
      fail(res, 400, '未选择需要压缩的项目');
      return;
    }

    const zip = new AdmZip();
    const entries: Array<{ name: string; size: number; kind: 'file' | 'folder' }> = [];
    targets.forEach((row) => entries.push(...collectZipEntries(user, zip, row, '')));

    const fallback = targets.length === 1 ? `${targets[0].name}.zip` : '归档文件.zip';
    const desired = archiveName || fallback;
    const name = uniqueName(
      user.id,
      parentId,
      desired.toLowerCase().endsWith('.zip') ? desired : `${desired}.zip`
    );
    const buffer = zip.toBuffer();
    const node = insertNode(user, {
      parentId,
      name,
      kind: 'file',
      size: buffer.length,
      mimeType: 'application/zip',
      archiveEntries: entries,
    });
    writeStorage(user.id, node.id, buffer);
    ok(res, rowToNode(node, user.username), 201);
  })
);

filesRouter.delete(
  '/files',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const ids = descendantIds(user.id, nodeIds);
    ids.forEach((id) => {
      const row = getNode(user.id, id);
      if (row?.kind === 'file') removeStorage(user.id, id);
      db.prepare('DELETE FROM nodes WHERE user_id = ? AND id = ?').run(user.id, id);
    });
    ok(res, { deleted: ids.size });
  })
);

filesRouter.delete(
  '/trash',
  handle((_req, res) => {
    const user = currentUser(res);
    const rows = db
      .prepare('SELECT id, kind FROM nodes WHERE user_id = ? AND is_trashed = 1')
      .all(user.id) as unknown as Array<{ id: string; kind: string }>;
    rows.forEach((row) => {
      if (row.kind === 'file') removeStorage(user.id, row.id);
      db.prepare('DELETE FROM nodes WHERE user_id = ? AND id = ?').run(user.id, row.id);
    });
    ok(res, { deleted: rows.length });
  })
);

filesRouter.get(
  '/storage/quota',
  handle((_req, res) => {
    const user = currentUser(res);
    const rows = db
      .prepare('SELECT kind, size, is_trashed FROM nodes WHERE user_id = ?')
      .all(user.id) as unknown as Array<{ kind: string; size: number; is_trashed: number }>;
    const active = rows.filter((row) => !row.is_trashed);
    const trashed = rows.filter((row) => row.is_trashed);
    const usedBytes = active.reduce((sum, row) => sum + row.size, 0);
    const trashBytes = trashed.reduce((sum, row) => sum + row.size, 0);
    ok(res, {
      usedBytes: usedBytes + trashBytes,
      totalBytes: totalQuotaBytes(),
      fileCount: active.filter((row) => row.kind === 'file').length,
      folderCount: active.filter((row) => row.kind === 'folder').length,
      trashBytes,
    });
  })
);

filesRouter.post(
  '/folders',
  handle((req, res) => {
    const user = currentUser(res);
    const parentRaw = req.body?.parentId;
    const parentId = parentRaw && parentRaw !== 'root' ? String(parentRaw) : null;
    const name = uniqueName(user.id, parentId, String(req.body?.name || '未命名文件夹'));
    const node = insertNode(user, { parentId, name, kind: 'folder' });
    ok(res, rowToNode(node, user.username), 201);
  })
);

filesRouter.post(
  '/files',
  handle((req, res) => {
    const user = currentUser(res);
    const parentRaw = req.body?.parentId;
    const parentId = parentRaw && parentRaw !== 'root' ? String(parentRaw) : null;
    const name = uniqueName(user.id, parentId, String(req.body?.name || '未命名文稿.txt'));
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const encoding = req.body?.encoding === 'data-url' ? 'data-url' : 'utf-8';
    const buffer =
      encoding === 'data-url'
        ? Buffer.from(content.slice(content.indexOf(',') + 1), 'base64')
        : Buffer.from(content, 'utf8');

    const node = insertNode(user, {
      parentId,
      name,
      kind: 'file',
      size: buffer.length,
      mimeType:
        sniffMimeFromBuffer(buffer) ||
        (req.body?.mimeType ? String(req.body.mimeType) : inferMime(name)),
    });
    writeStorage(user.id, node.id, buffer);
    ok(res, rowToNode(node, user.username), 201);
  })
);

filesRouter.get(
  '/files/:id/path',
  handle((req, res) => {
    const user = currentUser(res);
    const chain: ReturnType<typeof rowToNode>[] = [];
    let cursor = getNode(user.id, req.params.id);
    let guard = 0;
    while (cursor && guard < 64) {
      chain.unshift(rowToNode(cursor, user.username));
      cursor = cursor.parent_id ? getNode(user.id, cursor.parent_id) : undefined;
      guard++;
    }
    ok(res, chain);
  })
);

filesRouter.get(
  '/files/:id/content',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row) {
      fail(res, 404, '文件不存在');
      return;
    }
    if (row.kind === 'folder') {
      ok(res, {
        nodeId: row.id,
        content: '',
        encoding: 'utf-8',
        mimeType: row.mime_type,
        updatedAt: row.updated_at,
      });
      return;
    }

    const target = storagePath(user.id, row.id);
    const buffer = fs.existsSync(target) ? fs.readFileSync(target) : Buffer.alloc(0);
    if (isTextMime(row.mime_type)) {
      ok(res, {
        nodeId: row.id,
        content: buffer.toString('utf8'),
        encoding: 'utf-8',
        mimeType: row.mime_type,
        updatedAt: row.updated_at,
      });
      return;
    }
    ok(res, {
      nodeId: row.id,
      content: `data:${row.mime_type};base64,${buffer.toString('base64')}`,
      encoding: 'data-url',
      mimeType: row.mime_type,
      updatedAt: row.updated_at,
    });
  })
);

filesRouter.put(
  '/files/:id/content',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row || row.kind === 'folder') {
      fail(res, 404, '文件不存在');
      return;
    }
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const encoding = req.body?.encoding === 'data-url' ? 'data-url' : 'utf-8';
    const buffer =
      encoding === 'data-url'
        ? Buffer.from(content.slice(content.indexOf(',') + 1), 'base64')
        : Buffer.from(content, 'utf8');

    writeStorage(user.id, row.id, buffer);
    const sniffed = sniffMimeFromBuffer(buffer);
    if (sniffed) {
      db.prepare(
        'UPDATE nodes SET size = ?, mime_type = ?, updated_at = ? WHERE id = ?'
      ).run(buffer.length, sniffed, new Date().toISOString(), row.id);
    } else {
      db.prepare('UPDATE nodes SET size = ?, updated_at = ? WHERE id = ?').run(
        buffer.length,
        new Date().toISOString(),
        row.id
      );
    }
    ok(res, rowToNode(getNode(user.id, row.id)!, user.username));
  })
);

filesRouter.patch(
  '/files/favorite',
  handle((req, res) => {
    const user = currentUser(res);
    const nodeIds = (req.body?.nodeIds || []) as string[];
    const starred = req.body?.starred ? 1 : 0;
    nodeIds.forEach((id) =>
      db.prepare('UPDATE nodes SET is_starred = ? WHERE user_id = ? AND id = ?').run(
        starred,
        user.id,
        id
      )
    );
    const updated = nodeIds
      .map((id) => getNode(user.id, id))
      .filter((row): row is NodeRow => !!row)
      .map((row) => rowToNode(row, user.username));
    ok(res, updated);
  })
);

filesRouter.patch(
  '/files/:id/rename',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row) {
      fail(res, 404, '节点不存在');
      return;
    }
    const name = uniqueName(user.id, row.parent_id, String(req.body?.name || row.name), row.id);
    db.prepare('UPDATE nodes SET name = ?, mime_type = ?, updated_at = ? WHERE id = ?').run(
      name,
      row.kind === 'file' ? inferMime(name) : row.mime_type,
      new Date().toISOString(),
      row.id
    );
    ok(res, rowToNode(getNode(user.id, row.id)!, user.username));
  })
);

filesRouter.patch(
  '/files/:id/notes',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row) {
      fail(res, 404, '文件不存在');
      return;
    }
    db.prepare('UPDATE nodes SET notes = ?, updated_at = ? WHERE id = ?').run(
      String(req.body?.notes ?? ''),
      new Date().toISOString(),
      row.id
    );
    ok(res, rowToNode(getNode(user.id, row.id)!, user.username));
  })
);

filesRouter.post(
  '/files/:id/extract',
  handle((req, res) => {
    const user = currentUser(res);
    const archive = getNode(user.id, req.params.id);
    if (!archive || archive.kind === 'folder') {
      fail(res, 404, '归档文件不存在');
      return;
    }

    const source = storagePath(user.id, archive.id);
    if (!fs.existsSync(source)) {
      fail(res, 400, '归档文件内容为空');
      return;
    }

    let zip: AdmZip;
    try {
      zip = new AdmZip(source);
    } catch {
      fail(res, 400, '不是有效的 ZIP 归档');
      return;
    }

    const folderName = uniqueName(
      user.id,
      archive.parent_id,
      archive.name.replace(/\.zip$/i, '') || '解压目录'
    );
    const folder = insertNode(user, {
      parentId: archive.parent_id,
      name: folderName,
      kind: 'folder',
    });

    zip.getEntries().forEach((entry) => {
      const segments = entry.entryName
        .replace(/\\/g, '/')
        .split('/')
        .filter((part) => part && part !== '.' && part !== '..');
      if (segments.length === 0) return;

      let parentId = folder.id;
      for (let i = 0; i < segments.length - 1; i++) {
        parentId = ensureFolder(user, parentId, segments[i]);
      }
      const leaf = segments[segments.length - 1];
      if (entry.isDirectory) {
        ensureFolder(user, parentId, leaf);
        return;
      }
      const node = insertNode(user, {
        parentId,
        name: uniqueName(user.id, parentId, leaf),
        kind: 'file',
        size: entry.header.size,
        mimeType: inferMime(leaf),
      });
      writeStorage(user.id, node.id, entry.getData());
    });

    ok(res, rowToNode(folder, user.username), 201);
  })
);

filesRouter.get(
  '/files/:id/download',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    if (!row) {
      fail(res, 404, '文件不存在');
      return;
    }

    if (row.kind === 'folder') {
      const manifest = {
        folder: row.name,
        exportedAt: new Date().toISOString(),
        children: childrenOf(user.id, row.id).map((child) =>
          rowToNode(child, user.username)
        ),
      };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(`${row.name}-manifest.json`)}`
      );
      res.send(JSON.stringify(manifest, null, 2));
      return;
    }

    const target = storagePath(user.id, row.id);
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`
    );
    if (!fs.existsSync(target)) {
      res.send(Buffer.alloc(0));
      return;
    }
    fs.createReadStream(target).pipe(res);
  })
);

filesRouter.get(
  '/files/:id',
  handle((req, res) => {
    const user = currentUser(res);
    const row = getNode(user.id, req.params.id);
    ok(res, row ? rowToNode(row, user.username) : null);
  })
);

import { Router } from 'express';
import fs from 'node:fs';
import { db, storagePath, type NodeRow } from './db';
import { verifyShareToken } from './auth';

export const shareRouter = Router();

/** 扫码分享链接：无需登录，凭分享 Token 直接下载文件。 */
shareRouter.get('/:token', (req, res) => {
  const share = verifyShareToken(req.params.token);
  if (!share) {
    res.status(401).type('text/plain; charset=utf-8').send('分享链接无效或已过期');
    return;
  }

  const row = db
    .prepare('SELECT * FROM nodes WHERE id = ? AND user_id = ? AND is_trashed = 0')
    .get(share.nodeId, share.userId) as NodeRow | undefined;
  if (!row || row.kind !== 'file') {
    res.status(404).type('text/plain; charset=utf-8').send('分享的文件不存在');
    return;
  }

  const target = storagePath(share.userId, row.id);
  if (!fs.existsSync(target)) {
    res.status(404).type('text/plain; charset=utf-8').send('文件内容已丢失');
    return;
  }

  res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`
  );
  fs.createReadStream(target).pipe(res);
});

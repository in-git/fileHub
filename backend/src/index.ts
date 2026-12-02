import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import os from 'node:os';
import { authRouter, requireOwner } from './auth';
import { filesRouter } from './files';
import { shareRouter } from './share';

const app = express();

app.use(cors());
app.use(express.json({ limit: '64mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ data: { status: 'ok', service: 'filehub-backend' } });
});

/** 返回本机局域网 IPv4 地址，供扫码分享生成可在同一网络访问的链接。 */
app.get('/api/lan-address', (_req, res) => {
  const candidates: string[] = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('169.254.')) continue;
      candidates.push(entry.address);
    }
  }
  const address =
    candidates.find((ip) => ip.startsWith('192.168.')) ??
    candidates.find((ip) => /^10\./.test(ip)) ??
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ??
    candidates[0] ??
    null;
  res.json({ data: { address } });
});

app.use('/api/v1/auth', authRouter);
app.use('/api/share', shareRouter);
app.use('/api/v1', requireOwner, filesRouter);

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const status =
    typeof err?.status === 'number'
      ? err.status
      : err?.name === 'MulterError'
        ? 400
        : err instanceof SyntaxError
          ? 400
          : 500;
  res.status(status).type('text/plain; charset=utf-8').send(
    err instanceof Error ? err.message : '服务器内部错误'
  );
};
app.use(errorHandler);

const port = Number(process.env.PORT || 51837);
app.listen(port, () => {
  console.log(`[filehub] backend ready at http://localhost:${port}`);
});

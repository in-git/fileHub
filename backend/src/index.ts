import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { authRouter, requireOwner } from './auth';
import { filesRouter } from './files';
import { shareRouter } from './share';

const app = express();

app.use(cors());
app.use(express.json({ limit: '64mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ data: { status: 'ok', service: 'filehub-backend' } });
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

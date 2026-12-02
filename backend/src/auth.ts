import { Router, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { sm2, sm3 } from 'sm-crypto';
import {
  db,
  ensureUserStorage,
  getSetting,
  setSetting,
  type UserRow,
} from './db';

const NONCE_TTL_MS = 5 * 60 * 1000;
const nonces = new Map<string, number>();

/**
 * 访问模式由客户端通过 X-Access-Mode 头声明：
 * - local：免登录，使用默认本地用户
 * - account：必须携带有效 Token，否则拒绝访问
 */
export function readAccessMode(req: Request): 'local' | 'account' {
  return (req.header('x-access-mode') || '').trim() === 'account' ? 'account' : 'local';
}

interface Sm2Keys {
  publicKey: string;
  privateKey: string;
}

export function getSm2Keys(): Sm2Keys {
  let raw = getSetting('sm2_keys');
  if (!raw) {
    raw = JSON.stringify(sm2.generateKeyPairHex());
    setSetting('sm2_keys', raw);
  }
  return JSON.parse(raw) as Sm2Keys;
}

function getJwtSecret(): string {
  let secret = getSetting('jwt_secret');
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    setSetting('jwt_secret', secret);
  }
  return secret;
}

export function hashPassword(password: string, salt: string): string {
  return sm3(`${salt}:${password}`);
}

function verifyPassword(password: string, user: UserRow): boolean {
  const expected = Buffer.from(user.password_hash, 'hex');
  const actual = Buffer.from(hashPassword(password, user.password_salt), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function publicUser(user: UserRow) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    createdAt: user.created_at,
  };
}

function signToken(user: UserRow): string {
  return jwt.sign({ sub: user.id, username: user.username }, getJwtSecret(), {
    expiresIn: '7d',
  });
}

/** 文件分享专用 Token，7 天内有效，不能当作登录 Token 使用 */
export function createShareToken(userId: string, nodeId: string): string {
  return jwt.sign({ sub: userId, nodeId, typ: 'share' }, getJwtSecret(), {
    expiresIn: '7d',
  });
}

export function verifyShareToken(token: string): { userId: string; nodeId: string } | null {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
    if (payload.typ !== 'share' || !payload.sub || !payload.nodeId) return null;
    return { userId: String(payload.sub), nodeId: String(payload.nodeId) };
  } catch {
    return null;
  }
}

function ok(res: Response, data: unknown, status = 200) {
  res.status(status).json({ data });
}

function fail(res: Response, status: number, message: string) {
  res.status(status).type('text/plain; charset=utf-8').send(message);
}

function issueNonce(): string {
  const now = Date.now();
  for (const [key, expiry] of nonces) {
    if (expiry <= now) nonces.delete(key);
  }
  const nonce = crypto.randomBytes(16).toString('hex');
  nonces.set(nonce, now + NONCE_TTL_MS);
  return nonce;
}

interface Credentials {
  username: string;
  password: string;
}

function decryptSm2Payload(payload: unknown): Record<string, unknown> {
  if (typeof payload !== 'string' || !payload) {
    throw new Error('缺少加密凭据');
  }

  let plain: string;
  try {
    plain = sm2.doDecrypt(payload, getSm2Keys().privateKey, 1);
  } catch {
    throw new Error('凭据解密失败，请刷新页面重试');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(plain) as Record<string, unknown>;
  } catch {
    throw new Error('凭据格式不正确');
  }

  const nonce = String(parsed.nonce || '');
  const expiry = nonces.get(nonce);
  if (!expiry || expiry <= Date.now()) {
    throw new Error('请求已过期，请刷新页面重试');
  }
  nonces.delete(nonce);

  return parsed;
}

function decryptCredentials(payload: unknown): Credentials {
  const parsed = decryptSm2Payload(payload);

  const username = String(parsed.username || '').trim();
  const password = String(parsed.password || '');
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) {
    throw new Error('用户名需为 3-24 位字母、数字、下划线或点');
  }
  if (password.length < 6 || password.length > 64) {
    throw new Error('密码长度需为 6-64 位');
  }
  return { username, password };
}

function findUserByName(username: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
    | UserRow
    | undefined;
}

const DEFAULT_USERNAME = 'local_user';

/**
 * 无登录模式使用的默认用户：首次访问时自动创建并初始化存储目录。
 */
export function ensureDefaultUser(): UserRow {
  const existing = findUserByName(DEFAULT_USERNAME);
  if (existing) return existing;

  const salt = crypto.randomBytes(16).toString('hex');
  const row: UserRow = {
    id: crypto.randomUUID(),
    username: DEFAULT_USERNAME,
    display_name: '本地用户',
    password_hash: hashPassword(crypto.randomBytes(16).toString('hex'), salt),
    password_salt: salt,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(row.id, row.username, row.display_name, row.password_hash, row.password_salt, row.created_at);

  ensureUserStorage(row.id);
  return row;
}

/**
 * 读取请求中的登录 Token。
 * 部分网关会注入或覆盖 Authorization 头，因此额外支持 X-Auth-Token 与 ?token= 两种方式。
 */
function readToken(req: Request): string {
  const direct = (req.header('x-auth-token') || '').trim();
  if (direct) return direct;
  const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  if (queryToken) return queryToken;
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

/**
 * 优先使用 Bearer Token 对应的用户；未登录时回退到默认用户。
 */
export function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (readAccessMode(req) === 'account') {
    requireAuth(req, res, next);
    return;
  }
  const token = readToken(req);
  if (token) {
    try {
      const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
      if (payload.typ === 'share') throw new Error('share token');
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(String(payload.sub)) as
        | UserRow
        | undefined;
      if (user) {
        res.locals.user = user;
        next();
        return;
      }
    } catch {
      // token 无效时继续使用默认用户
    }
  }

  res.locals.user = ensureDefaultUser();
  next();
}

export const authRouter = Router();

authRouter.get('/handshake', (_req, res) => {
  const keys = getSm2Keys();
  ok(res, {
    publicKey: keys.publicKey,
    nonce: issueNonce(),
    keyId: sm3(keys.publicKey).slice(0, 16),
    expiresIn: Math.floor(NONCE_TTL_MS / 1000),
  });
});

authRouter.post('/register', (req, res) => {
  let credentials: Credentials;
  try {
    credentials = decryptCredentials(req.body?.payload);
  } catch (err) {
    fail(res, 400, err instanceof Error ? err.message : '注册请求无效');
    return;
  }

  const { username, password } = credentials;
  if (findUserByName(username)) {
    fail(res, 409, '该用户名已被注册');
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const row: UserRow = {
    id: crypto.randomUUID(),
    username,
    display_name: username,
    password_hash: hashPassword(password, salt),
    password_salt: salt,
    created_at: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO users (id, username, display_name, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(row.id, row.username, row.display_name, row.password_hash, row.password_salt, row.created_at);

  ensureUserStorage(row.id);
  ok(res, { token: signToken(row), user: publicUser(row) }, 201);
});

authRouter.post('/login', (req, res) => {
  let credentials: Credentials;
  try {
    credentials = decryptCredentials(req.body?.payload);
  } catch (err) {
    fail(res, 400, err instanceof Error ? err.message : '登录请求无效');
    return;
  }

  const user = findUserByName(credentials.username);
  if (!user || !verifyPassword(credentials.password, user)) {
    fail(res, 401, '用户名或密码错误');
    return;
  }

  ok(res, { token: signToken(user), user: publicUser(user) });
});

export interface AuthedUser extends UserRow {}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) {
    fail(res, 401, '未登录，请先完成登录');
    return;
  }

  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
    if (payload.typ === 'share') throw new Error('share token');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(String(payload.sub)) as
      | UserRow
      | undefined;
    if (!user) throw new Error('user not found');
    res.locals.user = user;
    next();
  } catch {
    fail(res, 401, '登录状态已失效，请重新登录');
  }
}

authRouter.get('/me', requireAuth, (_req, res) => {
  const user = res.locals.user as UserRow;
  ok(res, { user: publicUser(user) });
});

authRouter.patch('/profile', requireAuth, (req, res) => {
  const user = res.locals.user as UserRow;
  const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
  if (displayName.length < 1 || displayName.length > 24) {
    fail(res, 400, '昵称长度需为 1-24 个字符');
    return;
  }

  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, user.id);
  ok(res, { user: publicUser({ ...user, display_name: displayName }) });
});

authRouter.post('/password', requireAuth, (req, res) => {
  const user = res.locals.user as UserRow;

  let parsed: Record<string, unknown>;
  try {
    parsed = decryptSm2Payload(req.body?.payload);
  } catch (err) {
    fail(res, 400, err instanceof Error ? err.message : '修改密码请求无效');
    return;
  }

  const oldPassword = String(parsed.oldPassword || '');
  const newPassword = String(parsed.newPassword || '');

  if (!verifyPassword(oldPassword, user)) {
    fail(res, 400, '当前密码不正确');
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 64) {
    fail(res, 400, '新密码长度需为 6-64 位');
    return;
  }

  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(
    hashPassword(newPassword, salt),
    salt,
    user.id
  );

  ok(res, { success: true });
});

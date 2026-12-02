import type {FileNode} from '@/src/types/fileSystem';

export const CONFIG_KEY = 'finder_backend_config_v1';
export const SESSION_KEY = 'finder_auth_session_v1';

const DEFAULT_API_BASE = 'http://localhost:51837';

export interface ApiContext {
  token: string;
  accessMode: 'local' | 'account';
  apiBase: string;
  sharecode: string;
}

interface StoredConfig {
  accessMode?: 'local' | 'account';
  baseUrl?: string;
  sharecode?: string;
}

interface StoredSession {
  token?: string;
}

type StorageChangeListener = (
  changes: Record<string, {newValue?: unknown}>,
  area: string
) => void;

interface ChromeStorageArea {
  get(keys: string[], callback: (items: Record<string, unknown>) => void): void;
  onChanged?: {
    addListener(listener: StorageChangeListener): void;
    removeListener(listener: StorageChangeListener): void;
  };
}

function chromeStorage(): ChromeStorageArea | null {
  const chrome = (globalThis as {chrome?: {storage?: {local?: ChromeStorageArea}}}).chrome;
  return chrome?.storage?.local ?? null;
}

function readLocal(key: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readStoredItems(): Promise<Record<string, unknown>> {
  const storage = chromeStorage();
  if (!storage) return Promise.resolve({});
  return new Promise((resolve) => {
    try {
      storage.get([CONFIG_KEY, SESSION_KEY], (items) => resolve(items || {}));
    } catch {
      resolve({});
    }
  });
}

/**
 * 读取扩展同步过来的后端地址与登录 Token。
 * 本地模式无需 Token；账号模式未登录时返回 null。
 */
export async function loadApiContext(): Promise<ApiContext | null> {
  const items = await readStoredItems();
  const session = (items[SESSION_KEY] ?? readLocal(SESSION_KEY)) as StoredSession | null;
  const config = (items[CONFIG_KEY] ?? readLocal(CONFIG_KEY)) as StoredConfig | null;
  const token = session?.token?.trim() || '';
  const accessMode = config?.accessMode === 'account' ? 'account' : 'local';
  if (accessMode === 'account' && !token) return null;

  return {
    token,
    accessMode,
    apiBase: (config?.baseUrl || DEFAULT_API_BASE).replace(/\/+$/, ''),
    sharecode: (config?.sharecode || '').trim(),
  };
}

export function fileUrl(ctx: ApiContext, path: string): string {
  const url = new URL(`${ctx.apiBase}${path}`);
  if (ctx.sharecode) url.searchParams.set('sharecode', ctx.sharecode);
  return url.toString();
}

function authHeaders(ctx: ApiContext): Record<string, string> {
  const headers: Record<string, string> = {'X-Access-Mode': ctx.accessMode};
  if (ctx.token) headers['X-Auth-Token'] = ctx.token;
  return headers;
}

async function request<T>(ctx: ApiContext, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(fileUrl(ctx, path), {
    ...init,
    headers: {...authHeaders(ctx), ...(init?.headers as Record<string, string> | undefined)},
  });

  if (!response.ok) {
    const message = await response.text().catch(() => '');
    throw new Error(message || `请求失败 (${response.status})`);
  }
  if (response.status === 204) return undefined as T;

  const json = (await response.json()) as unknown;
  if (json && typeof json === 'object' && 'data' in json) {
    return (json as {data: T}).data;
  }
  return json as T;
}

export function fetchFolderTree(ctx: ApiContext): Promise<FileNode[]> {
  return request<FileNode[]>(ctx, '/api/v1/files/tree');
}

export function uploadFile(
  ctx: ApiContext,
  file: File,
  parentId: string | null,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal
): Promise<FileNode> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', fileUrl(ctx, '/api/v1/files/upload'));
    xhr.setRequestHeader('X-Access-Mode', ctx.accessMode);
    if (ctx.token) xhr.setRequestHeader('X-Auth-Token', ctx.token);

    const form = new FormData();
    form.append('parentId', parentId ?? 'root');
    form.append('files', file, file.name);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded);
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(xhr.responseText || `请求失败 (${xhr.status})`));
        return;
      }
      try {
        const payload = JSON.parse(xhr.responseText) as
          | {data?: FileNode[]}
          | FileNode[];
        const nodes = Array.isArray(payload) ? payload : payload.data;
        const node = nodes?.[0];
        if (!node) {
          reject(new Error('上传失败：服务器未返回文件信息'));
          return;
        }
        resolve(node);
      } catch {
        reject(new Error('上传失败：服务器返回格式异常'));
      }
    };
    xhr.onerror = () => reject(new Error('网络错误，上传失败'));
    xhr.onabort = () => reject(new DOMException('上传已取消', 'AbortError'));

    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), {once: true});
    }

    xhr.send(form);
  });
}

export interface FetchedImage {
  blob: Blob;
  mime: string;
}

/** 按文件头判断是否为真实图片，避免把防盗链返回的 HTML/JSON 当成图片上传。 */
export async function sniffImageMime(blob: Blob): Promise<string | null> {
  if (!blob || blob.size === 0) return null;
  const head = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
  if (head.length < 4) return null;
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...head.subarray(start, Math.min(end, head.length)));

  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
    return 'image/png';
  }
  const head6 = ascii(0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (head[0] === 0x42 && head[1] === 0x4d) return 'image/bmp';
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12).toLowerCase();
    if (brand.startsWith('avi')) return 'image/avif';
    if (brand.startsWith('hei') || brand === 'mif1' || brand === 'msf1') return 'image/heic';
  }

  const text = ascii(0, 512).trimStart().toLowerCase();
  if (
    text.startsWith('<svg') ||
    ((text.startsWith('<?xml') || text.startsWith('<!--')) && text.includes('<svg'))
  ) {
    return 'image/svg+xml';
  }
  return null;
}

async function toFetchedImage(blob: Blob | null): Promise<FetchedImage | null> {
  if (!blob || blob.size === 0) return null;
  const mime = await sniffImageMime(blob);
  return mime ? {blob, mime} : null;
}

/** 读取从页面拖入 / 右键菜单传入的图片内容，并校验确实是图片。 */
export async function fetchPrefillBlob(
  src: string,
  dataUrl?: string
): Promise<FetchedImage | null> {
  try {
    const response = await fetch(dataUrl || src);
    if (response.ok) {
      const image = await toFetchedImage(await response.blob());
      if (image) return image;
    }
  } catch {
    // 跨域图片继续走后台兜底
  }

  try {
    const chrome = (
      globalThis as {
        chrome?: {
          runtime?: {
            sendMessage(message: unknown): Promise<
              {ok?: boolean; dataUrl?: string} | undefined
            >;
          };
        };
      }
    ).chrome;
    const result = await chrome?.runtime?.sendMessage({type: 'filehub:fetch-image', src});
    if (result?.ok && result.dataUrl) {
      const response = await fetch(result.dataUrl);
      const image = await toFetchedImage(await response.blob());
      if (image) return image;
    }
  } catch {
    // ignore
  }

  return null;
}

export function mimeExtension(type: string): string {
  const sub = (type.split('/')[1] || 'png').toLowerCase();
  if (sub === 'jpeg') return 'jpg';
  if (sub === 'svg+xml') return 'svg';
  return sub.replace(/[^a-z0-9]/g, '') || 'png';
}

/** 监听登录态 / 后端地址变化。 */
export function subscribeAuthChanges(listener: () => void): () => void {
  const storage = chromeStorage();
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONFIG_KEY || event.key === SESSION_KEY) {
      listener();
    }
  };
  window.addEventListener('storage', onStorage);

  let onChanged: StorageChangeListener | null = null;
  if (storage?.onChanged) {
    onChanged = (changes, area) => {
      if (area !== 'local') return;
      if (CONFIG_KEY in changes || SESSION_KEY in changes) listener();
    };
    storage.onChanged.addListener(onChanged);
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    if (onChanged) storage?.onChanged?.removeListener(onChanged);
  };
}

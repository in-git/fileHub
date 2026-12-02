import type { ApiRequestLog, BackendConfig, UploadProgressCallback } from '@/src/types/fileSystem';

export class HttpApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly endpoint: string
  ) {
    super(message);
    this.name = 'HttpApiError';
  }
}

export type RequestLogListener = (log: ApiRequestLog) => void;

export class HttpClient {
  private config: BackendConfig;
  private listeners = new Set<RequestLogListener>();

  constructor(config: BackendConfig) {
    this.config = config;
  }

  updateConfig(next: BackendConfig) {
    this.config = next;
  }

  getConfig(): BackendConfig {
    return this.config;
  }

  subscribeLogs(listener: RequestLogListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emitLog(log: ApiRequestLog) {
    this.listeners.forEach((fn) => fn(log));
  }

  private buildUrl(path: string, query?: Record<string, string | undefined | null>): string {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${base}${normalizedPath}`, window.location.origin);
    if (query) {
      Object.entries(query).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          url.searchParams.set(key, val);
        }
      });
    }
    const sharecode = this.config.sharecode.trim();
    if (sharecode) {
      url.searchParams.set('sharecode', sharecode);
    }
    return base.startsWith('http') ? url.toString() : `${url.pathname}${url.search}`;
  }

  private buildHeaders(extra?: Record<string, string>): HeadersInit {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...extra,
    };
    headers['X-Access-Mode'] = this.config.accessMode;
    if (this.config.authToken.trim()) {
      headers['X-Auth-Token'] = this.config.authToken.trim();
    }
    return headers;
  }

  async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options?: {
      body?: unknown;
      query?: Record<string, string | undefined | null>;
    }
  ): Promise<T> {
    const started = performance.now();
    const url = this.buildUrl(path, options?.query);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers: this.buildHeaders(),
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const durationMs = Math.round(performance.now() - started);
      this.emitLog({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        method,
        endpoint: url,
        adapter: 'rest',
        status: response.status,
        durationMs,
        summary: response.ok ? 'OK' : response.statusText || 'Request failed',
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new HttpApiError(
          response.status,
          text || `HTTP ${response.status} (${response.statusText})`,
          url
        );
      }

      if (response.status === 204) {
        return undefined as T;
      }

      const json = await response.json();
      return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
    } catch (err) {
      const durationMs = Math.round(performance.now() - started);
      if (!(err instanceof HttpApiError)) {
        this.emitLog({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          method,
          endpoint: url,
          adapter: 'rest',
          status: 0,
          durationMs,
          summary: err instanceof Error ? err.message : 'Network error',
        });
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }

  uploadMultipart<T>(
    path: string,
    formData: FormData,
    fileNamesLabel: string,
    onProgress?: UploadProgressCallback
  ): Promise<T> {
    const started = performance.now();
    const url = this.buildUrl(path);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.timeout = this.config.timeoutMs;

      if (this.config.authToken.trim()) {
        xhr.setRequestHeader('X-Auth-Token', this.config.authToken.trim());
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          const percent = Math.round((evt.loaded / evt.total) * 100);
          onProgress(fileNamesLabel, percent);
        }
      };

      xhr.onload = () => {
        const durationMs = Math.round(performance.now() - started);
        this.emitLog({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          method: 'POST',
          endpoint: url,
          adapter: 'rest',
          status: xhr.status,
          durationMs,
          summary: `Upload ${fileNamesLabel}`,
        });
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText);
            resolve((parsed && 'data' in parsed ? parsed.data : parsed) as T);
          } catch {
            resolve(undefined as T);
          }
        } else {
          reject(new HttpApiError(xhr.status, xhr.responseText || `Upload failed (${xhr.status})`, url));
        }
      };

      xhr.onerror = () => {
        reject(new HttpApiError(0, '网络错误，无法连接上传接口', url));
      };

      xhr.send(formData);
    });
  }
}

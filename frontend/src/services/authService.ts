import smCrypto from 'sm-crypto';
import { serviceRegistry } from '@/src/services/serviceRegistry';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

interface Handshake {
  publicKey: string;
  nonce: string;
  keyId: string;
  expiresIn: number;
}

const SESSION_KEY = 'finder_auth_session_v1';

function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.token && parsed?.user ? parsed : null;
  } catch {
    return null;
  }
}

class AuthService {
  private session: AuthSession | null = loadSession();
  private listeners = new Set<() => void>();

  getSession(): AuthSession | null {
    return this.session;
  }

  getAccessMode(): 'local' | 'account' {
    return serviceRegistry.getConfig().accessMode === 'account' ? 'account' : 'local';
  }

  isLoginRequired(): boolean {
    return this.getAccessMode() === 'account';
  }

  getBaseUrl(): string {
    const configured = serviceRegistry.getConfig().baseUrl;
    return (import.meta.env.VITE_API_BASE_URL || configured || '').replace(/\/+$/, '');
  }

  isConfigured(): boolean {
    const config = serviceRegistry.getConfig();
    return config.adapterMode === 'rest' && Boolean(this.getBaseUrl());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  private buildUrl(path: string): string {
    const base = this.getBaseUrl();
    if (!base) return path;
    const url = new URL(`${base}${path}`);
    const sharecode = serviceRegistry.getConfig().sharecode.trim();
    if (sharecode) {
      url.searchParams.set('sharecode', sharecode);
    }
    return url.toString();
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    const headers = new Headers(init?.headers);
    headers.set('X-Access-Mode', this.getAccessMode());
    if (this.session?.token) {
      // 部分网关会覆盖 Authorization，因此额外带上自定义头
      headers.set('X-Auth-Token', this.session.token);
    }
    try {
      response = await fetch(this.buildUrl(path), { ...init, headers });
    } catch {
      throw new Error('无法连接后端服务，请确认 npm run dev 已启动');
    }
    if (!response.ok) {
      const message = await response.text().catch(() => '');
      const isHtml = (response.headers.get('content-type') || '').includes('text/html');
      if (isHtml) {
        throw new Error(
          `请求被网关拒绝 (HTTP ${response.status})，请检查后端地址与访问码 sharecode 是否正确`
        );
      }
      const error = new Error(message || `请求失败 (HTTP ${response.status})`) as Error & {
        status?: number;
      };
      error.status = response.status;
      throw error;
    }
    const json = await response.json();
    return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
  }

  private async encryptCredentials(username: string, password: string): Promise<string> {
    const handshake = await this.request<Handshake>('/api/v1/auth/handshake');
    const plain = JSON.stringify({ username, password, nonce: handshake.nonce });
    return smCrypto.sm2.doEncrypt(plain, handshake.publicKey, 1);
  }

  private postAuth(path: string, payload: string): Promise<AuthSession> {
    return this.request<AuthSession>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload }),
    });
  }

  async login(username: string, password: string): Promise<AuthSession> {
    const payload = await this.encryptCredentials(username.trim(), password);
    const session = await this.postAuth('/api/v1/auth/login', payload);
    this.apply(session);
    return session;
  }

  async register(username: string, password: string): Promise<AuthSession> {
    const payload = await this.encryptCredentials(username.trim(), password);
    const session = await this.postAuth('/api/v1/auth/register', payload);
    this.apply(session);
    return session;
  }

  async verify(): Promise<void> {
    if (!this.session) return;
    await this.request('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${this.session.token}` },
    });
  }

  async updateDisplayName(displayName: string): Promise<AuthUser> {
    if (!this.session) throw new Error('未登录');
    const data = await this.request<{ user: AuthUser }>('/api/v1/auth/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.session.token}`,
      },
      body: JSON.stringify({ displayName }),
    });
    this.apply({ ...this.session, user: data.user });
    return data.user;
  }

  async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    if (!this.session) throw new Error('未登录');
    const handshake = await this.request<Handshake>('/api/v1/auth/handshake');
    const plain = JSON.stringify({ oldPassword, newPassword, nonce: handshake.nonce });
    const payload = smCrypto.sm2.doEncrypt(plain, handshake.publicKey, 1);
    await this.request('/api/v1/auth/password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.session.token}`,
      },
      body: JSON.stringify({ payload }),
    });
  }

  syncRegistry() {
    const baseUrl = this.getBaseUrl();
    if (!baseUrl) return;
    const useToken = this.isLoginRequired() && Boolean(this.session);
    const authToken = useToken ? this.session!.token : '';
    const config = serviceRegistry.getConfig();
    if (
      config.adapterMode === 'rest' &&
      config.baseUrl === baseUrl &&
      config.authToken === authToken
    ) {
      return;
    }
    serviceRegistry.updateConfig({ adapterMode: 'rest', baseUrl, authToken });
  }

  /** 本地模式清除登录态，账号模式由登录界面完成登录 */
  switchAccessMode(mode: 'local' | 'account') {
    if (mode === 'local') {
      this.logout();
      serviceRegistry.updateConfig({ accessMode: 'local', authToken: '' });
    } else {
      serviceRegistry.updateConfig({ accessMode: 'account' });
    }
  }

  /** 应用来自插件同步的会话，不改动触发回写 */
  applyExternalSession(session: AuthSession | null) {
    if (this.getAccessMode() === 'local') session = null;
    if (JSON.stringify(this.session) === JSON.stringify(session)) return;
    this.session = session;
    try {
      if (session) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // ignore
    }
    if (session) {
      this.syncRegistry();
    } else {
      serviceRegistry.updateConfig({ authToken: '' });
    }
    this.notify();
  }

  logout() {
    this.session = null;
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    serviceRegistry.updateConfig({ authToken: '' });
    this.notify();
  }

  /** 生成文件扫码分享 Token，7 天内有效 */
  async createShareToken(nodeId: string): Promise<{ token: string; expiresIn: number }> {
    return this.request<{ token: string; expiresIn: number }>(
      `/api/v1/files/${encodeURIComponent(nodeId)}/share-token`,
      { method: 'POST' }
    );
  }

  /** 清空后端数据并重置本地/插件配置，随后重新加载页面 */
  async resetAll(): Promise<void> {
    const base = this.getBaseUrl();
    if (!base) throw new Error('后端地址未配置');
    const url = new URL(`${base}/api/v1/reset`);
    const sharecode = serviceRegistry.getConfig().sharecode.trim();
    if (sharecode) url.searchParams.set('sharecode', sharecode);

    const headers = new Headers();
    headers.set('X-Access-Mode', this.getAccessMode());
    if (this.session?.token) headers.set('X-Auth-Token', this.session.token);

    const response = await fetch(url.toString(), { method: 'POST', headers });
    if (!response.ok) {
      throw new Error((await response.text().catch(() => '')) || '重置失败');
    }

    const keys = [
      'finder_backend_config_v1',
      'finder_auth_session_v1',
      'finder_theme_mode',
      'finder_view_mode_v1',
      'finder_vfs_nodes_v3',
      'finder_vfs_contents_v2',
    ];
    keys.forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    });

    const chromeStorage = (
      globalThis as unknown as {
        chrome?: { storage?: { local?: { remove?: (keys: string[]) => void } } };
      }
    ).chrome?.storage?.local;
    chromeStorage?.remove?.(['finder_backend_config_v1', 'finder_auth_session_v1']);

    window.location.reload();
  }

  private apply(session: AuthSession) {
    this.session = session;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore
    }
    this.syncRegistry();
    this.notify();
  }
}

export const authService = new AuthService();

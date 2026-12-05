import { HttpClient } from '@/src/services/httpClient';
import type { IFileSystemService } from '@/src/services/IFileSystemService';
import { LocalFileSystemService } from '@/src/services/localFileSystemService';
import { NativeFileSystemService } from '@/src/services/nativeFileSystemService';
import { RestFileSystemService } from '@/src/services/restFileSystemService';
import type { ApiRequestLog, BackendConfig } from '@/src/types/fileSystem';
import { isTauriDesktop } from '@/src/utils/tauriWindow';

const CONFIG_KEY = 'finder_backend_config_v1';

export const DEFAULT_API_BASE = 'http://localhost:51837';

const DEFAULT_CONFIG: BackendConfig = {
  adapterMode: 'rest',
  accessMode: 'local',
  baseUrl: import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE,
  sharecode: '',
  authToken: '',
  timeoutMs: 15000,
};

/** 兼容旧配置：强制使用 REST 后端、拆出 sharecode、迁移旧端口、默认本地模式 */
function normalizeConfig(config: BackendConfig): BackendConfig {
  const legacyBase = config.baseUrl || '';
  const migratedBase = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]):8080(\/|$)/i.test(legacyBase)
    ? legacyBase.replace(':8080', ':51837')
    : legacyBase;
  const normalized: BackendConfig = {
    ...config,
    adapterMode: 'rest',
    accessMode: config.accessMode === 'account' ? 'account' : 'local',
    // 允许用户显式留空后端地址（同源 / 后续再配置），不要强制回填默认地址
    baseUrl: migratedBase,
  };
  try {
    const url = new URL(normalized.baseUrl);
    const code = url.searchParams.get('sharecode') || normalized.sharecode;
    url.search = '';
    url.hash = '';
    return {
      ...normalized,
      baseUrl: url.toString().replace(/\/+$/, ''),
      sharecode: code.trim(),
    };
  } catch {
    return normalized;
  }
}

function loadConfig(): BackendConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      return normalizeConfig({ ...DEFAULT_CONFIG, ...JSON.parse(raw) });
    }
  } catch {
    // ignore
  }
  return DEFAULT_CONFIG;
}

class ServiceRegistry {
  private config: BackendConfig;
  readonly httpClient: HttpClient;
  readonly localService: LocalFileSystemService;
  readonly restService: RestFileSystemService;
  readonly nativeService: NativeFileSystemService | null;
  private logs: ApiRequestLog[] = [];
  private listeners = new Set<() => void>();
  private configListeners = new Set<(config: BackendConfig) => void>();

  constructor() {
    this.config = loadConfig();
    this.httpClient = new HttpClient(this.config);
    this.localService = new LocalFileSystemService(this.httpClient);
    this.restService = new RestFileSystemService(this.httpClient);
    this.nativeService = isTauriDesktop() ? new NativeFileSystemService() : null;

    this.httpClient.subscribeLogs((entry) => {
      this.logs = [entry, ...this.logs].slice(0, 60);
      this.notify();
    });
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getConfig(): BackendConfig {
    return this.config;
  }

  subscribeConfig(listener: (config: BackendConfig) => void): () => void {
    this.configListeners.add(listener);
    return () => this.configListeners.delete(listener);
  }

  private notifyConfig() {
    this.configListeners.forEach((fn) => fn(this.config));
  }

  updateConfig(patch: Partial<BackendConfig>) {
    this.config = { ...this.config, ...patch };
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } catch {
      // ignore
    }
    this.httpClient.updateConfig(this.config);
    this.notify();
    this.notifyConfig();
  }

  /** 恢复默认连接配置，不影响后端文件数据。 */
  resetConfig() {
    try {
      localStorage.removeItem(CONFIG_KEY);
    } catch {
      // ignore
    }
    this.config = { ...DEFAULT_CONFIG };
    this.httpClient.updateConfig(this.config);
    this.notify();
    this.notifyConfig();
  }

  /** 应用来自插件（chrome.storage）的配置，不改动触发回写 */
  applySyncedConfig(config: BackendConfig) {
    const next = normalizeConfig({ ...DEFAULT_CONFIG, ...config });
    const current = this.config;
    if (
      next.adapterMode === current.adapterMode &&
      next.accessMode === current.accessMode &&
      next.baseUrl === current.baseUrl &&
      next.sharecode === current.sharecode &&
      next.authToken === current.authToken &&
      next.timeoutMs === current.timeoutMs
    ) {
      return;
    }
    this.config = next;
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    this.httpClient.updateConfig(next);
    this.notify();
    this.notifyConfig();
  }

  getActiveService(): IFileSystemService {
    if (this.nativeService) return this.nativeService;
    return this.config.adapterMode === 'rest' ? this.restService : this.localService;
  }

  getLogs(): ApiRequestLog[] {
    return this.logs;
  }

  clearLogs() {
    this.logs = [];
    this.notify();
  }
}

export const serviceRegistry = new ServiceRegistry();

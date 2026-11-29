import { HttpClient } from '@/src/services/httpClient';
import type { IFileSystemService } from '@/src/services/IFileSystemService';
import { LocalFileSystemService } from '@/src/services/localFileSystemService';
import { RestFileSystemService } from '@/src/services/restFileSystemService';
import type { ApiRequestLog, BackendConfig } from '@/src/types/fileSystem';

const CONFIG_KEY = 'finder_backend_config_v1';

const DEFAULT_CONFIG: BackendConfig = {
  adapterMode: import.meta.env.VITE_API_BASE_URL ? 'rest' : 'local',
  baseUrl: import.meta.env.VITE_API_BASE_URL || '',
  sharecode: '',
  authToken: '',
  timeoutMs: 15000,
};

/** 兼容旧配置：baseUrl 中带 ?sharecode=... 时拆出来，避免路径拼接错误 */
function normalizeConfig(config: BackendConfig): BackendConfig {
  try {
    const url = new URL(config.baseUrl);
    const code = url.searchParams.get('sharecode') || config.sharecode;
    url.search = '';
    url.hash = '';
    return {
      ...config,
      baseUrl: url.toString().replace(/\/+$/, ''),
      sharecode: code.trim(),
    };
  } catch {
    return config;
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
  private logs: ApiRequestLog[] = [];
  private listeners = new Set<() => void>();
  private configListeners = new Set<(config: BackendConfig) => void>();

  constructor() {
    this.config = loadConfig();
    this.httpClient = new HttpClient(this.config);
    this.localService = new LocalFileSystemService(this.httpClient);
    this.restService = new RestFileSystemService(this.httpClient);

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

  /** 应用来自插件（chrome.storage）的配置，不改动触发回写 */
  applySyncedConfig(config: BackendConfig) {
    const next = normalizeConfig({ ...DEFAULT_CONFIG, ...config });
    const current = this.config;
    if (
      next.adapterMode === current.adapterMode &&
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

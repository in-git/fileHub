import { HttpClient } from '@/src/services/httpClient';
import type { IFileSystemService } from '@/src/services/IFileSystemService';
import { LocalFileSystemService } from '@/src/services/localFileSystemService';
import { RestFileSystemService } from '@/src/services/restFileSystemService';
import type { ApiRequestLog, BackendConfig } from '@/src/types/fileSystem';

const CONFIG_KEY = 'finder_backend_config_v1';

const DEFAULT_CONFIG: BackendConfig = {
  adapterMode: import.meta.env.VITE_API_BASE_URL ? 'rest' : 'local',
  baseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080',
  authToken: '',
  timeoutMs: 15000,
};

function loadConfig(): BackendConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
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

  updateConfig(patch: Partial<BackendConfig>) {
    this.config = { ...this.config, ...patch };
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } catch {
      // ignore
    }
    this.httpClient.updateConfig(this.config);
    this.notify();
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

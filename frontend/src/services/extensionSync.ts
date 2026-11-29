import { authService, type AuthSession } from '@/src/services/authService';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { BackendConfig } from '@/src/types/fileSystem';

const CONFIG_KEY = 'finder_backend_config_v1';
const SESSION_KEY = 'finder_auth_session_v1';

interface SyncSnapshot {
  config?: BackendConfig | null;
  session?: AuthSession | null;
}

interface ChromeStorageArea {
  get(keys: string[], callback: (items: Record<string, unknown>) => void): void;
  set(items: Record<string, unknown>): void;
  onChanged?: {
    addListener(
      callback: (changes: Record<string, { newValue?: unknown }>, area: string) => void
    ): void;
  };
}

const extensionStorage: ChromeStorageArea | null =
  (globalThis as unknown as { chrome?: { storage?: { local?: ChromeStorageArea } } }).chrome?.storage
    ?.local ?? null;

let applying = false;
let lastSignature = '';

function signature(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function readLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function readSnapshot(): { config: BackendConfig | null; session: AuthSession | null } {
  return {
    config: readLocal<BackendConfig>(CONFIG_KEY),
    session: readLocal<AuthSession>(SESSION_KEY),
  };
}

function publish() {
  if (applying) return;
  const snapshot = readSnapshot();
  const next = signature(snapshot);
  if (next === lastSignature) return;
  lastSignature = next;
  if (extensionStorage) {
    extensionStorage.set({ [CONFIG_KEY]: snapshot.config, [SESSION_KEY]: snapshot.session });
  } else {
    window.postMessage(
      { type: 'filehub:sync-update', config: snapshot.config, session: snapshot.session },
      '*'
    );
  }
}

function applySnapshot(snapshot: SyncSnapshot) {
  applying = true;
  try {
    if (snapshot.config) {
      serviceRegistry.applySyncedConfig(snapshot.config);
    }
    if (snapshot.session !== undefined) {
      authService.applyExternalSession(snapshot.session ?? null);
    }
  } finally {
    applying = false;
  }
}

function handleRemote(remote: SyncSnapshot) {
  const local = readSnapshot();
  const hasConfig = remote.config !== undefined && remote.config !== null;
  const hasSession = remote.session !== undefined;

  if (!hasConfig && !hasSession) {
    lastSignature = signature(local);
    publish();
    return;
  }

  const nextConfig = hasConfig ? remote.config : local.config;
  const nextSession = hasSession ? remote.session : local.session;
  const next = signature({ config: nextConfig ?? null, session: nextSession ?? null });
  const current = signature({ config: local.config ?? null, session: local.session ?? null });
  if (next === current) {
    lastSignature = next;
    return;
  }
  lastSignature = next;
  applySnapshot({
    config: hasConfig ? (remote.config as BackendConfig) : undefined,
    session: hasSession ? (remote.session as AuthSession | null) : undefined,
  });
}

export function initExtensionSync() {
  serviceRegistry.subscribeConfig(publish);
  authService.subscribe(publish);

  if (extensionStorage) {
    extensionStorage.get([CONFIG_KEY, SESSION_KEY], (items) => {
      handleRemote({
        config: items[CONFIG_KEY] as BackendConfig | undefined,
        session: items[SESSION_KEY] as AuthSession | undefined,
      });
    });
    extensionStorage.onChanged?.addListener((changes, area) => {
      if (area !== 'local') return;
      const remote: SyncSnapshot = {};
      if (!(CONFIG_KEY in changes) && !(SESSION_KEY in changes)) return;
      if (CONFIG_KEY in changes) remote.config = changes[CONFIG_KEY].newValue as BackendConfig | null;
      if (SESSION_KEY in changes) remote.session = changes[SESSION_KEY].newValue as AuthSession | null;
      handleRemote(remote);
    });
    return;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data as (SyncSnapshot & { type?: string; source?: string }) | null;
    if (!data || data.type !== 'filehub:sync-state' || data.source !== 'filehub-extension') return;
    const remote: SyncSnapshot = {};
    if ('config' in data) remote.config = data.config;
    if ('session' in data) remote.session = data.session;
    handleRemote(remote);
  });
  window.postMessage({ type: 'filehub:sync-pull' }, '*');
}

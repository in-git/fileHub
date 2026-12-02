import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { FileNode } from '@/src/types/fileSystem';

type TauriInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

interface TauriInternals {
  __TAURI_INTERNALS__?: {
    invoke?: TauriInvoke;
  };
}

function getTauriInvoke(): TauriInvoke | null {
  const internals = (window as unknown as TauriInternals).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

/** 是否运行在桌面端（Tauri），只有桌面端才能把文件拖出到系统文件管理器。 */
export function canDragFilesToOs(): boolean {
  return getTauriInvoke() !== null;
}

/**
 * 把网盘文件作为原生文件拖到 Windows 资源管理器 / 桌面。
 * 必须在 dragstart 回调中同步调用：原生拖放依赖当前手势上下文，
 * 异步 await 之后再调用会导致 Windows 侧收不到拖拽。
 */
export function startFileDragToOs(nodes: FileNode[]): void {
  const invoke = getTauriInvoke();
  if (!invoke) return;

  const config = serviceRegistry.getConfig();
  if (config.adapterMode !== 'rest') return;
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  if (!base) return;

  const params = new URLSearchParams();
  if (config.sharecode.trim()) params.set('sharecode', config.sharecode.trim());
  if (config.authToken.trim()) params.set('token', config.authToken.trim());
  const query = params.toString();

  const files = nodes
    .filter((node) => node.kind === 'file' && !node.isTrashed)
    .map((node) => ({
      url: `${base}/api/v1/files/${encodeURIComponent(node.id)}/download${query ? `?${query}` : ''}`,
      name: node.name,
      size: node.size,
    }));
  if (files.length === 0) return;

  void invoke('start_file_drag', { files }).catch(() => {
    // 忽略拖出失败，保持界面无感
  });
}

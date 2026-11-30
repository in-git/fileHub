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

/** 把网盘文件作为原生文件拖到 Windows 资源管理器 / 桌面。 */
export function startFileDragToOs(nodes: FileNode[]): void {
  const invoke = getTauriInvoke();
  if (!invoke) return;

  const files = nodes.filter((node) => node.kind === 'file' && !node.isTrashed);
  if (files.length === 0) return;
  if (serviceRegistry.getConfig().adapterMode !== 'rest') return;

  const service = serviceRegistry.restService;
  void Promise.all(
    files.map(async (node) => {
      try {
        const url = await service.getPreviewUrl(node.id);
        if (!/^https?:\/\//i.test(url)) return null;
        return { url, name: node.name, size: node.size };
      } catch {
        return null;
      }
    })
  )
    .then((entries) => {
      const valid = entries.filter(
        (entry): entry is { url: string; name: string; size: number } => entry !== null
      );
      if (valid.length === 0) return;
      void invoke('start_file_drag', { files: valid }).catch(() => {
        // 忽略拖出失败，保持界面无感
      });
    })
    .catch(() => {
      // ignore
    });
}

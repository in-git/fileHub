import { startDrag } from '@crabnebula/tauri-plugin-drag';
import type { FileNode } from '@/src/types/fileSystem';

type TauriInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

interface TauriInternals {
  __TAURI_INTERNALS__?: {
    invoke?: TauriInvoke;
  };
}

interface PreparedDragFiles {
  token: string;
  paths: string[];
}

function getTauriInvoke(): TauriInvoke | null {
  const internals = (window as unknown as TauriInternals).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

/** 是否运行在桌面端（Tauri），只有桌面端才能把文件拖出到系统文件管理器。 */
export function canDragFilesToOs(): boolean {
  return getTauriInvoke() !== null;
}

let dragActive = false;
let preparedKey = '';
let preparedPaths: string[] = [];
let preparedToken = '';
let prepareCleanupTimer: ReturnType<typeof setTimeout> | null = null;

function fileIds(nodes: FileNode[]): string[] {
  return nodes
    .filter((node) => node.kind === 'file' && !node.isTrashed)
    .map((node) => node.id);
}

function keyOf(ids: string[]): string {
  return [...ids].sort().join('\u0000');
}

function clearPrepareTimer(): void {
  if (prepareCleanupTimer !== null) {
    clearTimeout(prepareCleanupTimer);
    prepareCleanupTimer = null;
  }
}

function cleanupPrepared(token: string): void {
  if (!token) return;
  const invoke = getTauriInvoke();
  if (invoke) void invoke('cleanup_file_drag', { token }).catch(() => {});
}

function resetPrepared(): void {
  preparedKey = '';
  preparedPaths = [];
  preparedToken = '';
}

/**
 * 在 pointerdown 时异步准备带原始文件名的临时文件。
 * dragstart 里不能再 await，所以真实路径必须提前准备好。
 */
export function prepareFileDragToOs(nodes: FileNode[]): void {
  if (dragActive) return;
  const invoke = getTauriInvoke();
  if (!invoke) return;

  const ids = fileIds(nodes);
  if (ids.length === 0) return;

  const key = keyOf(ids);
  if (key === preparedKey && preparedPaths.length > 0) return;

  clearPrepareTimer();
  cleanupPrepared(preparedToken);
  preparedKey = key;
  preparedPaths = [];
  preparedToken = '';

  void invoke('prepare_file_drag', { ids }).then(
    (result) => {
      if (key !== preparedKey) {
        const stale = result as PreparedDragFiles | undefined;
        if (stale?.token) cleanupPrepared(stale.token);
        return;
      }
      const prepared = result as PreparedDragFiles;
      preparedPaths = prepared.paths ?? [];
      preparedToken = prepared.token ?? '';

      clearPrepareTimer();
      prepareCleanupTimer = setTimeout(() => {
        if (key === preparedKey) {
          cleanupPrepared(preparedToken);
          resetPrepared();
        }
        prepareCleanupTimer = null;
      }, 30_000);
    },
    () => {
      // 准备失败时保持空路径，dragstart 会直接跳过原生拖出
    },
  );
}

/**
 * 在 dragstart 中同步调用：把已准备好的真实路径交给 Tauri 插件，
 * 由插件在正确的窗口线程里启动 Windows 原生拖放。
 */
export function startFileDragToOs(nodes: FileNode[]): void {
  if (dragActive) return;
  const ids = fileIds(nodes);
  if (ids.length === 0) return;
  if (keyOf(ids) !== preparedKey || preparedPaths.length === 0) return;

  const paths = preparedPaths;
  const token = preparedToken;
  clearPrepareTimer();
  dragActive = true;

  void startDrag(
    {
      item: paths,
      icon: '',
      mode: 'copy',
    },
    () => {
      dragActive = false;
      cleanupPrepared(token);
      if (keyOf(ids) === preparedKey) resetPrepared();
    },
  ).catch(() => {
    dragActive = false;
    cleanupPrepared(token);
    if (keyOf(ids) === preparedKey) resetPrepared();
  });
}

/**
 * 桌面端文件上传：前端只把本地文件路径交给 Rust，
 * 文件内容由 Tauri 侧读取并分片上传，不进入渲染进程、不走 multipart。
 */
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { FileNode } from '@/src/types/fileSystem';
import { isTauriDesktop } from '@/src/utils/tauriWindow';

export interface NativeUploadProgress {
  path: string;
  name: string;
  size: number;
  percent: number;
}

export type NativeDropPayload =
  | { type: 'enter' | 'over'; x: number; y: number }
  | { type: 'drop'; paths: string[]; x: number; y: number }
  | { type: 'leave' };

export function basenameOf(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || path;
}

export function isNativeUploadAvailable(): boolean {
  return isTauriDesktop();
}

/** 打开系统原生多选文件对话框，返回本地绝对路径。 */
export async function pickNativeFiles(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    directory: false,
    title: '选择要上传的文件',
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

/** 把路径列表交给 Rust 直传，进度通过 Tauri event 回传。 */
export async function uploadNativePaths(
  paths: string[],
  parentId: string | null,
  onProgress?: (event: NativeUploadProgress) => void
): Promise<FileNode[]> {
  if (paths.length === 0) return [];
  const config = serviceRegistry.getConfig();
  const unlisten = await getCurrentWebview().listen<NativeUploadProgress>(
    'filehub-upload-progress',
    (event) => onProgress?.(event.payload)
  );
  try {
    return await invoke<FileNode[]>('upload_native_files', {
      sources: paths.map((path) => ({ path })),
      options: {
        parent_id: parentId,
        base_url: config.baseUrl,
        access_mode: config.accessMode,
        auth_token: config.authToken,
        sharecode: config.sharecode,
      },
    });
  } finally {
    unlisten();
  }
}

/** 监听 Tauri 原生文件拖放；返回取消监听函数。 */
export async function listenNativeDrop(
  handler: (payload: NativeDropPayload) => void
): Promise<() => void> {
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'drop') {
      handler({ type: 'drop', paths: payload.paths, x: payload.position.x, y: payload.position.y });
    } else if (payload.type === 'leave') {
      handler({ type: 'leave' });
    } else {
      handler({ type: payload.type, x: payload.position.x, y: payload.position.y });
    }
  });
}

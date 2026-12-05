import type { IFileSystemService } from '@/src/services/IFileSystemService';
import type {
  CreateFileInput,
  CreateFolderInput,
  FileContentPayload,
  FileNode,
  ListDirectoryParams,
  StorageQuota,
  UploadProgressCallback,
} from '@/src/types/fileSystem';
import { invoke } from '@tauri-apps/api/core';
import { convertFileSrc } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isTauriDesktop } from '@/src/utils/tauriWindow';

/**
 * 桌面端原生服务：所有文件操作通过 Tauri IPC 交给内嵌 Rust 后端，
 * 不再经过 HTTP / Node 进程。
 */
export class NativeFileSystemService implements IFileSystemService {
  readonly adapterName = 'native' as const;

  private async call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    return invoke<T>(command, args);
  }

  listDirectory(params: ListDirectoryParams): Promise<FileNode[]> {
    return this.call('fs_list_directory', {
      parentId: params.parentId ?? 'root',
      special: params.special,
      search: params.search,
      sortBy: params.sortBy,
      sortOrder: params.sortOrder,
    });
  }

  getNodeById(nodeId: string): Promise<FileNode | null> {
    return this.call('fs_get_node', { id: nodeId });
  }

  getNodePath(nodeId: string | null): Promise<FileNode[]> {
    if (!nodeId) return Promise.resolve([]);
    return this.call('fs_get_path', { id: nodeId });
  }

  getFolderTree(): Promise<FileNode[]> {
    return this.call('fs_get_tree');
  }

  getFileContent(nodeId: string): Promise<FileContentPayload> {
    return this.call('fs_get_content', { id: nodeId });
  }

  async getPreviewUrl(nodeId: string): Promise<string> {
    if (!isTauriDesktop()) return '';
    const path = await this.call<string | null>('fs_storage_path', { id: nodeId });
    return path ? convertFileSrc(path) : '';
  }

  saveFileContent(
    nodeId: string,
    content: string,
    encoding: 'utf-8' | 'data-url' = 'utf-8'
  ): Promise<FileNode> {
    return this.call('fs_save_content', { id: nodeId, content, encoding });
  }

  createFolder(input: CreateFolderInput): Promise<FileNode> {
    return this.call('fs_create_folder', {
      parentId: input.parentId ?? 'root',
      name: input.name,
    });
  }

  createFile(input: CreateFileInput): Promise<FileNode> {
    return this.call('fs_create_file', {
      parentId: input.parentId ?? 'root',
      name: input.name,
      content: input.content ?? '',
      mimeType: (input as CreateFileInput & { mimeType?: string }).mimeType,
      encoding: (input as CreateFileInput & { encoding?: string }).encoding ?? 'utf-8',
    });
  }

  renameNode(nodeId: string, newName: string): Promise<FileNode> {
    return this.call('fs_rename', { id: nodeId, name: newName });
  }

  duplicateNodes(nodeIds: string[]): Promise<FileNode[]> {
    return this.call('fs_duplicate', { ids: nodeIds });
  }

  moveNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    return this.call('fs_move', { ids: nodeIds, targetParentId });
  }

  copyNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    return this.call('fs_copy', { ids: nodeIds, targetParentId });
  }

  moveToTrash(nodeIds: string[]): Promise<void> {
    return this.call('fs_trash', { ids: nodeIds });
  }

  restoreFromTrash(nodeIds: string[]): Promise<void> {
    return this.call('fs_restore', { ids: nodeIds });
  }

  permanentlyDelete(nodeIds: string[]): Promise<void> {
    return this.call('fs_delete', { ids: nodeIds });
  }

  emptyTrash(): Promise<void> {
    return this.call('fs_empty_trash');
  }

  /** 桌面端上传：Tauri 注入的 File.path 提供绝对路径，直接交给 Rust。 */
  async uploadFiles(
    parentId: string | null,
    files: File[],
    onProgress?: UploadProgressCallback
  ): Promise<FileNode[]> {
    const paths = files
      .map((file) => (file as File & { path?: string }).path)
      .filter((path): path is string => Boolean(path));
    if (paths.length === 0) return [];
    return invoke<FileNode[]>('upload_native_files', {
      paths,
      parent_id: parentId,
    });
  }

  async downloadNode(nodeId: string): Promise<void> {
    const node = await this.getNodeById(nodeId);
    const target = await save({
      title: '保存到本地',
      defaultPath: node?.name || 'download',
    });
    if (!target) return;
    await this.call('fs_download', { id: nodeId, targetPath: target });
  }

  compressNodes(
    nodeIds: string[],
    parentId: string | null,
    archiveName?: string
  ): Promise<FileNode> {
    return this.call('fs_compress', { ids: nodeIds, parentId, archiveName });
  }

  extractArchive(nodeId: string): Promise<FileNode> {
    return this.call('fs_extract', { id: nodeId });
  }

  toggleFavorite(nodeIds: string[], starred: boolean): Promise<FileNode[]> {
    return this.call('fs_favorite', { ids: nodeIds, starred });
  }

  updateNotes(nodeId: string, notes: string): Promise<FileNode> {
    return this.call('fs_notes', { id: nodeId, notes });
  }

  searchNodes(query: string): Promise<FileNode[]> {
    return this.call('fs_search', { query });
  }

  getStorageQuota(): Promise<StorageQuota> {
    return this.call('fs_quota');
  }

  /** 监听 Rust 上传进度事件。 */
  onUploadProgress(handler: (event: { path: string; name: string; size: number; percent: number }) => void): Promise<() => void> {
    return getCurrentWebview().listen<{ path: string; name: string; size: number; percent: number }>(
      'filehub-upload-progress',
      (event) => handler(event.payload)
    );
  }
}

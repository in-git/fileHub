import type { IFileSystemService } from '@/src/services/IFileSystemService';
import type { HttpClient } from '@/src/services/httpClient';
import type {
  CreateFileInput,
  CreateFolderInput,
  FileContentPayload,
  FileNode,
  ListDirectoryParams,
  StorageQuota,
  UploadProgressCallback,
} from '@/src/types/fileSystem';

/**
 * Production REST API adapter implementing IFileSystemService.
 * Connects directly to your backend server using the configured baseUrl & Bearer token.
 */
export class RestFileSystemService implements IFileSystemService {
  readonly adapterName = 'rest' as const;

  constructor(private readonly client: HttpClient) {}

  listDirectory(params: ListDirectoryParams): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('GET', '/api/v1/files', {
      query: {
        parentId: params.parentId ?? 'root',
        special: params.special,
        search: params.search,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
      },
    });
  }

  getNodeById(nodeId: string): Promise<FileNode | null> {
    return this.client.request<FileNode | null>('GET', `/api/v1/files/${encodeURIComponent(nodeId)}`);
  }

  getNodePath(nodeId: string | null): Promise<FileNode[]> {
    if (!nodeId) return Promise.resolve([]);
    return this.client.request<FileNode[]>(
      'GET',
      `/api/v1/files/${encodeURIComponent(nodeId)}/path`
    );
  }

  getFolderTree(): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('GET', '/api/v1/files/tree');
  }

  getFileContent(nodeId: string): Promise<FileContentPayload> {
    return this.client.request<FileContentPayload>(
      'GET',
      `/api/v1/files/${encodeURIComponent(nodeId)}/content`
    );
  }

  getPreviewUrl(nodeId: string): Promise<string> {
    const config = this.client.getConfig();
    const base = config.baseUrl.trim().replace(/\/+$/, '');
    const params = new URLSearchParams();
    if (config.sharecode.trim()) params.set('sharecode', config.sharecode.trim());
    if (config.authToken.trim()) params.set('token', config.authToken.trim());
    const query = params.toString();
    return Promise.resolve(
      `${base}/api/v1/files/${encodeURIComponent(nodeId)}/download${query ? `?${query}` : ''}`
    );
  }

  saveFileContent(
    nodeId: string,
    content: string,
    encoding: 'utf-8' | 'data-url' = 'utf-8'
  ): Promise<FileNode> {
    return this.client.request<FileNode>(
      'PUT',
      `/api/v1/files/${encodeURIComponent(nodeId)}/content`,
      {
        body: { content, encoding },
      }
    );
  }

  createFolder(input: CreateFolderInput): Promise<FileNode> {
    return this.client.request<FileNode>('POST', '/api/v1/folders', { body: input });
  }

  createFile(input: CreateFileInput): Promise<FileNode> {
    return this.client.request<FileNode>('POST', '/api/v1/files', { body: input });
  }

  renameNode(nodeId: string, newName: string): Promise<FileNode> {
    return this.client.request<FileNode>(
      'PATCH',
      `/api/v1/files/${encodeURIComponent(nodeId)}/rename`,
      { body: { name: newName } }
    );
  }

  duplicateNodes(nodeIds: string[]): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('POST', '/api/v1/files/duplicate', {
      body: { nodeIds },
    });
  }

  moveNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('POST', '/api/v1/files/move', {
      body: { nodeIds, targetParentId },
    });
  }

  copyNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('POST', '/api/v1/files/copy', {
      body: { nodeIds, targetParentId },
    });
  }

  moveToTrash(nodeIds: string[]): Promise<void> {
    return this.client.request<void>('POST', '/api/v1/files/trash', {
      body: { nodeIds },
    });
  }

  restoreFromTrash(nodeIds: string[]): Promise<void> {
    return this.client.request<void>('POST', '/api/v1/files/restore', {
      body: { nodeIds },
    });
  }

  permanentlyDelete(nodeIds: string[]): Promise<void> {
    return this.client.request<void>('DELETE', '/api/v1/files', {
      body: { nodeIds },
    });
  }

  emptyTrash(): Promise<void> {
    return this.client.request<void>('DELETE', '/api/v1/trash');
  }

  uploadFiles(
    parentId: string | null,
    files: File[],
    onProgress?: UploadProgressCallback
  ): Promise<FileNode[]> {
    const formData = new FormData();
    formData.append('parentId', parentId ?? 'root');
    files.forEach((file) => formData.append('files', file));
    return this.client.uploadMultipart<FileNode[]>(
      '/api/v1/files/upload',
      formData,
      files.map((f) => f.name).join(', '),
      onProgress
    );
  }

  async downloadNode(nodeId: string): Promise<void> {
    const config = this.client.getConfig();
    const base = config.baseUrl.replace(/\/+$/, '');
    const url = new URL(`${base}/api/v1/files/${encodeURIComponent(nodeId)}/download`);
    if (config.sharecode.trim()) {
      url.searchParams.set('sharecode', config.sharecode.trim());
    }
    const headers: Record<string, string> = {};
    if (config.authToken.trim()) {
      headers['X-Auth-Token'] = config.authToken.trim();
    }
    const resp = await fetch(url.toString(), { headers });
    if (!resp.ok) throw new Error(`下载失败: HTTP ${resp.status}`);
    const blob = await resp.blob();
    const node = await this.getNodeById(nodeId);
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = node?.name || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  }

  compressNodes(
    nodeIds: string[],
    parentId: string | null,
    archiveName?: string
  ): Promise<FileNode> {
    return this.client.request<FileNode>('POST', '/api/v1/files/compress', {
      body: { nodeIds, parentId, archiveName },
    });
  }

  extractArchive(nodeId: string): Promise<FileNode> {
    return this.client.request<FileNode>(
      'POST',
      `/api/v1/files/${encodeURIComponent(nodeId)}/extract`
    );
  }

  toggleFavorite(nodeIds: string[], starred: boolean): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('PATCH', '/api/v1/files/favorite', {
      body: { nodeIds, starred },
    });
  }

  updateNotes(nodeId: string, notes: string): Promise<FileNode> {
    return this.client.request<FileNode>(
      'PATCH',
      `/api/v1/files/${encodeURIComponent(nodeId)}/notes`,
      { body: { notes } }
    );
  }

  searchNodes(query: string): Promise<FileNode[]> {
    return this.client.request<FileNode[]>('GET', '/api/v1/files', {
      query: { search: query },
    });
  }

  getStorageQuota(): Promise<StorageQuota> {
    return this.client.request<StorageQuota>('GET', '/api/v1/storage/quota');
  }
}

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
 * Unified backend integration interface.
 * Implement this interface to connect any REST, GraphQL, WebDAV, or S3-backed server.
 */
export interface IFileSystemService {
  readonly adapterName: 'local' | 'rest' | 'native';

  /** List files and folders inside a directory or special smart view */
  listDirectory(params: ListDirectoryParams): Promise<FileNode[]>;

  /** Fetch single node metadata */
  getNodeById(nodeId: string): Promise<FileNode | null>;

  /** Resolve full ancestor breadcrumb path from root to nodeId */
  getNodePath(nodeId: string | null): Promise<FileNode[]>;

  /** Return nested folder tree for Move/Copy destination picker */
  getFolderTree(): Promise<FileNode[]>;

  /** Fetch raw/encoded content of a file for preview & editing */
  getFileContent(nodeId: string): Promise<FileContentPayload>;

  /** Resolve a browser-displayable URL (http/data) for image & video previews */
  getPreviewUrl(nodeId: string): Promise<string>;

  /** Persist edited file content (UTF-8 text or Data URL image/binary) */
  saveFileContent(
    nodeId: string,
    content: string,
    encoding?: 'utf-8' | 'data-url'
  ): Promise<FileNode>;

  /** Create a new folder */
  createFolder(input: CreateFolderInput): Promise<FileNode>;

  /** Create a new file */
  createFile(input: CreateFileInput): Promise<FileNode>;

  /** Rename a file or folder */
  renameNode(nodeId: string, newName: string): Promise<FileNode>;

  /** Duplicate one or more nodes in the same folder */
  duplicateNodes(nodeIds: string[]): Promise<FileNode[]>;

  /** Move one or more nodes to targetParentId */
  moveNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]>;

  /** Copy one or more nodes to targetParentId */
  copyNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]>;

  /** Soft delete to Trash */
  moveToTrash(nodeIds: string[]): Promise<void>;

  /** Restore nodes from Trash */
  restoreFromTrash(nodeIds: string[]): Promise<void>;

  /** Permanently delete nodes */
  permanentlyDelete(nodeIds: string[]): Promise<void>;

  /** Empty all items in Trash */
  emptyTrash(): Promise<void>;

  /** Upload real browser File objects */
  uploadFiles(
    parentId: string | null,
    files: File[],
    onProgress?: UploadProgressCallback
  ): Promise<FileNode[]>;

  /** Trigger browser download or return signed download URL */
  downloadNode(nodeId: string): Promise<void>;

  /** Compress selected nodes into a .zip archive node */
  compressNodes(nodeIds: string[], parentId: string | null, archiveName?: string): Promise<FileNode>;

  /** Extract a .zip archive node into a folder */
  extractArchive(nodeId: string): Promise<FileNode>;

  /** Toggle favorite star */
  toggleFavorite(nodeIds: string[], starred: boolean): Promise<FileNode[]>;

  /** Update Get Info notes */
  updateNotes(nodeId: string, notes: string): Promise<FileNode>;

  /** Global search across file system */
  searchNodes(query: string): Promise<FileNode[]>;

  /** Query workspace storage quota */
  getStorageQuota(): Promise<StorageQuota>;
}

/**
 * Standard REST API Endpoint Specification for backend teams
 */
export const BACKEND_API_SPEC = [
  { method: 'GET', path: '/api/v1/files', description: '目录列表 / 搜索 / 排序查询' },
  { method: 'GET', path: '/api/v1/files/tree', description: '获取目录树结构（用于移动/复制选择器）' },
  { method: 'GET', path: '/api/v1/files/:id', description: '获取文件或文件夹元数据' },
  { method: 'GET', path: '/api/v1/files/:id/path', description: '获取面包屑祖先路径' },
  { method: 'GET', path: '/api/v1/files/:id/content', description: '读取文件内容用于在线预览/编辑' },
  { method: 'PUT', path: '/api/v1/files/:id/content', description: '保存编辑后的文件内容' },
  { method: 'POST', path: '/api/v1/folders', description: '创建文件夹' },
  { method: 'POST', path: '/api/v1/files', description: '新建文件' },
  { method: 'POST', path: '/api/v1/files/upload', description: 'Multipart 文件上传（支持进度回调）' },
  { method: 'PATCH', path: '/api/v1/files/:id/rename', description: '重命名文件或文件夹' },
  { method: 'POST', path: '/api/v1/files/move', description: '批量移动文件/文件夹' },
  { method: 'POST', path: '/api/v1/files/copy', description: '批量复制文件/文件夹' },
  { method: 'POST', path: '/api/v1/files/duplicate', description: '创建副本' },
  { method: 'POST', path: '/api/v1/files/compress', description: '压缩为 ZIP 归档' },
  { method: 'POST', path: '/api/v1/files/:id/extract', description: '解压归档文件' },
  { method: 'PATCH', path: '/api/v1/files/favorite', description: '批量设置/取消星标收藏' },
  { method: 'POST', path: '/api/v1/files/trash', description: '移入废纸篓' },
  { method: 'POST', path: '/api/v1/files/restore', description: '从废纸篓放回原处' },
  { method: 'DELETE', path: '/api/v1/files', description: '彻底删除文件/文件夹' },
  { method: 'DELETE', path: '/api/v1/trash', description: '清空废纸篓' },
  { method: 'GET', path: '/api/v1/files/:id/download', description: '获取下载流或签名下载链接' },
  { method: 'GET', path: '/api/v1/storage/quota', description: '获取存储空间配额统计' },
] as const;

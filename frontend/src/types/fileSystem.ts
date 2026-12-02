export type NodeKind = 'folder' | 'file';

export type ViewMode = 'grid' | 'list' | 'media';

export type SortField = 'name' | 'updatedAt' | 'size' | 'kind';

export type SortOrder = 'asc' | 'desc';

export type FilePreviewCapability =
  | 'markdown'
  | 'code'
  | 'json'
  | 'text'
  | 'csv'
  | 'image'
  | 'audio'
  | 'video'
  | 'html'
  | 'pdf'
  | 'archive'
  | 'binary';

export interface FileNode {
  id: string;
  name: string;
  kind: NodeKind;
  parentId: string | null;
  extension?: string;
  mimeType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
  isStarred: boolean;
  isTrashed: boolean;
  trashedAt?: string | null;
  originalParentId?: string | null;
  permissions: string;
  owner: string;
  notes?: string;
  /** Optional inline/data URL or asset path for previews */
  thumbnailUrl?: string;
  /** Archive entry manifest for .zip files */
  archiveEntries?: Array<{ name: string; size: number; kind: NodeKind }>;
}

export interface FileContentPayload {
  nodeId: string;
  content: string;
  encoding: 'utf-8' | 'data-url' | 'base64';
  mimeType: string;
  etag?: string;
  updatedAt: string;
}

export interface ClipboardState {
  mode: 'copy' | 'cut';
  nodeIds: string[];
  sourceParentId: string | null;
}

export interface StorageQuota {
  usedBytes: number;
  totalBytes: number;
  fileCount: number;
  folderCount: number;
  trashBytes: number;
}

export type SpecialFolderId =
  | 'root'
  | 'recents'
  | 'starred'
  | 'trash';

export interface BackendConfig {
  adapterMode: 'local' | 'rest';
  /** 访问模式：local 免登录；account 需账号密码登录 */
  accessMode: 'local' | 'account';
  baseUrl: string;
  /** 网关访问码，非空时会以 ?sharecode=... 附加到每个请求 */
  sharecode: string;
  authToken: string;
  timeoutMs: number;
}

export interface ApiRequestLog {
  id: string;
  timestamp: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  endpoint: string;
  adapter: 'local' | 'rest';
  status: number;
  durationMs: number;
  summary: string;
}

export interface ListDirectoryParams {
  parentId: string | null;
  special?: SpecialFolderId;
  search?: string;
  sortBy?: SortField;
  sortOrder?: SortOrder;
}

export interface CreateFileInput {
  parentId: string | null;
  name: string;
  content?: string;
  mimeType?: string;
  encoding?: 'utf-8' | 'data-url';
}

export interface CreateFolderInput {
  parentId: string | null;
  name: string;
}

export type UploadProgressCallback = (fileName: string, percent: number) => void;

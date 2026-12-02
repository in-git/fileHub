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
import { getExtension, inferMimeType } from '@/src/utils/formatters';
import { createAmbientChordWavDataUrl } from '@/src/utils/fileParsers';

const STORAGE_NODES_KEY = 'finder_vfs_nodes_v3';
const STORAGE_CONTENTS_KEY = 'finder_vfs_contents_v2';
const TOTAL_QUOTA_BYTES = 15 * 1024 * 1024 * 1024; // 15 GB

interface SeedState {
  nodes: FileNode[];
  contents: Record<string, FileContentPayload>;
}

function createSeedData(): SeedState {
  return { nodes: [], contents: {} };
}

export class LocalFileSystemService implements IFileSystemService {
  readonly adapterName = 'local' as const;
  private nodes: FileNode[] = [];
  private contents: Record<string, FileContentPayload> = {};

  constructor(private readonly logger?: HttpClient) {
    this.load();
  }

  private logOp(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    endpoint: string,
    summary: string,
    startedAt: number
  ) {
    this.logger?.emitLog({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      method,
      endpoint,
      adapter: 'local',
      status: 200,
      durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      summary,
    });
  }

  private load() {
    try {
      const rawNodes = localStorage.getItem(STORAGE_NODES_KEY);
      const rawContents = localStorage.getItem(STORAGE_CONTENTS_KEY);
      if (rawNodes && rawContents) {
        this.nodes = JSON.parse(rawNodes);
        this.contents = JSON.parse(rawContents);
        return;
      }
    } catch {
      // fallback to seed
    }
    const seed = createSeedData();
    this.nodes = seed.nodes;
    this.contents = seed.contents;
    this.persist();
  }

  private persist() {
    try {
      localStorage.setItem(STORAGE_NODES_KEY, JSON.stringify(this.nodes));
      localStorage.setItem(STORAGE_CONTENTS_KEY, JSON.stringify(this.contents));
    } catch {
      // ignore storage quota overflow for large uploads in memory
    }
  }

  resetToDefaultSeed() {
    const seed = createSeedData();
    this.nodes = seed.nodes;
    this.contents = seed.contents;
    this.persist();
  }

  private ensureUniqueName(parentId: string | null, desiredName: string, excludeId?: string): string {
    const siblings = this.nodes.filter(
      (n) => !n.isTrashed && n.parentId === parentId && n.id !== excludeId
    );
    const existingNames = new Set(siblings.map((s) => s.name.toLowerCase()));
    if (!existingNames.has(desiredName.toLowerCase())) return desiredName;

    const dotIdx = desiredName.lastIndexOf('.');
    const hasExt = dotIdx > 0;
    const base = hasExt ? desiredName.slice(0, dotIdx) : desiredName;
    const ext = hasExt ? desiredName.slice(dotIdx) : '';

    let counter = 2;
    while (existingNames.has(`${base} ${counter}${ext}`.toLowerCase())) {
      counter++;
    }
    return `${base} ${counter}${ext}`;
  }

  private sortNodes(items: FileNode[], sortBy = 'name', sortOrder = 'asc'): FileNode[] {
    const dir = sortOrder === 'desc' ? -1 : 1;
    return [...items].sort((a, b) => {
      // Folders always first in Finder
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (sortBy === 'size') return (a.size - b.size) * dir;
      if (sortBy === 'updatedAt') {
        return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
      }
      if (sortBy === 'kind') {
        return (a.extension || a.kind).localeCompare(b.extension || b.kind, 'zh-CN') * dir;
      }
      return a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) * dir;
    });
  }

  async listDirectory(params: ListDirectoryParams): Promise<FileNode[]> {
    const t = performance.now();
    let result: FileNode[] = [];

    if (params.special === 'trash') {
      result = this.nodes.filter((n) => n.isTrashed);
    } else if (params.special === 'starred') {
      result = this.nodes.filter((n) => !n.isTrashed && n.isStarred);
    } else if (params.special === 'recents') {
      result = this.nodes
        .filter((n) => !n.isTrashed && n.kind === 'file')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else {
      result = this.nodes.filter(
        (n) => !n.isTrashed && n.parentId === (params.parentId ?? null)
      );
    }

    if (params.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      result = this.nodes.filter(
        (n) =>
          !n.isTrashed &&
          (n.name.toLowerCase().includes(q) ||
            (n.notes && n.notes.toLowerCase().includes(q)))
      );
    }

    const sorted =
      params.special === 'recents' && !params.sortBy
        ? result
        : this.sortNodes(result, params.sortBy, params.sortOrder);

    this.logOp(
      'GET',
      `/api/v1/files?parentId=${params.parentId ?? 'root'}`,
      `返回 ${sorted.length} 项`,
      t
    );
    return sorted;
  }

  async getNodeById(nodeId: string): Promise<FileNode | null> {
    return this.nodes.find((n) => n.id === nodeId) ?? null;
  }

  async getNodePath(nodeId: string | null): Promise<FileNode[]> {
    if (!nodeId) return [];
    const chain: FileNode[] = [];
    let current = this.nodes.find((n) => n.id === nodeId);
    let safety = 0;
    while (current && safety < 25) {
      chain.unshift(current);
      current = current.parentId
        ? this.nodes.find((n) => n.id === current!.parentId)
        : undefined;
      safety++;
    }
    return chain;
  }

  async getFolderTree(): Promise<FileNode[]> {
    return this.nodes
      .filter((n) => !n.isTrashed && n.kind === 'folder')
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }

  async getFileContent(nodeId: string): Promise<FileContentPayload> {
    const t = performance.now();
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) throw new Error('文件不存在');

    const payload = this.contents[nodeId] ?? {
      nodeId,
      content: node.thumbnailUrl || '',
      encoding: node.thumbnailUrl ? 'data-url' : 'utf-8',
      mimeType: node.mimeType,
      updatedAt: node.updatedAt,
    };

    this.logOp('GET', `/api/v1/files/${nodeId}/content`, `读取 ${node.name}`, t);
    return payload;
  }

  async getPreviewUrl(nodeId: string): Promise<string> {
    const payload = await this.getFileContent(nodeId);
    return payload.encoding === 'data-url' ? payload.content : '';
  }

  async saveFileContent(
    nodeId: string,
    content: string,
    encoding: 'utf-8' | 'data-url' = 'utf-8'
  ): Promise<FileNode> {
    const t = performance.now();
    const idx = this.nodes.findIndex((n) => n.id === nodeId);
    if (idx === -1) throw new Error('文件不存在');

    const now = new Date().toISOString();
    const byteSize =
      encoding === 'data-url'
        ? Math.round((content.length * 3) / 4)
        : new Blob([content]).size;

    const updated: FileNode = {
      ...this.nodes[idx],
      size: byteSize,
      updatedAt: now,
      thumbnailUrl:
        encoding === 'data-url' && this.nodes[idx].mimeType.startsWith('image/')
          ? content
          : this.nodes[idx].thumbnailUrl,
    };
    this.nodes[idx] = updated;
    this.contents[nodeId] = {
      nodeId,
      content,
      encoding,
      mimeType: updated.mimeType,
      updatedAt: now,
    };
    this.persist();
    this.logOp('PUT', `/api/v1/files/${nodeId}/content`, `保存 ${updated.name}`, t);
    return updated;
  }

  async createFolder(input: CreateFolderInput): Promise<FileNode> {
    const t = performance.now();
    const now = new Date().toISOString();
    const name = this.ensureUniqueName(input.parentId, input.name.trim() || '未命名文件夹');
    const folder: FileNode = {
      id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      kind: 'folder',
      parentId: input.parentId,
      mimeType: 'inode/directory',
      size: 0,
      createdAt: now,
      updatedAt: now,
      isStarred: false,
      isTrashed: false,
      permissions: 'rwxr-xr-x',
      owner: 'admin',
    };
    this.nodes.push(folder);
    this.persist();
    this.logOp('POST', '/api/v1/folders', `新建文件夹 ${name}`, t);
    return folder;
  }

  async createFile(input: CreateFileInput): Promise<FileNode> {
    const t = performance.now();
    const now = new Date().toISOString();
    const name = this.ensureUniqueName(input.parentId, input.name.trim() || '未命名文稿.txt');
    const ext = getExtension(name);
    const mimeType = input.mimeType || inferMimeType(name);
    const content = input.content ?? '';
    const encoding = input.encoding ?? 'utf-8';
    const size =
      encoding === 'data-url'
        ? Math.round((content.length * 3) / 4)
        : new Blob([content]).size;

    const file: FileNode = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      kind: 'file',
      parentId: input.parentId,
      extension: ext,
      mimeType,
      size,
      createdAt: now,
      updatedAt: now,
      isStarred: false,
      isTrashed: false,
      permissions: 'rw-r--r--',
      owner: 'admin',
      thumbnailUrl: encoding === 'data-url' && mimeType.startsWith('image/') ? content : undefined,
    };

    this.nodes.push(file);
    this.contents[file.id] = {
      nodeId: file.id,
      content,
      encoding,
      mimeType,
      updatedAt: now,
    };
    this.persist();
    this.logOp('POST', '/api/v1/files', `新建文件 ${name}`, t);
    return file;
  }

  async renameNode(nodeId: string, newName: string): Promise<FileNode> {
    const t = performance.now();
    const idx = this.nodes.findIndex((n) => n.id === nodeId);
    if (idx === -1) throw new Error('节点不存在');
    const current = this.nodes[idx];
    const uniqueName = this.ensureUniqueName(current.parentId, newName.trim(), nodeId);
    const ext = current.kind === 'file' ? getExtension(uniqueName) : undefined;
    const updated: FileNode = {
      ...current,
      name: uniqueName,
      extension: ext,
      mimeType: current.kind === 'file' ? inferMimeType(uniqueName) : current.mimeType,
      updatedAt: new Date().toISOString(),
    };
    this.nodes[idx] = updated;
    this.persist();
    this.logOp('PATCH', `/api/v1/files/${nodeId}/rename`, `重命名为 ${uniqueName}`, t);
    return updated;
  }

  private cloneSubtree(sourceId: string, targetParentId: string | null): FileNode[] {
    const source = this.nodes.find((n) => n.id === sourceId);
    if (!source) return [];

    const now = new Date().toISOString();
    const newId = `${source.kind === 'folder' ? 'fld' : 'file'}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;

    const cloned: FileNode = {
      ...source,
      id: newId,
      parentId: targetParentId,
      name: this.ensureUniqueName(targetParentId, source.name),
      createdAt: now,
      updatedAt: now,
      isTrashed: false,
    };
    this.nodes.push(cloned);

    if (source.kind === 'file' && this.contents[source.id]) {
      this.contents[newId] = {
        ...this.contents[source.id],
        nodeId: newId,
        updatedAt: now,
      };
    }

    if (source.kind === 'folder') {
      const children = this.nodes.filter((n) => !n.isTrashed && n.parentId === source.id);
      children.forEach((child) => this.cloneSubtree(child.id, newId));
    }

    return [cloned];
  }

  async duplicateNodes(nodeIds: string[]): Promise<FileNode[]> {
    const t = performance.now();
    const created: FileNode[] = [];
    for (const id of nodeIds) {
      const src = this.nodes.find((n) => n.id === id);
      if (!src) continue;
      const dotIdx = src.name.lastIndexOf('.');
      const copyName =
        src.kind === 'file' && dotIdx > 0
          ? `${src.name.slice(0, dotIdx)} 副本${src.name.slice(dotIdx)}`
          : `${src.name} 副本`;

      const cloned = this.cloneSubtree(id, src.parentId);
      if (cloned[0]) {
        cloned[0].name = this.ensureUniqueName(src.parentId, copyName, cloned[0].id);
        created.push(cloned[0]);
      }
    }
    this.persist();
    this.logOp('POST', '/api/v1/files/duplicate', `创建 ${created.length} 个副本`, t);
    return created;
  }

  private isDescendant(possibleParentId: string | null, ancestorId: string): boolean {
    let currId = possibleParentId;
    while (currId) {
      if (currId === ancestorId) return true;
      const node = this.nodes.find((n) => n.id === currId);
      currId = node?.parentId ?? null;
    }
    return false;
  }

  async moveNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    const t = performance.now();
    const moved: FileNode[] = [];
    const now = new Date().toISOString();

    for (const id of nodeIds) {
      const idx = this.nodes.findIndex((n) => n.id === id);
      if (idx === -1) continue;
      const item = this.nodes[idx];
      if (item.kind === 'folder' && this.isDescendant(targetParentId, item.id)) {
        continue; // prevent cyclic move
      }
      const uniqueName = this.ensureUniqueName(targetParentId, item.name, item.id);
      this.nodes[idx] = {
        ...item,
        parentId: targetParentId,
        name: uniqueName,
        updatedAt: now,
      };
      moved.push(this.nodes[idx]);
    }

    this.persist();
    this.logOp('POST', '/api/v1/files/move', `移动 ${moved.length} 项`, t);
    return moved;
  }

  async copyNodes(nodeIds: string[], targetParentId: string | null): Promise<FileNode[]> {
    const t = performance.now();
    const created: FileNode[] = [];
    for (const id of nodeIds) {
      created.push(...this.cloneSubtree(id, targetParentId));
    }
    this.persist();
    this.logOp('POST', '/api/v1/files/copy', `复制 ${created.length} 项`, t);
    return created;
  }

  private collectDescendants(rootIds: string[]): Set<string> {
    const set = new Set<string>(rootIds);
    let added = true;
    while (added) {
      added = false;
      for (const n of this.nodes) {
        if (n.parentId && set.has(n.parentId) && !set.has(n.id)) {
          set.add(n.id);
          added = true;
        }
      }
    }
    return set;
  }

  async moveToTrash(nodeIds: string[]): Promise<void> {
    const t = performance.now();
    const now = new Date().toISOString();
    const rootSet = new Set(nodeIds);
    const allIds = this.collectDescendants(nodeIds);

    this.nodes = this.nodes.map((n) => {
      if (!allIds.has(n.id)) return n;
      return {
        ...n,
        isTrashed: true,
        trashedAt: now,
        originalParentId: rootSet.has(n.id) ? n.parentId : n.originalParentId ?? n.parentId,
      };
    });
    this.persist();
    this.logOp('POST', '/api/v1/files/trash', `移入废纸篓 ${nodeIds.length} 项`, t);
  }

  async restoreFromTrash(nodeIds: string[]): Promise<void> {
    const t = performance.now();
    const allIds = this.collectDescendants(nodeIds);
    this.nodes = this.nodes.map((n) => {
      if (!allIds.has(n.id)) return n;
      const targetParent =
        n.originalParentId &&
        this.nodes.some((p) => p.id === n.originalParentId && !p.isTrashed)
          ? n.originalParentId
          : n.parentId && this.nodes.some((p) => p.id === n.parentId && !p.isTrashed)
            ? n.parentId
            : null;
      return {
        ...n,
        isTrashed: false,
        trashedAt: null,
        parentId: targetParent,
      };
    });
    this.persist();
    this.logOp('POST', '/api/v1/files/restore', `放回原处 ${nodeIds.length} 项`, t);
  }

  async permanentlyDelete(nodeIds: string[]): Promise<void> {
    const t = performance.now();
    const allIds = this.collectDescendants(nodeIds);
    this.nodes = this.nodes.filter((n) => !allIds.has(n.id));
    allIds.forEach((id) => delete this.contents[id]);
    this.persist();
    this.logOp('DELETE', '/api/v1/files', `彻底删除 ${allIds.size} 项`, t);
  }

  async emptyTrash(): Promise<void> {
    const t = performance.now();
    const trashedIds = this.nodes.filter((n) => n.isTrashed).map((n) => n.id);
    trashedIds.forEach((id) => delete this.contents[id]);
    this.nodes = this.nodes.filter((n) => !n.isTrashed);
    this.persist();
    this.logOp('DELETE', '/api/v1/trash', `清空废纸篓 (${trashedIds.length} 项)`, t);
  }

  async uploadFiles(
    parentId: string | null,
    files: File[],
    onProgress?: UploadProgressCallback
  ): Promise<FileNode[]> {
    const t = performance.now();
    const uploaded: FileNode[] = [];

    for (const file of files) {
      onProgress?.(file.name, 20);
      const isTextLike =
        file.type.startsWith('text/') ||
        /\.(md|txt|json|csv|ts|tsx|js|jsx|css|html|xml|yaml|yml|py|sql|sh)$/i.test(file.name);

      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`));
        if (isTextLike) {
          reader.readAsText(file);
        } else {
          reader.readAsDataURL(file);
        }
      });

      onProgress?.(file.name, 85);
      const created = await this.createFile({
        parentId,
        name: file.name,
        content,
        mimeType: file.type || inferMimeType(file.name),
        encoding: isTextLike ? 'utf-8' : 'data-url',
      });
      onProgress?.(file.name, 100);
      uploaded.push(created);
    }

    this.logOp('POST', '/api/v1/files/upload', `上传 ${uploaded.length} 个文件`, t);
    return uploaded;
  }

  async downloadNode(nodeId: string): Promise<void> {
    const t = performance.now();
    const node = this.nodes.find((n) => n.id === nodeId);
    if (!node) throw new Error('文件不存在');

    if (node.kind === 'folder') {
      const manifest = JSON.stringify(
        {
          folder: node.name,
          exportedAt: new Date().toISOString(),
          children: this.nodes.filter((n) => !n.isTrashed && n.parentId === node.id),
        },
        null,
        2
      );
      const blob = new Blob([manifest], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${node.name}-manifest.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.logOp('GET', `/api/v1/files/${nodeId}/download`, `导出目录清单 ${node.name}`, t);
      return;
    }

    const payload = await this.getFileContent(nodeId);
    const a = document.createElement('a');
    if (payload.encoding === 'data-url') {
      a.href = payload.content;
    } else {
      const blob = new Blob([payload.content], { type: node.mimeType || 'text/plain' });
      a.href = URL.createObjectURL(blob);
    }
    a.download = node.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (payload.encoding !== 'data-url') {
      URL.revokeObjectURL(a.href);
    }
    this.logOp('GET', `/api/v1/files/${nodeId}/download`, `下载 ${node.name}`, t);
  }

  async compressNodes(
    nodeIds: string[],
    parentId: string | null,
    archiveName?: string
  ): Promise<FileNode> {
    const t = performance.now();
    const targets = this.nodes.filter((n) => nodeIds.includes(n.id));
    if (targets.length === 0) throw new Error('未选择需要压缩的项目');

    const baseName =
      archiveName || (targets.length === 1 ? `${targets[0].name}.zip` : '归档文件.zip');
    const uniqueName = this.ensureUniqueName(parentId, baseName);
    const now = new Date().toISOString();
    const totalSize = Math.max(1024, Math.round(targets.reduce((acc, i) => acc + i.size, 0) * 0.65));

    const archive: FileNode = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: uniqueName,
      kind: 'file',
      parentId,
      extension: 'zip',
      mimeType: 'application/zip',
      size: totalSize,
      createdAt: now,
      updatedAt: now,
      isStarred: false,
      isTrashed: false,
      permissions: 'rw-r--r--',
      owner: 'admin',
      archiveEntries: targets.map((item) => ({
        name: item.name,
        size: item.size,
        kind: item.kind,
      })),
    };

    this.nodes.push(archive);
    this.contents[archive.id] = {
      nodeId: archive.id,
      content: JSON.stringify(archive.archiveEntries, null, 2),
      encoding: 'utf-8',
      mimeType: 'application/zip',
      updatedAt: now,
    };
    this.persist();
    this.logOp('POST', '/api/v1/files/compress', `压缩生成 ${uniqueName}`, t);
    return archive;
  }

  async extractArchive(nodeId: string): Promise<FileNode> {
    const t = performance.now();
    const archive = this.nodes.find((n) => n.id === nodeId);
    if (!archive) throw new Error('归档文件不存在');

    const folderBase = archive.name.replace(/\.zip$/i, '') || '解压目录';
    const folder = await this.createFolder({
      parentId: archive.parentId,
      name: folderBase,
    });

    const entries = archive.archiveEntries ?? [
      { name: 'README.txt', size: 128, kind: 'file' as const },
    ];
    for (const entry of entries) {
      if (entry.kind === 'folder' || entry.name.endsWith('/')) {
        await this.createFolder({
          parentId: folder.id,
          name: entry.name.replace(/\/$/, ''),
        });
      } else {
        await this.createFile({
          parentId: folder.id,
          name: entry.name,
          content: `Extracted from ${archive.name} (${entry.name})`,
        });
      }
    }

    this.logOp('POST', `/api/v1/files/${nodeId}/extract`, `解压到 ${folder.name}`, t);
    return folder;
  }

  async toggleFavorite(nodeIds: string[], starred: boolean): Promise<FileNode[]> {
    const t = performance.now();
    const updated: FileNode[] = [];
    this.nodes = this.nodes.map((n) => {
      if (!nodeIds.includes(n.id)) return n;
      const next = { ...n, isStarred: starred };
      updated.push(next);
      return next;
    });
    this.persist();
    this.logOp('PATCH', '/api/v1/files/favorite', `${starred ? '星标' : '取消星标'} ${updated.length} 项`, t);
    return updated;
  }

  async updateNotes(nodeId: string, notes: string): Promise<FileNode> {
    const t = performance.now();
    const idx = this.nodes.findIndex((n) => n.id === nodeId);
    if (idx === -1) throw new Error('文件不存在');
    const updated = { ...this.nodes[idx], notes };
    this.nodes[idx] = updated;
    this.persist();
    this.logOp('PATCH', `/api/v1/files/${nodeId}/notes`, '更新简介备注', t);
    return updated;
  }

  async searchNodes(query: string): Promise<FileNode[]> {
    return this.listDirectory({ parentId: null, search: query });
  }

  async getStorageQuota(): Promise<StorageQuota> {
    const active = this.nodes.filter((n) => !n.isTrashed);
    const trashed = this.nodes.filter((n) => n.isTrashed);
    const usedBytes = active.reduce((sum, n) => sum + n.size, 0);
    const trashBytes = trashed.reduce((sum, n) => sum + n.size, 0);

    let totalBytes = TOTAL_QUOTA_BYTES;
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate?.quota && estimate.quota > 0) {
        totalBytes = estimate.quota;
      }
    } catch {
      // 浏览器不支持存储用量估算时使用默认配额
    }

    return {
      usedBytes: usedBytes + trashBytes,
      totalBytes,
      fileCount: active.filter((n) => n.kind === 'file').length,
      folderCount: active.filter((n) => n.kind === 'folder').length,
      trashBytes,
    };
  }
}

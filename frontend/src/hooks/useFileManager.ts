import * as React from 'react';
import { toast } from '@/src/utils/toast';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { DroppedFile } from '@/src/utils/dropEntries';
import { isTauriDesktop } from '@/src/utils/tauriWindow';
import { basenameOf, pickNativeFiles, uploadNativePaths } from '@/src/utils/nativeUpload';
import type {
  ClipboardState,
  FileNode,
  SortField,
  SortOrder,
  SpecialFolderId,
  StorageQuota,
  ViewMode,
} from '@/src/types/fileSystem';

export interface LocationState {
  parentId: string | null;
  special?: SpecialFolderId;
}

const VIEW_MODE_STORAGE_KEY = 'finder_view_mode_v1';

function loadViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'grid' || saved === 'list' || saved === 'media') return saved;
  } catch {
    // ignore
  }
  return 'grid';
}

export interface DialogState {
  newFolderOpen: boolean;
  newFolderParentId: string | null;
  newFileOpen: boolean;
  newFileParentId: string | null;
  newFilePresetExt?: string;
  renameNode: FileNode | null;
  transferModal: { mode: 'move' | 'copy'; nodes: FileNode[] } | null;
  infoNode: FileNode | null;
  shareNode: FileNode | null;
  previewNode: FileNode | null;
  previewInitialTab?: 'preview' | 'edit' | 'split';
  storageOpen: boolean;
  confirmEmptyTrash: boolean;
  confirmPermanentDelete: FileNode[] | null;
}

export type UploadTaskStatus = 'queued' | 'uploading' | 'done' | 'error';

export interface UploadTask {
  id: string;
  name: string;
  size: number;
  progress: number;
  status: UploadTaskStatus;
  error?: string;
}

export function useFileManager() {
  const [history, setHistory] = React.useState<LocationState[]>([{ parentId: null }]);
  const [historyIndex, setHistoryIndex] = React.useState(0);
  const currentLocation = history[historyIndex];

  const [items, setItems] = React.useState<FileNode[]>([]);
  const [folderTree, setFolderTree] = React.useState<FileNode[]>([]);
  const [quota, setQuota] = React.useState<StorageQuota>({
    usedBytes: 0,
    totalBytes: 0,
    fileCount: 0,
    folderCount: 0,
    trashBytes: 0,
  });

  // 面包屑由已加载的目录树推导，避免每次切换目录都额外请求 /path
  const breadcrumbs = React.useMemo(() => {
    if (currentLocation.special || !currentLocation.parentId) return [] as FileNode[];
    const byId = new Map(folderTree.map((folder) => [folder.id, folder]));
    const chain: FileNode[] = [];
    let cursor: string | null = currentLocation.parentId;
    let guard = 0;
    while (cursor && guard < 64) {
      const node = byId.get(cursor);
      if (!node) break;
      chain.unshift(node);
      cursor = node.parentId;
      guard++;
    }
    return chain;
  }, [currentLocation, folderTree]);

  const [loading, setLoading] = React.useState(true);
  const [viewMode, setViewMode] = React.useState<ViewMode>(loadViewMode);
  React.useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);
  const [iconScale, setIconScale] = React.useState<number>(88);
  const [sortBy, setSortBy] = React.useState<SortField>('name');
  const [sortOrder, setSortOrder] = React.useState<SortOrder>('asc');
  const [searchQuery, setSearchQuery] = React.useState('');

  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [lastSelectedId, setLastSelectedId] = React.useState<string | null>(null);
  const [clipboard, setClipboard] = React.useState<ClipboardState | null>(null);
  const [uploadTasks, setUploadTasks] = React.useState<UploadTask[]>([]);

  const [dialogs, setDialogs] = React.useState<DialogState>({
    newFolderOpen: false,
    newFolderParentId: null,
    newFileOpen: false,
    newFileParentId: null,
    renameNode: null,
    transferModal: null,
    infoNode: null,
    shareNode: null,
    previewNode: null,
    storageOpen: false,
    confirmEmptyTrash: false,
    confirmPermanentDelete: null,
  });

  const [, forceAdapterTick] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => {
    return serviceRegistry.subscribe(() => forceAdapterTick());
  }, []);

  const service = serviceRegistry.getActiveService();

  React.useEffect(() => {
    const syncQuota = () => {
      service
        .getStorageQuota()
        .then(setQuota)
        .catch(() => {});
    };
    window.addEventListener('focus', syncQuota);
    return () => window.removeEventListener('focus', syncQuota);
  }, [service]);

  const fetchList = React.useCallback(async () => {
    const list = await service.listDirectory({
      parentId: currentLocation.parentId,
      special: currentLocation.special,
      search: searchQuery,
      sortBy,
      sortOrder,
    });
    setItems(list);
  }, [service, currentLocation, searchQuery, sortBy, sortOrder]);

  const refreshAuxiliary = React.useCallback(async () => {
    const [tree, storageQuota] = await Promise.all([
      service.getFolderTree(),
      service.getStorageQuota(),
    ]);
    setFolderTree(tree);
    setQuota(storageQuota);
  }, [service]);

  // 切换目录时只加载列表与面包屑，目录树/配额仅在初始化与数据变更后刷新
  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchList()
      .catch((err) => {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : '加载目录失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchList]);

  React.useEffect(() => {
    refreshAuxiliary().catch(() => {});
  }, [refreshAuxiliary]);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([fetchList(), refreshAuxiliary()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载目录失败');
    } finally {
      setLoading(false);
    }
  }, [fetchList, refreshAuxiliary]);

  const navigateTo = React.useCallback(
    (next: LocationState) => {
      setSelectedIds([]);
      setLastSelectedId(null);
      setSearchQuery('');
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        return [...sliced, next];
      });
      setHistoryIndex((idx) => idx + 1);
    },
    [historyIndex]
  );

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < history.length - 1;

  const goBack = React.useCallback(() => {
    if (!canGoBack) return;
    setSelectedIds([]);
    setHistoryIndex((i) => i - 1);
  }, [canGoBack]);

  const goForward = React.useCallback(() => {
    if (!canGoForward) return;
    setSelectedIds([]);
    setHistoryIndex((i) => i + 1);
  }, [canGoForward]);

  const selectItem = React.useCallback(
    (nodeId: string, opts?: { multi?: boolean; range?: boolean }) => {
      if (opts?.range && lastSelectedId) {
        const start = items.findIndex((i) => i.id === lastSelectedId);
        const end = items.findIndex((i) => i.id === nodeId);
        if (start !== -1 && end !== -1) {
          const [lo, hi] = start < end ? [start, end] : [end, start];
          setSelectedIds(items.slice(lo, hi + 1).map((i) => i.id));
          return;
        }
      }
      if (opts?.multi) {
        setSelectedIds((prev) =>
          prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]
        );
        setLastSelectedId(nodeId);
        return;
      }
      setSelectedIds([nodeId]);
      setLastSelectedId(nodeId);
    },
    [items, lastSelectedId]
  );

  const ensureSelectedForContext = React.useCallback(
    (nodeId: string): FileNode[] => {
      if (selectedIds.includes(nodeId)) {
        return items.filter((i) => selectedIds.includes(i.id));
      }
      setSelectedIds([nodeId]);
      setLastSelectedId(nodeId);
      const found = items.find((i) => i.id === nodeId);
      return found ? [found] : [];
    },
    [items, selectedIds]
  );

  const selectAll = React.useCallback(() => {
    setSelectedIds(items.map((i) => i.id));
  }, [items]);

  const clearSelection = React.useCallback(() => {
    setSelectedIds([]);
    setLastSelectedId(null);
  }, []);

  const setSelection = React.useCallback((ids: string[]) => {
    setSelectedIds(ids);
    setLastSelectedId(ids.length > 0 ? ids[ids.length - 1] : null);
  }, []);

  const openNode = React.useCallback(
    (node: FileNode, initialTab: 'preview' | 'edit' | 'split' = 'preview') => {
      if (node.isTrashed) {
        toast.info('废纸篓中的项目需“放回原处”后才能打开编辑');
        return;
      }
      if (node.kind === 'folder') {
        navigateTo({ parentId: node.id });
        return;
      }
      setDialogs((d) => ({
        ...d,
        previewNode: node,
        previewInitialTab: initialTab,
      }));
    },
    [navigateTo]
  );

  const openQuickLookSelected = React.useCallback(() => {
    if (selectedIds.length === 0) return;
    const target = items.find((i) => i.id === selectedIds[0]);
    if (!target) return;
    if (target.kind === 'folder') {
      setDialogs((d) => ({ ...d, infoNode: target }));
    } else {
      setDialogs((d) => ({ ...d, previewNode: target, previewInitialTab: 'preview' }));
    }
  }, [items, selectedIds]);

  const createFolder = React.useCallback(
    async (name: string, parentId: string | null = currentLocation.parentId) => {
      const created = await service.createFolder({ parentId, name });
      toast.success(`已创建文件夹 “${created.name}”`);
      await refresh();
      setSelectedIds([created.id]);
    },
    [service, currentLocation.parentId, refresh]
  );

  const createFile = React.useCallback(
    async (
      name: string,
      content: string,
      parentId: string | null = currentLocation.parentId,
      openAfterCreate = true
    ) => {
      const created = await service.createFile({ parentId, name, content });
      toast.success(`已创建文件 “${created.name}”`);
      await refresh();
      setSelectedIds([created.id]);
      if (openAfterCreate) {
        setDialogs((d) => ({ ...d, previewNode: created, previewInitialTab: 'edit' }));
      }
    },
    [service, currentLocation.parentId, refresh]
  );

  const renameNode = React.useCallback(
    async (nodeId: string, newName: string) => {
      const updated = await service.renameNode(nodeId, newName);
      toast.success(`已重命名为 “${updated.name}”`);
      await refresh();
    },
    [service, refresh]
  );

  const copyToClipboard = React.useCallback(
    (nodes: FileNode[]) => {
      if (nodes.length === 0) return;
      setClipboard({
        mode: 'copy',
        nodeIds: nodes.map((n) => n.id),
        sourceParentId: currentLocation.parentId,
      });
      toast.success(`已复制 ${nodes.length} 个项目`);
    },
    [currentLocation.parentId]
  );

  const cutToClipboard = React.useCallback(
    (nodes: FileNode[]) => {
      if (nodes.length === 0) return;
      setClipboard({
        mode: 'cut',
        nodeIds: nodes.map((n) => n.id),
        sourceParentId: currentLocation.parentId,
      });
      toast.info(`已剪切 ${nodes.length} 个项目，右键空白处或按 Cmd/Ctrl+V 粘贴`);
    },
    [currentLocation.parentId]
  );

  const pasteFromClipboard = React.useCallback(
    async (targetParentId: string | null = currentLocation.parentId) => {
      if (!clipboard || clipboard.nodeIds.length === 0) return;
      if (currentLocation.special === 'trash') {
        toast.error('不能粘贴到废纸篓');
        return;
      }
      if (clipboard.mode === 'copy') {
        await service.copyNodes(clipboard.nodeIds, targetParentId);
        toast.success(`已粘贴 ${clipboard.nodeIds.length} 个项目`);
      } else {
        await service.moveNodes(clipboard.nodeIds, targetParentId);
        setClipboard(null);
        toast.success(`已移动 ${clipboard.nodeIds.length} 个项目`);
      }
      await refresh();
    },
    [clipboard, currentLocation.parentId, currentLocation.special, service, refresh]
  );

  const duplicateNodes = React.useCallback(
    async (nodes: FileNode[]) => {
      const created = await service.duplicateNodes(nodes.map((n) => n.id));
      toast.success(`已创建 ${created.length} 个副本`);
      await refresh();
    },
    [service, refresh]
  );

  const moveNodesTo = React.useCallback(
    async (nodeIds: string[], targetParentId: string | null) => {
      await service.moveNodes(nodeIds, targetParentId);
      toast.success(`已移动 ${nodeIds.length} 个项目`);
      await refresh();
    },
    [service, refresh]
  );

  const copyNodesTo = React.useCallback(
    async (nodeIds: string[], targetParentId: string | null) => {
      await service.copyNodes(nodeIds, targetParentId);
      toast.success(`已复制 ${nodeIds.length} 个项目`);
      await refresh();
    },
    [service, refresh]
  );

  const moveToTrash = React.useCallback(
    async (nodes: FileNode[]) => {
      if (nodes.length === 0) return;
      await service.moveToTrash(nodes.map((n) => n.id));
      setSelectedIds([]);
      toast.success(`已将 ${nodes.length} 个项目移到废纸篓`);
      await refresh();
    },
    [service, refresh]
  );

  const restoreFromTrash = React.useCallback(
    async (nodes: FileNode[]) => {
      await service.restoreFromTrash(nodes.map((n) => n.id));
      setSelectedIds([]);
      toast.success(`已放回原处 (${nodes.length} 项)`);
      await refresh();
    },
    [service, refresh]
  );

  const permanentlyDelete = React.useCallback(
    async (nodes: FileNode[]) => {
      await service.permanentlyDelete(nodes.map((n) => n.id));
      setSelectedIds([]);
      toast.success(`已彻底删除 ${nodes.length} 个项目`);
      await refresh();
    },
    [service, refresh]
  );

  const emptyTrash = React.useCallback(async () => {
    await service.emptyTrash();
    setSelectedIds([]);
    toast.success('废纸篓已清空');
    await refresh();
  }, [service, refresh]);

  const runUploads = React.useCallback(
    async (
      pending: Array<{ file: File; parentId: string | null; name: string }>
    ) => {
      if (pending.length === 0) return;

      const entries = pending.map((item) => ({
        task: {
          id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: item.name,
          size: item.file.size,
          progress: 0,
          status: 'queued' as UploadTaskStatus,
        },
        file: item.file,
        parentId: item.parentId,
      }));

      setUploadTasks((prev) => [...prev, ...entries.map((entry) => entry.task)]);

      let failed = 0;
      for (const entry of entries) {
        const { task, file, parentId } = entry;
        setUploadTasks((prev) =>
          prev.map((item) => (item.id === task.id ? { ...item, status: 'uploading' } : item))
        );
        try {
          await service.uploadFiles(parentId, [file], (_name, percent) => {
            setUploadTasks((prev) =>
              prev.map((item) => (item.id === task.id ? { ...item, progress: percent } : item))
            );
          });
          setUploadTasks((prev) =>
            prev.map((item) =>
              item.id === task.id ? { ...item, status: 'done', progress: 100 } : item
            )
          );
        } catch (err) {
          failed += 1;
          setUploadTasks((prev) =>
            prev.map((item) =>
              item.id === task.id
                ? {
                    ...item,
                    status: 'error',
                    error: err instanceof Error ? err.message : '上传失败',
                  }
                : item
            )
          );
        }
      }

      await refresh();
      if (failed > 0) {
        toast.error(`${failed} 个文件上传失败`);
      } else {
        toast.success(`成功上传 ${entries.length} 个文件`, { position: 'bottom-center' });
      }
    },
    [service, refresh]
  );

  const runNativeUploads = React.useCallback(
    async (paths: string[], targetParentId: string | null) => {
      if (paths.length === 0) return;

      const entries = paths.map((path) => ({
        task: {
          id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: basenameOf(path),
          size: 0,
          progress: 0,
          status: 'queued' as UploadTaskStatus,
        },
        path,
      }));
      setUploadTasks((prev) => [...prev, ...entries.map((entry) => entry.task)]);

      let failed = 0;
      for (const entry of entries) {
        setUploadTasks((prev) =>
          prev.map((t) => (t.id === entry.task.id ? { ...t, status: 'uploading' } : t))
        );
        try {
          await uploadNativePaths([entry.path], targetParentId, (event) => {
            if (event.path !== entry.path) return;
            setUploadTasks((prev) =>
              prev.map((t) =>
                t.id === entry.task.id
                  ? {
                      ...t,
                      name: event.name || t.name,
                      size: event.size || t.size,
                      progress: event.percent,
                    }
                  : t
              )
            );
          });
          setUploadTasks((prev) =>
            prev.map((t) =>
              t.id === entry.task.id ? { ...t, status: 'done', progress: 100 } : t
            )
          );
        } catch (err) {
          failed += 1;
          setUploadTasks((prev) =>
            prev.map((t) =>
              t.id === entry.task.id
                ? {
                    ...t,
                    status: 'error',
                    error: err instanceof Error ? err.message : '上传失败',
                  }
                : t
            )
          );
        }
      }

      await refresh();
      if (failed > 0) {
        toast.error(`${failed} 个文件上传失败`);
      } else {
        toast.success(`成功上传 ${entries.length} 个文件`, { position: 'bottom-center' });
      }
    },
    [refresh]
  );

  const uploadLocalFiles = React.useCallback(
    async (fileList: FileList | File[], targetParentId: string | null = currentLocation.parentId) => {
      if (isTauriDesktop()) {
        const paths = await pickNativeFiles();
        await runNativeUploads(paths, targetParentId);
        return;
      }
      const files = Array.from(fileList);
      if (files.length === 0) return;
      await runUploads(
        files.map((file) => ({ file, parentId: targetParentId, name: file.name }))
      );
    },
    [runUploads, runNativeUploads, currentLocation.parentId]
  );

  const uploadNativeFiles = React.useCallback(
    async (paths: string[], targetParentId: string | null = currentLocation.parentId) => {
      await runNativeUploads(paths, targetParentId);
    },
    [runNativeUploads, currentLocation.parentId]
  );

  /** 拖入文件夹：先按相对路径创建目录，再把文件放进对应目录上传 */
  const uploadDroppedFiles = React.useCallback(
    async (dropped: DroppedFile[], targetParentId: string | null = currentLocation.parentId) => {
      if (dropped.length === 0) return;

      const folderCache = new Map<string, string | null>();
      folderCache.set('', targetParentId);

      const ensureFolder = async (dirPath: string): Promise<string | null> => {
        const cached = folderCache.get(dirPath);
        if (cached !== undefined) return cached;

        let parentId = targetParentId;
        let current = '';
        for (const part of dirPath.split('/').filter(Boolean)) {
          current = current ? `${current}/${part}` : part;
          const known = folderCache.get(current);
          if (known !== undefined) {
            parentId = known;
            continue;
          }
          try {
            const folder = await service.createFolder({ parentId, name: part });
            folderCache.set(current, folder.id);
            parentId = folder.id;
          } catch {
            // 目录创建失败时退回到父目录，至少文件不会丢
            folderCache.set(current, parentId);
          }
        }
        folderCache.set(dirPath, parentId);
        return parentId;
      };

      const pending: Array<{ file: File; parentId: string | null; name: string }> = [];
      for (const item of dropped) {
        const parentId = await ensureFolder(item.relativePath);
        pending.push({
          file: item.file,
          parentId,
          name: item.relativePath ? `${item.relativePath}/${item.file.name}` : item.file.name,
        });
      }

      await runUploads(pending);
    },
    [runUploads, service, currentLocation.parentId]
  );

  const clearFinishedUploads = React.useCallback(() => {
    setUploadTasks((prev) =>
      prev.filter((task) => task.status !== 'done' && task.status !== 'error')
    );
  }, []);

  const downloadNodes = React.useCallback(
    async (nodes: FileNode[]) => {
      for (const n of nodes) {
        await service.downloadNode(n.id);
      }
      toast.success(`开始下载 ${nodes.length} 个项目`);
    },
    [service]
  );

  const compressNodes = React.useCallback(
    async (nodes: FileNode[]) => {
      const archive = await service.compressNodes(
        nodes.map((n) => n.id),
        currentLocation.parentId
      );
      toast.success(`已压缩生成 “${archive.name}”`);
      await refresh();
    },
    [service, currentLocation.parentId, refresh]
  );

  const extractArchive = React.useCallback(
    async (node: FileNode) => {
      const folder = await service.extractArchive(node.id);
      toast.success(`已解压至文件夹 “${folder.name}”`);
      await refresh();
    },
    [service, refresh]
  );

  const toggleFavorite = React.useCallback(
    async (nodes: FileNode[]) => {
      const nextStarred = !nodes.every((n) => n.isStarred);
      await service.toggleFavorite(
        nodes.map((n) => n.id),
        nextStarred
      );
      toast.success(nextStarred ? '已添加到星标收藏' : '已取消星标');
      await refresh();
    },
    [service, refresh]
  );

  const copyPath = React.useCallback(
    async (node: FileNode) => {
      const pathChain = await service.getNodePath(node.id);
      const pathText = '/' + pathChain.map((n) => n.name).join('/');
      await navigator.clipboard?.writeText(pathText).catch(() => {});
      toast.success(`已复制路径：${pathText}`);
    },
    [service]
  );

  const selectedNodes = React.useMemo(
    () => items.filter((i) => selectedIds.includes(i.id)),
    [items, selectedIds]
  );

  return {
    currentLocation,
    items,
    breadcrumbs,
    folderTree,
    quota,
    loading,
    viewMode,
    setViewMode,
    iconScale,
    setIconScale,
    sortBy,
    setSortBy,
    sortOrder,
    setSortOrder,
    searchQuery,
    setSearchQuery,
    selectedIds,
    selectedNodes,
    clipboard,
    uploadTasks,
    clearFinishedUploads,
    dialogs,
    setDialogs,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    navigateTo,
    refresh,
    selectItem,
    setSelection,
    ensureSelectedForContext,
    selectAll,
    clearSelection,
    openNode,
    openQuickLookSelected,
    createFolder,
    createFile,
    renameNode,
    copyToClipboard,
    cutToClipboard,
    pasteFromClipboard,
    duplicateNodes,
    moveNodesTo,
    copyNodesTo,
    moveToTrash,
    restoreFromTrash,
    permanentlyDelete,
    emptyTrash,
    uploadLocalFiles,
    uploadNativeFiles,
    uploadDroppedFiles,
    downloadNodes,
    compressNodes,
    extractArchive,
    toggleFavorite,
    copyPath,
  };
}

export type FileManagerController = ReturnType<typeof useFileManager>;

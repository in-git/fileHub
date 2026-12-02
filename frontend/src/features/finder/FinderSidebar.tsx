import * as React from 'react';
import {
  ChevronRight,
  Clock,
  Code2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Link2,
  LogOut,
  Monitor,
  Moon,
  Music,
  Star,
  Sun,
  Trash2,
  UserRound,
} from 'lucide-react';
import { cn } from 'cn';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { PersonalCenterDialog } from '@/src/features/auth/PersonalCenterDialog';
import { ConnectionSettingsDialog } from '@/src/features/finder/ConnectionSettingsDialog';
import { authService } from '@/src/services/authService';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes } from '@/src/utils/formatters';

interface FinderSidebarProps {
  fm: FileManagerController;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const FOLDER_ICON_MAP: Record<string, React.ReactNode> = {
  'fld-desktop': <Monitor className="size-4 text-[#007AFF]" />,
  'fld-documents': <FileText className="size-4 text-[#007AFF]" />,
  'fld-pictures': <ImageIcon className="size-4 text-[#007AFF]" />,
  'fld-projects': <Code2 className="size-4 text-[#007AFF]" />,
  'fld-media': <Music className="size-4 text-[#007AFF]" />,
};

export const FinderSidebar: React.FC<FinderSidebarProps> = ({ fm, theme, onToggleTheme }) => {
  const [expandedFolders, setExpandedFolders] = React.useState<Set<string>>(new Set());
  const [dropTarget, setDropTarget] = React.useState<string | '__root__' | null>(null);

  const isFileDrag = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).includes('Files');

  const isNodeDrag = (event: React.DragEvent) =>
    Array.from(event.dataTransfer.types).includes('application/x-finder-nodes');

  const handleDragOver = (event: React.DragEvent, targetId: string | null) => {
    const nodeDrag = isNodeDrag(event);
    if (!nodeDrag && !isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = nodeDrag ? 'move' : 'copy';
    setDropTarget(targetId ?? '__root__');
  };

  const handleDragLeave = (targetId: string | null) => {
    const marker = targetId ?? '__root__';
    setDropTarget((previous) => (previous === marker ? null : previous));
  };

  const handleDrop = async (event: React.DragEvent, targetId: string | null) => {
    const raw = event.dataTransfer.getData('application/x-finder-nodes');
    if (raw) {
      event.preventDefault();
      event.stopPropagation();
      setDropTarget(null);
      try {
        const ids = (JSON.parse(raw) as string[]).filter((id) => id !== targetId);
        if (ids.length) await fm.moveNodesTo(ids, targetId);
      } catch {
        // ignore
      }
      return;
    }

    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropTarget(null);
    if (event.dataTransfer.files?.length) {
      await fm.uploadLocalFiles(event.dataTransfer.files, targetId);
    }
  };

  const foldersByParent = React.useMemo(() => {
    const map = new Map<string | null, FileNode[]>();
    fm.folderTree.forEach((folder) => {
      const list = map.get(folder.parentId) ?? [];
      list.push(folder);
      map.set(folder.parentId, list);
    });
    return map;
  }, [fm.folderTree]);

  React.useEffect(() => {
    let cursor = fm.currentLocation.special ? null : fm.currentLocation.parentId;
    const chain: string[] = [];
    let guard = 0;
    while (cursor && guard < 64) {
      chain.push(cursor);
      const node = fm.folderTree.find((folder) => folder.id === cursor);
      cursor = node?.parentId ?? null;
      guard++;
    }
    if (chain.length === 0) return;
    setExpandedFolders((prev) => {
      if (chain.every((id) => prev.has(id))) return prev;
      const next = new Set(prev);
      chain.forEach((id) => next.add(id));
      return next;
    });
  }, [fm.currentLocation.parentId, fm.currentLocation.special, fm.folderTree]);

  const toggleFolder = (id: string) =>
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const session = authService.getSession();
  const isLocalMode = authService.getAccessMode() === 'local';
  const [personalOpen, setPersonalOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

  React.useEffect(() => authService.subscribe(forceUpdate), []);
  const usagePct = Math.min(
    100,
    Math.round((fm.quota.usedBytes / Math.max(1, fm.quota.totalBytes)) * 1000) / 10
  );

  const isNavActive = (check: {
    parentId?: string | null;
    special?: string;
  }) => {
    if (check.special) return fm.currentLocation.special === check.special;
    return (
      !fm.currentLocation.special &&
      fm.currentLocation.parentId === check.parentId
    );
  };

  const renderFolderTree = (parentId: string | null, depth = 0): React.ReactNode =>
    (foldersByParent.get(parentId) ?? []).map((folder) => {
      const children = foldersByParent.get(folder.id) ?? [];
      const expanded = expandedFolders.has(folder.id);
      const active = isNavActive({ parentId: folder.id });

      return (
        <div key={folder.id}>
          <div className="flex items-center gap-0.5" style={{ paddingLeft: depth * 12 }}>
            <button
              type="button"
              onClick={() => toggleFolder(folder.id)}
              className={cn(
                'size-4 shrink-0 flex items-center justify-center rounded text-muted-foreground',
                children.length === 0 && 'invisible'
              )}
            >
              <ChevronRight
                className={cn('size-3 transition-transform', expanded && 'rotate-90')}
              />
            </button>
            <ContextMenu>
              <ContextMenuTrigger className="block flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (children.length > 0) {
                      setExpandedFolders((prev) => new Set(prev).add(folder.id));
                    }
                    fm.navigateTo({ parentId: folder.id });
                  }}
                  onDragOver={(e) => handleDragOver(e, folder.id)}
                  onDragLeave={() => handleDragLeave(folder.id)}
                  onDrop={(e) => handleDrop(e, folder.id)}
                  className={cn(
                    'w-full flex items-center gap-2 px-2 py-1 rounded-lg text-[13px] transition-colors',
                    active
                      ? 'bg-sidebar-accent text-foreground font-medium'
                      : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70',
                    dropTarget === folder.id && 'ring-2 ring-[#007AFF] bg-[#007AFF]/12'
                  )}
                >
                  <span className="shrink-0">
                    {FOLDER_ICON_MAP[folder.id] || <Folder className="size-4 text-[#007AFF]" />}
                  </span>
                  <span className="truncate">{folder.name}</span>
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-48 rounded-xl">
                <ContextMenuItem onClick={() => fm.navigateTo({ parentId: folder.id })}>
                  <FolderOpen className="size-4" />
                  打开目录
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() =>
                    fm.setDialogs((d) => ({
                      ...d,
                      newFolderOpen: true,
                      newFolderParentId: folder.id,
                    }))
                  }
                >
                  <FolderPlus className="size-4" />
                  新建子文件夹
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onClick={() => fm.setDialogs((d) => ({ ...d, renameNode: folder }))}
                >
                  重命名
                </ContextMenuItem>
                <ContextMenuItem
                  onClick={() => fm.setDialogs((d) => ({ ...d, infoNode: folder }))}
                >
                  显示简介
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant="destructive"
                  onClick={() => {
                    if (
                      !fm.currentLocation.special &&
                      fm.currentLocation.parentId === folder.id
                    ) {
                      fm.navigateTo({ parentId: folder.parentId });
                    }
                    fm.moveToTrash([folder]);
                  }}
                >
                  <Trash2 className="size-4" />
                  删除
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </div>
          {expanded && children.length > 0 && renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });

  return (
    <aside className="w-60 shrink-0 flex flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-2xl select-none">
      {/* Theme Toggle + Workspace Identity */}
      <div className="h-12 px-4 flex items-center justify-between border-b border-sidebar-border/70">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? '切换到深色外观' : '切换到浅色外观'}
          aria-label="切换主题"
          className="size-7 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent/70 transition-colors"
        >
          {theme === 'light' ? <Moon className="size-4" /> : <Sun className="size-4" />}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Filters */}
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-muted-foreground">
            文件筛选
          </div>
          <nav className="space-y-0.5">
            <button
              type="button"
              onClick={() => fm.navigateTo({ parentId: null, special: 'recents' })}
              className={cn(
                'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                isNavActive({ special: 'recents' })
                  ? 'bg-sidebar-accent text-foreground font-medium'
                  : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70'
              )}
            >
              <Clock className="size-4 text-[#007AFF] shrink-0" />
              <span className="truncate">最近项目</span>
            </button>

            <button
              type="button"
              onClick={() => fm.navigateTo({ parentId: null, special: 'starred' })}
              className={cn(
                'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                isNavActive({ special: 'starred' })
                  ? 'bg-sidebar-accent text-foreground font-medium'
                  : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70'
              )}
            >
              <Star className="size-4 text-[#FF9500] shrink-0" />
              <span className="truncate">星标收藏</span>
            </button>
          </nav>
        </div>

        {/* My Files */}
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-muted-foreground">
            我的文件
          </div>
          <nav className="space-y-0.5">
            <ContextMenu>
              <ContextMenuTrigger className="block w-full">
                <button
                  type="button"
                  onClick={() => fm.navigateTo({ parentId: null })}
                  onDragOver={(e) => handleDragOver(e, null)}
                  onDragLeave={() => handleDragLeave(null)}
                  onDrop={(e) => handleDrop(e, null)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                    isNavActive({ parentId: null })
                      ? 'bg-sidebar-accent text-foreground font-medium'
                      : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70',
                    dropTarget === '__root__' && 'ring-2 ring-[#007AFF] bg-[#007AFF]/12'
                  )}
                >
                  <HardDrive className="size-4 text-[#007AFF] shrink-0" />
                  <span className="truncate">全部文件</span>
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-48 rounded-xl">
                <ContextMenuItem
                  onClick={() =>
                    fm.setDialogs((d) => ({
                      ...d,
                      newFolderOpen: true,
                      newFolderParentId: null,
                    }))
                  }
                >
                  <FolderPlus className="size-4" />
                  新建文件夹
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>

            {renderFolderTree(null)}
          </nav>
        </div>

        {/* Locations / Trash */}
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-muted-foreground">
            位置
          </div>
          <ContextMenu>
            <ContextMenuTrigger className="block w-full">
              <button
                type="button"
                onClick={() => fm.navigateTo({ parentId: null, special: 'trash' })}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                  isNavActive({ special: 'trash' })
                    ? 'bg-sidebar-accent text-foreground font-medium'
                    : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70'
                )}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Trash2 className="size-4 text-muted-foreground shrink-0" />
                  <span className="truncate">废纸篓</span>
                </span>
                {fm.quota.trashBytes > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    {formatBytes(fm.quota.trashBytes)}
                  </span>
                )}
              </button>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-44 rounded-xl">
              <ContextMenuItem
                onClick={() => fm.navigateTo({ parentId: null, special: 'trash' })}
              >
                <FolderOpen className="size-4" />
                打开废纸篓
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant="destructive"
                onClick={() => fm.setDialogs((d) => ({ ...d, confirmEmptyTrash: true }))}
              >
                <Trash2 className="size-4" />
                清空废纸篓
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </div>
      </div>

      {/* Storage Quota & Backend Adapter Entry */}
      <div className="p-3 border-t border-sidebar-border space-y-3">
        <button
          type="button"
          onClick={() => fm.setDialogs((d) => ({ ...d, storageOpen: true }))}
          className="w-full text-left px-1.5 py-1.5 rounded-lg hover:bg-sidebar-accent/60 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>存储空间</span>
            <span className="font-mono tabular-nums">{usagePct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#007AFF] transition-all duration-300"
              style={{ width: `${Math.max(2, usagePct)}%` }}
            />
          </div>
          <div className="text-[11px] text-muted-foreground font-mono tabular-nums">
            已用 {formatBytes(fm.quota.usedBytes)} / {formatBytes(fm.quota.totalBytes)}
          </div>
        </button>

        <div className="flex items-center justify-between gap-2 px-1.5">
          <button
            type="button"
            title={isLocalMode ? '本地模式（免登录）' : '个人中心'}
            onClick={() => (isLocalMode ? setSettingsOpen(true) : setPersonalOpen(true))}
            className="flex-1 min-w-0 flex items-center gap-2 px-1 py-0.5 -mx-1 rounded-lg hover:bg-sidebar-accent/70 transition-colors text-left"
          >
            <div className="size-6 rounded-full bg-[#007AFF]/12 flex items-center justify-center shrink-0">
              <UserRound className="size-3.5 text-[#007AFF]" />
            </div>
            <span className="truncate text-[11px] text-foreground/80">
              {isLocalMode ? '本地模式（免登录）' : (session?.user.displayName ?? '未登录')}
            </span>
          </button>
          <button
            type="button"
            title="模式与后端设置"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <Link2 className="size-3.5" />
            设置
          </button>
          {!isLocalMode && (
            <button
              type="button"
              onClick={() => authService.logout()}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive transition-colors shrink-0"
            >
              <LogOut className="size-3.5" />
              退出
            </button>
          )}
        </div>
      </div>

      <PersonalCenterDialog open={personalOpen} onOpenChange={setPersonalOpen} />
      <ConnectionSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </aside>
  );
};

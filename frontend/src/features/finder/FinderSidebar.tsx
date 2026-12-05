import * as React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  LogOut,
  Monitor,
  Music,
  Settings,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import { cn } from 'cn';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { PersonalCenterDialog } from '@/src/features/auth/PersonalCenterDialog';
import { ConnectionSettingsDialog } from '@/src/features/finder/ConnectionSettingsDialog';
import { authService } from '@/src/services/authService';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes } from '@/src/utils/formatters';
import { readDropEntries } from '@/src/utils/dropEntries';

interface FinderSidebarProps {
  fm: FileManagerController;
  theme: ThemeMode;
  onToggleTheme: () => void;
  width?: number;
}

const FOLDER_ICON_MAP: Record<string, React.ReactNode> = {
  'fld-desktop': <Monitor className="size-3.5 text-[#007AFF]" />,
  'fld-documents': <FileText className="size-3.5 text-[#007AFF]" />,
  'fld-pictures': <ImageIcon className="size-3.5 text-[#007AFF]" />,
  'fld-projects': <Code2 className="size-3.5 text-[#007AFF]" />,
  'fld-media': <Music className="size-3.5 text-[#007AFF]" />,
};

const KEYBOARD_SHORTCUTS: Array<{ keys: string; label: string }> = [
  { keys: 'Space', label: '快速预览' },
  { keys: '⌘ / Ctrl + A', label: '全选' },
  { keys: '⌘ / Ctrl + C', label: '复制' },
  { keys: '⌘ / Ctrl + X', label: '剪切' },
  { keys: '⌘ / Ctrl + V', label: '粘贴' },
  { keys: 'Enter / F2', label: '重命名（文件夹 Enter 打开）' },
  { keys: 'Delete / Backspace', label: '移到废纸篓（废纸篓中为彻底删除）' },
  { keys: 'Esc', label: '取消选择' },
];

export const FinderSidebar: React.FC<FinderSidebarProps> = ({
  fm,
  theme,
  onToggleTheme,
  width = 240,
}) => {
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
    const dropped = await readDropEntries(event.dataTransfer);
    if (dropped.length > 0) {
      await fm.uploadDroppedFiles(dropped, targetId);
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

  const FOLDER_INDENT = 14;

  const flatFolders = React.useMemo(() => {
    const rows: Array<{ folder: FileNode; depth: number }> = [];
    const walk = (parentId: string | null, depth: number) => {
      const siblings = foldersByParent.get(parentId) ?? [];
      siblings.forEach((folder) => {
        rows.push({ folder, depth });
        if (expandedFolders.has(folder.id) && (foldersByParent.get(folder.id)?.length ?? 0) > 0) {
          walk(folder.id, depth + 1);
        }
      });
    };
    walk(null, 0);
    return rows;
  }, [foldersByParent, expandedFolders]);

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
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);

  React.useEffect(() => authService.subscribe(forceUpdate), []);

  const asideRef = React.useRef<HTMLElement | null>(null);
  const activeFolderRef = React.useRef<FileNode | null>(null);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F2' || event.defaultPrevented) return;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !asideRef.current?.contains(active)) return;
      const folder = activeFolderRef.current;
      if (!folder) return;
      event.preventDefault();
      fm.setDialogs((d) => ({ ...d, renameNode: folder }));
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fm.setDialogs]);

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

  const renderFolderRows = () =>
    flatFolders.map(({ folder, depth }) => {
      const children = foldersByParent.get(folder.id) ?? [];
      const expanded = expandedFolders.has(folder.id);
      const active = isNavActive({ parentId: folder.id });
      const selectFolder = () => {
        activeFolderRef.current = folder;
        if (children.length > 0) {
          setExpandedFolders((prev) => new Set(prev).add(folder.id));
        }
        fm.navigateTo({ parentId: folder.id });
      };

      return (
        <div
          key={folder.id}
          style={{ paddingLeft: 8 + depth * FOLDER_INDENT }}
          className={cn(
            'flex w-full items-center gap-1.5 border-b border-border/10 py-[7px] pr-3 text-xs transition-colors',
            active
              ? 'bg-[#007AFF]/10 font-medium text-[#007AFF]'
              : 'text-foreground hover:bg-secondary',
            dropTarget === folder.id && 'bg-[#007AFF]/12 ring-2 ring-[#007AFF]'
          )}
          onDragOver={(e) => handleDragOver(e, folder.id)}
          onDragLeave={() => handleDragLeave(folder.id)}
          onDrop={(e) => handleDrop(e, folder.id)}
          onClick={selectFolder}
        >
          {children.length > 0 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFolder(folder.id);
              }}
              aria-label={expanded ? `收起 ${folder.name}` : `展开 ${folder.name}`}
              className="inline-flex size-[18px] shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
            >
              {expanded ? (
                <ChevronDown className="size-3" />
              ) : (
                <ChevronRight className="size-3" />
              )}
            </button>
          ) : (
            <span className="inline-block size-[18px] shrink-0" aria-hidden />
          )}
          <ContextMenu>
            <ContextMenuTrigger className="block min-w-0 flex-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectFolder();
                }}
                onFocus={() => {
                  activeFolderRef.current = folder;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'F2') {
                    e.preventDefault();
                    e.stopPropagation();
                    fm.setDialogs((d) => ({ ...d, renameNode: folder }));
                  }
                }}
                className="flex w-full min-w-0 items-center gap-[7px] text-left"
              >
                <span className="shrink-0">
                  {FOLDER_ICON_MAP[folder.id] || <Folder className="size-3.5 text-[#007AFF]" />}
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
      );
    });

  return (
    <aside
      ref={asideRef}
      style={{ width }}
      className="shrink-0 flex flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-2xl select-none"
    >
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
          <nav className="overflow-hidden rounded-lg border border-border/10 bg-background/30">
            <ContextMenu>
              <ContextMenuTrigger className="block w-full">
                <div
                  onDragOver={(e) => handleDragOver(e, null)}
                  onDragLeave={() => handleDragLeave(null)}
                  onDrop={(e) => handleDrop(e, null)}
                  onClick={() => fm.navigateTo({ parentId: null })}
                  className={cn(
                    'flex w-full items-center gap-1.5 border-b border-border/10 py-[7px] pl-2 pr-3 text-xs transition-colors',
                    isNavActive({ parentId: null })
                      ? 'bg-[#007AFF]/10 font-medium text-[#007AFF]'
                      : 'text-foreground hover:bg-secondary',
                    dropTarget === '__root__' && 'bg-[#007AFF]/12 ring-2 ring-[#007AFF]'
                  )}
                >
                  <span className="inline-block size-[18px] shrink-0" aria-hidden />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      fm.navigateTo({ parentId: null });
                    }}
                    className="flex min-w-0 flex-1 items-center gap-[7px] text-left"
                  >
                    <HardDrive className="size-3.5 shrink-0 text-[#007AFF]" />
                    <span className="truncate">全部文件</span>
                  </button>
                </div>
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

            {renderFolderRows()}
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
          {isLocalMode ? (
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger
                  aria-label="设置"
                  onClick={() => setSettingsOpen(true)}
                  className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                >
                  <Settings className="size-4" />
                </TooltipTrigger>
                <TooltipContent>设置</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  aria-label="键盘快捷键"
                  onClick={() => setShortcutsOpen(true)}
                  className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                >
                  <Keyboard className="size-4" />
                </TooltipTrigger>
                <TooltipContent>键盘快捷键</TooltipContent>
              </Tooltip>
            </div>
          ) : (
            <>
              <button
                type="button"
                title="个人中心"
                onClick={() => setPersonalOpen(true)}
                className="flex-1 min-w-0 flex items-center gap-2 px-1 py-0.5 -mx-1 rounded-lg hover:bg-sidebar-accent/70 transition-colors text-left"
              >
                <div className="size-6 rounded-full bg-[#007AFF]/12 flex items-center justify-center shrink-0">
                  <UserRound className="size-3.5 text-[#007AFF]" />
                </div>
                <span className="truncate text-[11px] text-foreground/80">
                  {session?.user.displayName ?? '未登录'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => authService.logout()}
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-destructive transition-colors shrink-0"
              >
                <LogOut className="size-3.5" />
                退出
              </button>
            </>
          )}
        </div>
      </div>

      <PersonalCenterDialog open={personalOpen} onOpenChange={setPersonalOpen} />
      <ConnectionSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        theme={theme}
        onToggleTheme={onToggleTheme}
      />

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base">键盘快捷键</DialogTitle>
          </DialogHeader>
          <div className="space-y-1">
            {KEYBOARD_SHORTCUTS.map((item) => (
              <div
                key={item.keys}
                className="flex items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-sm"
              >
                <span className="text-muted-foreground">{item.label}</span>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </aside>
  );
};

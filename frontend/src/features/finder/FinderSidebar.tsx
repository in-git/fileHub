import * as React from 'react';
import {
  Clock,
  Code2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Monitor,
  Music,
  ServerCog,
  Star,
  Trash2,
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
import { serviceRegistry } from '@/src/services/serviceRegistry';
import { formatBytes } from '@/src/utils/formatters';

interface FinderSidebarProps {
  fm: FileManagerController;
}

const FOLDER_ICON_MAP: Record<string, React.ReactNode> = {
  'fld-desktop': <Monitor className="size-4 text-[#007AFF]" />,
  'fld-documents': <FileText className="size-4 text-[#007AFF]" />,
  'fld-pictures': <ImageIcon className="size-4 text-[#007AFF]" />,
  'fld-projects': <Code2 className="size-4 text-[#007AFF]" />,
  'fld-media': <Music className="size-4 text-[#007AFF]" />,
};

export const FinderSidebar: React.FC<FinderSidebarProps> = ({ fm }) => {
  const rootFolders = React.useMemo(
    () => fm.folderTree.filter((f) => f.parentId === null),
    [fm.folderTree]
  );

  const backendConfig = serviceRegistry.getConfig();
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

  return (
    <aside className="w-60 shrink-0 flex flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-2xl select-none">
      {/* macOS Traffic Light Chrome + Workspace Identity */}
      <div className="h-12 px-4 flex items-center justify-between border-b border-sidebar-border/70">
        <div className="flex items-center gap-2">
          <span className="size-3 rounded-full bg-[#FF5F56] ring-1 ring-black/10" />
          <span className="size-3 rounded-full bg-[#FFBD2E] ring-1 ring-black/10" />
          <span className="size-3 rounded-full bg-[#27C93F] ring-1 ring-black/10" />
        </div>
        <span className="font-heading text-xs font-semibold tracking-tight text-muted-foreground">
          访达 · Finder
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Favorites */}
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-muted-foreground">
            个人收藏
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
              onClick={() => fm.navigateTo({ parentId: null })}
              className={cn(
                'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                isNavActive({ parentId: null })
                  ? 'bg-sidebar-accent text-foreground font-medium'
                  : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70'
              )}
            >
              <HardDrive className="size-4 text-[#007AFF] shrink-0" />
              <span className="truncate">全部文件</span>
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

            {rootFolders.map((folder) => (
              <ContextMenu key={folder.id}>
                <ContextMenuTrigger className="block w-full">
                  <button
                    type="button"
                    onClick={() => fm.navigateTo({ parentId: folder.id })}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                      isNavActive({ parentId: folder.id })
                        ? 'bg-sidebar-accent text-foreground font-medium'
                        : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70'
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
                </ContextMenuContent>
              </ContextMenu>
            ))}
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
        <div className="px-1 space-y-1.5">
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
        </div>

        <button
          type="button"
          onClick={() => fm.setDialogs((d) => ({ ...d, backendSettingsOpen: true }))}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-border bg-background/80 hover:bg-background text-xs transition-colors"
        >
          <span className="flex items-center gap-2 text-foreground font-medium truncate">
            <ServerCog className="size-3.5 text-[#007AFF] shrink-0" />
            <span className="truncate">后端接口配置</span>
          </span>
          <span className="text-[11px] font-mono text-muted-foreground shrink-0">
            {backendConfig.adapterMode === 'rest' ? 'REST' : '沙箱'}
          </span>
        </button>
      </div>
    </aside>
  );
};

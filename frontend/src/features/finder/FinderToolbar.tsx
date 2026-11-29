import * as React from 'react';
import {
  ArrowDownAZ,
  ChevronLeft,
  ChevronRight,
  Columns3,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Globe,
  LayoutGrid,
  List,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PathBreadcrumb, type BreadcrumbSegment } from '@/components/common/PathBreadcrumb';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { ThemeMode } from '@/src/hooks/useTheme';
import type { SortField, ViewMode } from '@/src/types/fileSystem';

interface FinderToolbarProps {
  fm: FileManagerController;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onTriggerUpload: () => void;
}

export const FinderToolbar: React.FC<FinderToolbarProps> = ({
  fm,
  theme,
  onToggleTheme,
  onTriggerUpload,
}) => {
  const segments: BreadcrumbSegment[] = React.useMemo(() => {
    if (fm.searchQuery.trim()) {
      return [{ id: null, label: `搜索结果：“${fm.searchQuery.trim()}”` }];
    }
    if (fm.currentLocation.special === 'recents') {
      return [{ id: null, label: '最近项目' }];
    }
    if (fm.currentLocation.special === 'starred') {
      return [{ id: null, label: '星标收藏' }];
    }
    if (fm.currentLocation.special === 'trash') {
      return [{ id: null, label: '废纸篓' }];
    }
    return [
      { id: null, label: '全部文件' },
      ...fm.breadcrumbs.map((b) => ({ id: b.id, label: b.name })),
    ];
  }, [fm.searchQuery, fm.currentLocation, fm.breadcrumbs]);

  const canCreate = !fm.currentLocation.special;
  const isTrash = fm.currentLocation.special === 'trash';

  return (
    <header className="h-12 px-3 sm:px-4 flex items-center justify-between gap-3 border-b border-border bg-background/85 backdrop-blur-xl shrink-0">
      {/* Left: Navigation History & Breadcrumb */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!fm.canGoBack}
            onClick={fm.goBack}
            title="后退"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!fm.canGoForward}
            onClick={fm.goForward}
            title="前进"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>

        <PathBreadcrumb
          segments={segments}
          onNavigate={(id) => fm.navigateTo({ parentId: id })}
          className="hidden sm:flex"
        />
      </div>

      {/* Center/Right: View Switcher, Sort, Actions, Search & Theme */}
      <div className="flex items-center gap-2 shrink-0">
        {/* View Mode Segmented Control */}
        <div
          role="group"
          aria-label="视图切换"
          className="inline-flex items-center p-0.5 rounded-lg bg-muted border border-border"
        >
          {(
            [
              { id: 'grid', icon: LayoutGrid, label: '图标' },
              { id: 'list', icon: List, label: '列表' },
              { id: 'column', icon: Columns3, label: '分栏' },
            ] as Array<{ id: ViewMode; icon: React.ComponentType<{ className?: string }>; label: string }>
          ).map((item) => {
            const Icon = item.icon;
            const active = fm.viewMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={`${item.label}视图`}
                onClick={() => fm.setViewMode(item.id)}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="size-3.5" />
                <span className="hidden lg:inline">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sort Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="outline" size="xs" className="gap-1.5 whitespace-nowrap shrink-0" />
            }
          >
            <ArrowDownAZ className="size-3.5" />
            <span className="hidden md:inline">排序</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44 rounded-xl">
            <DropdownMenuLabel className="text-[11px]">排序依据</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={fm.sortBy}
              onValueChange={(v) => fm.setSortBy(v as SortField)}
            >
              <DropdownMenuRadioItem value="name">名称</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="updatedAt">修改日期</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="size">文件大小</DropdownMenuRadioItem>
              <ContextMenuFriendlyKindItem />
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={fm.sortOrder === 'asc'}
              onCheckedChange={() =>
                fm.setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))
              }
            >
              升序排列
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Create / Upload or Empty Trash */}
        {isTrash ? (
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={fm.items.length === 0}
            onClick={() => fm.setDialogs((d) => ({ ...d, confirmEmptyTrash: true }))}
            className="gap-1 whitespace-nowrap shrink-0"
          >
            <Trash2 className="size-3.5" />
            清空废纸篓
          </Button>
        ) : (
          canCreate && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button type="button" variant="outline" size="xs" className="gap-1 whitespace-nowrap shrink-0" />
                  }
                >
                  <Plus className="size-3.5" />
                  <span className="hidden sm:inline">新建</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 rounded-xl">
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFolderOpen: true,
                        newFolderParentId: fm.currentLocation.parentId,
                      }))
                    }
                  >
                    <FolderPlus className="size-4 text-[#007AFF]" />
                    新建文件夹
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFileOpen: true,
                        newFileParentId: fm.currentLocation.parentId,
                        newFilePresetExt: 'md',
                      }))
                    }
                  >
                    <FileText className="size-4 text-[#007AFF]" />
                    Markdown 文稿 (.md)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFileOpen: true,
                        newFileParentId: fm.currentLocation.parentId,
                        newFilePresetExt: 'txt',
                      }))
                    }
                  >
                    <FilePlus2 className="size-4" />
                    纯文本文档 (.txt)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFileOpen: true,
                        newFileParentId: fm.currentLocation.parentId,
                        newFilePresetExt: 'ts',
                      }))
                    }
                  >
                    <FileCode2 className="size-4 text-[#007AFF]" />
                    TypeScript 代码 (.ts)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFileOpen: true,
                        newFileParentId: fm.currentLocation.parentId,
                        newFilePresetExt: 'csv',
                      }))
                    }
                  >
                    <FileSpreadsheet className="size-4 text-[#34C759]" />
                    CSV 电子表格 (.csv)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      fm.setDialogs((d) => ({
                        ...d,
                        newFileOpen: true,
                        newFileParentId: fm.currentLocation.parentId,
                        newFilePresetExt: 'html',
                      }))
                    }
                  >
                    <Globe className="size-4 text-[#5856D6]" />
                    HTML 网页 (.html)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                size="xs"
                onClick={onTriggerUpload}
                className="gap-1.5 whitespace-nowrap shrink-0"
              >
                <Upload className="size-3.5" />
                <span className="hidden sm:inline">上传</span>
              </Button>
            </>
          )
        )}

        {/* Live Search */}
        <div className="relative w-36 sm:w-48">
          <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={fm.searchQuery}
            onChange={(e) => fm.setSearchQuery(e.target.value)}
            placeholder="搜索文件..."
            className="h-7 pl-8 pr-7 text-xs rounded-lg bg-muted/60"
          />
          {fm.searchQuery && (
            <button
              type="button"
              onClick={() => fm.setSearchQuery('')}
              aria-label="清除搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>

        {/* Light / Dark Mode Toggle */}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={onToggleTheme}
          title={theme === 'light' ? '切换到深色外观' : '切换到浅色外观'}
        >
          {theme === 'light' ? <Moon className="size-4" /> : <Sun className="size-4" />}
        </Button>
      </div>
    </header>
  );
};

function ContextMenuFriendlyKindItem() {
  return <DropdownMenuRadioItem value="kind">文件类型</DropdownMenuRadioItem>;
}

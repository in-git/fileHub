import * as React from 'react';
import { FolderOpen, Search, Star, Trash2, UploadCloud } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { useFileManager } from '@/src/hooks/useFileManager';
import { useKeyboardShortcuts } from '@/src/hooks/useKeyboardShortcuts';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { FinderSidebar } from '@/src/features/finder/FinderSidebar';
import { FinderToolbar } from '@/src/features/finder/FinderToolbar';
import { FinderStatusBar } from '@/src/features/finder/FinderStatusBar';
import { CanvasContextMenu } from '@/src/features/finder/FinderContextMenus';
import { FinderGridView } from '@/src/features/finder/FinderGridView';
import { FinderListView } from '@/src/features/finder/FinderListView';
import { FinderColumnView } from '@/src/features/finder/FinderColumnView';
import { FinderDialogs } from '@/src/features/finder/FinderDialogs';
import { QuickLookModal } from '@/src/features/preview/QuickLookModal';

interface FinderWorkspaceProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export const FinderWorkspace: React.FC<FinderWorkspaceProps> = ({
  theme,
  onToggleTheme,
}) => {
  const fm = useFileManager();
  useKeyboardShortcuts(fm);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const [externalDragOver, setExternalDragOver] = React.useState(false);
  const [marquee, setMarquee] = React.useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const marqueeDragRef = React.useRef<{
    startX: number;
    startY: number;
    base: string[];
    moved: boolean;
  } | null>(null);
  const marqueeMovedRef = React.useRef(false);

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || fm.viewMode === 'column') return;
    const target = e.target as HTMLElement;
    if (
      target.closest('[data-node-id]') ||
      target.closest('button, a, input, [role="button"]')
    ) {
      return;
    }

    const additive = e.metaKey || e.ctrlKey || e.shiftKey;
    marqueeDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      base: additive ? fm.selectedIds : [],
      moved: false,
    };
    if (!additive) fm.clearSelection();
  };

  React.useEffect(() => {
    const handleMove = (e: MouseEvent) => {
      const drag = marqueeDragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      drag.moved = true;
      marqueeMovedRef.current = true;

      const rect = {
        left: Math.min(drag.startX, e.clientX),
        top: Math.min(drag.startY, e.clientY),
        width: Math.abs(dx),
        height: Math.abs(dy),
      };
      setMarquee(rect);

      const container = canvasRef.current;
      if (!container) return;
      const hits: string[] = [];
      container.querySelectorAll<HTMLElement>('[data-node-id]').forEach((el) => {
        const box = el.getBoundingClientRect();
        const intersected =
          box.left < rect.left + rect.width &&
          box.right > rect.left &&
          box.top < rect.top + rect.height &&
          box.bottom > rect.top;
        if (intersected && el.dataset.nodeId) hits.push(el.dataset.nodeId);
      });
      fm.setSelection(Array.from(new Set([...drag.base, ...hits])));
    };

    const handleUp = () => {
      if (!marqueeDragRef.current) return;
      marqueeDragRef.current = null;
      setMarquee(null);
      window.setTimeout(() => {
        marqueeMovedRef.current = false;
      }, 0);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [fm.setSelection]);

  const triggerUpload = React.useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await fm.uploadLocalFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleCanvasDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setExternalDragOver(true);
    }
  };

  const handleCanvasDrop = async (e: React.DragEvent) => {
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      setExternalDragOver(false);
      await fm.uploadLocalFiles(e.dataTransfer.files);
    } else {
      setExternalDragOver(false);
    }
  };

  const renderEmptyState = () => {
    if (fm.searchQuery.trim()) {
      return (
        <EmptyState
          icon={<Search className="size-6" />}
          title="没有找到匹配的文件"
          description={`未找到名称或备注包含 “${fm.searchQuery.trim()}” 的项目。`}
          actionLabel="清除搜索"
          onAction={() => fm.setSearchQuery('')}
        />
      );
    }
    if (fm.currentLocation.special === 'trash') {
      return (
        <EmptyState
          icon={<Trash2 className="size-6" />}
          title="废纸篓是空的"
          description="已删除的文件和文件夹会暂存于此，您可以随时还原或彻底清空。"
        />
      );
    }
    if (fm.currentLocation.special === 'starred') {
      return (
        <EmptyState
          icon={<Star className="size-6" />}
          title="暂无星标收藏"
          description="右键任意文件或文件夹并选择“添加到星标收藏”，即可在此快速访问。"
        />
      );
    }
    return (
      <EmptyState
        icon={<FolderOpen className="size-6" />}
        title="此文件夹为空"
        description="右键空白处可新建文件夹、创建各类文稿，或将本地文件直接拖拽到此处上传。"
        actionLabel="上传文件"
        onAction={triggerUpload}
      />
    );
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-background text-foreground">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      <FinderSidebar fm={fm} />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <FinderToolbar
          fm={fm}
          theme={theme}
          onToggleTheme={onToggleTheme}
          onTriggerUpload={triggerUpload}
        />

        {fm.uploadProgress && (
          <div className="px-4 py-1.5 border-b border-border bg-[#007AFF]/8 flex items-center justify-between gap-4 text-xs">
            <span className="truncate text-foreground">
              正在上传：{fm.uploadProgress.fileName}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-32 h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-[#007AFF] transition-all duration-150"
                  style={{ width: `${fm.uploadProgress.percent}%` }}
                />
              </div>
              <span className="font-mono tabular-nums text-muted-foreground w-9 text-right">
                {fm.uploadProgress.percent}%
              </span>
            </div>
          </div>
        )}

        <main
          className="relative flex-1 min-h-0 overflow-hidden flex flex-col"
          onDragOver={handleCanvasDragOver}
          onDragLeave={() => setExternalDragOver(false)}
          onDrop={handleCanvasDrop}
        >
          <CanvasContextMenu fm={fm} onTriggerUpload={triggerUpload}>
            <div
              ref={canvasRef}
              onMouseDown={handleCanvasMouseDown}
              onClickCapture={(e) => {
                if (marqueeMovedRef.current) {
                  e.stopPropagation();
                  e.preventDefault();
                }
              }}
              className="flex-1 min-h-0 overflow-auto"
            >
              {fm.loading ? (
                <div className="p-6 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-28 rounded-xl bg-muted/60 animate-pulse border border-border/50"
                    />
                  ))}
                </div>
              ) : fm.items.length === 0 ? (
                <div className="h-full flex items-center justify-center">
                  {renderEmptyState()}
                </div>
              ) : fm.viewMode === 'grid' ? (
                <FinderGridView fm={fm} />
              ) : fm.viewMode === 'list' ? (
                <FinderListView fm={fm} />
              ) : (
                <FinderColumnView fm={fm} />
              )}
            </div>
          </CanvasContextMenu>

          {externalDragOver && (
            <div className="pointer-events-none absolute inset-3 rounded-2xl border-2 border-dashed border-[#007AFF] bg-[#007AFF]/8 backdrop-blur-xs flex flex-col items-center justify-center gap-2 z-30">
              <UploadCloud className="size-10 text-[#007AFF]" />
              <div className="font-heading text-sm font-semibold text-[#007AFF]">
                松开鼠标即可上传到当前目录
              </div>
            </div>
          )}
        </main>

        <FinderStatusBar fm={fm} />
      </div>

      {marquee && (
        <div
          className="fixed z-50 pointer-events-none rounded-sm border border-[#007AFF]/70 bg-[#007AFF]/12"
          style={{
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height,
          }}
        />
      )}

      <QuickLookModal
        node={fm.dialogs.previewNode}
        initialMode={fm.dialogs.previewInitialTab}
        onClose={() => fm.setDialogs((d) => ({ ...d, previewNode: null }))}
        onSaved={fm.refresh}
        onOpenInfo={(node) => fm.setDialogs((d) => ({ ...d, infoNode: node }))}
        onExtractArchive={fm.extractArchive}
      />

      <FinderDialogs fm={fm} />
    </div>
  );
};

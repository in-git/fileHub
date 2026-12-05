import * as React from 'react';
import { FolderOpen, Loader2, Search, Star, Trash2, UploadCloud } from 'lucide-react';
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
import { FinderMediaView } from '@/src/features/finder/FinderMediaView';
import { FinderDialogs } from '@/src/features/finder/FinderDialogs';
import { UploadQueueDock } from '@/src/features/finder/UploadQueueDock';
import { QuickLookModal } from '@/src/features/preview/QuickLookModal';
import { isTauriDesktop } from '@/src/utils/tauriWindow';
import { readDropEntries } from '@/src/utils/dropEntries';
import {
  isNativeUploadAvailable,
  listenNativeDrop,
  pickNativeFiles,
} from '@/src/utils/nativeUpload';

interface FinderWorkspaceProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const SIDEBAR_WIDTH_KEY = 'finder_sidebar_width_v1';
const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 420;

function loadSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(saved) && saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH) {
      return saved;
    }
  } catch {
    // ignore
  }
  return DEFAULT_SIDEBAR_WIDTH;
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
  const marqueePointerRef = React.useRef({ x: 0, y: 0 });
  const marqueeRafRef = React.useRef<number | null>(null);
  const marqueeLastRectRef = React.useRef<string | null>(null);
  const marqueeLastHitsRef = React.useRef<string | null>(null);

  const [sidebarWidth, setSidebarWidth] = React.useState<number>(loadSidebarWidth);
  const sidebarResizingRef = React.useRef(false);

  React.useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
    } catch {
      // ignore
    }
  }, [sidebarWidth]);

  React.useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (!sidebarResizingRef.current) return;
      const next = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, e.clientX));
      setSidebarWidth(next);
    };
    const handleUp = () => {
      if (!sidebarResizingRef.current) return;
      sidebarResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, []);

  const handleSidebarResizeStart = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sidebarResizingRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('[data-node-id]') ||
      target.closest('button, a, input, [role="button"]')
    ) {
      return;
    }

    const additive = e.metaKey || e.ctrlKey || e.shiftKey;
    marqueePointerRef.current = { x: e.clientX, y: e.clientY };
    marqueeDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      base: additive ? fm.selectedIds : [],
      moved: false,
    };
    if (!additive) fm.clearSelection();
  };

  React.useEffect(() => {
    const MARQUEE_EDGE = 48;
    const MARQUEE_MAX_SPEED = 20;

    const updateSelection = () => {
      const drag = marqueeDragRef.current;
      const container = canvasRef.current;
      if (!drag || !container || !drag.moved) return;
      const { x, y } = marqueePointerRef.current;
      const rect = {
        left: Math.min(drag.startX, x),
        top: Math.min(drag.startY, y),
        width: Math.abs(x - drag.startX),
        height: Math.abs(y - drag.startY),
      };
      const rectKey = `${rect.left},${rect.top},${rect.width},${rect.height}`;
      if (marqueeLastRectRef.current !== rectKey) {
        marqueeLastRectRef.current = rectKey;
        setMarquee(rect);
      }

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
      const hitsKey = hits.join('|');
      if (marqueeLastHitsRef.current !== hitsKey) {
        marqueeLastHitsRef.current = hitsKey;
        fm.setSelection(Array.from(new Set([...drag.base, ...hits])));
      }
    };

    const tick = () => {
      const drag = marqueeDragRef.current;
      const container = canvasRef.current;
      if (!drag || !container) {
        marqueeRafRef.current = null;
        return;
      }
      if (drag.moved) {
        const bounds = container.getBoundingClientRect();
        const { x, y } = marqueePointerRef.current;
        let dx = 0;
        let dy = 0;
        if (x < bounds.left + MARQUEE_EDGE) {
          dx = -Math.ceil(((bounds.left + MARQUEE_EDGE - x) / MARQUEE_EDGE) * MARQUEE_MAX_SPEED);
        } else if (x > bounds.right - MARQUEE_EDGE) {
          dx = Math.ceil(((x - (bounds.right - MARQUEE_EDGE)) / MARQUEE_EDGE) * MARQUEE_MAX_SPEED);
        }
        if (y < bounds.top + MARQUEE_EDGE) {
          dy = -Math.ceil(((bounds.top + MARQUEE_EDGE - y) / MARQUEE_EDGE) * MARQUEE_MAX_SPEED);
        } else if (y > bounds.bottom - MARQUEE_EDGE) {
          dy = Math.ceil(((y - (bounds.bottom - MARQUEE_EDGE)) / MARQUEE_EDGE) * MARQUEE_MAX_SPEED);
        }
        if (dx || dy) container.scrollBy(dx, dy);
        updateSelection();
      }
      marqueeRafRef.current = window.requestAnimationFrame(tick);
    };

    const handleMove = (e: MouseEvent) => {
      const drag = marqueeDragRef.current;
      if (!drag) return;
      marqueePointerRef.current = { x: e.clientX, y: e.clientY };
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      drag.moved = true;
      marqueeMovedRef.current = true;
      updateSelection();
      if (marqueeRafRef.current === null) {
        marqueeRafRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handleUp = () => {
      if (!marqueeDragRef.current) return;
      marqueeDragRef.current = null;
      setMarquee(null);
      marqueeLastRectRef.current = null;
      marqueeLastHitsRef.current = null;
      if (marqueeRafRef.current !== null) {
        window.cancelAnimationFrame(marqueeRafRef.current);
        marqueeRafRef.current = null;
      }
      window.setTimeout(() => {
        marqueeMovedRef.current = false;
      }, 0);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (marqueeRafRef.current !== null) {
        window.cancelAnimationFrame(marqueeRafRef.current);
        marqueeRafRef.current = null;
      }
    };
  }, [fm.setSelection]);

  const triggerUpload = React.useCallback(() => {
    if (isNativeUploadAvailable()) {
      void pickNativeFiles().then((paths) => {
        if (paths.length > 0) void fm.uploadNativeFiles(paths);
      });
      return;
    }
    fileInputRef.current?.click();
  }, [fm.uploadNativeFiles]);

  const nativeUploadRef = React.useRef(fm.uploadNativeFiles);
  nativeUploadRef.current = fm.uploadNativeFiles;

  React.useEffect(() => {
    if (!isNativeUploadAvailable()) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void listenNativeDrop((payload) => {
      if (payload.type === 'enter' || payload.type === 'over') {
        setExternalDragOver(true);
      } else if (payload.type === 'leave') {
        setExternalDragOver(false);
      } else if (payload.type === 'drop') {
        setExternalDragOver(false);
        if (payload.paths.length > 0) void nativeUploadRef.current(payload.paths);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else dispose = fn;
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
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
    setExternalDragOver(false);
    const dropped = await readDropEntries(e.dataTransfer);
    if (dropped.length === 0) return;
    e.preventDefault();
    await fm.uploadDroppedFiles(dropped);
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
    <div
      className={`h-screen w-screen overflow-hidden flex bg-background text-foreground ${
        isTauriDesktop() ? 'pt-7' : ''
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      <FinderSidebar
        fm={fm}
        theme={theme}
        onToggleTheme={onToggleTheme}
        width={sidebarWidth}
      />

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整侧边栏宽度"
        title="拖拽调整侧边栏宽度"
        onPointerDown={handleSidebarResizeStart}
        className="w-[3px] shrink-0 cursor-col-resize bg-transparent hover:bg-[#007AFF]/40 active:bg-[#007AFF]/60 transition-colors z-10"
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <FinderToolbar fm={fm} onTriggerUpload={triggerUpload} />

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
                <div className="h-full flex flex-col items-center justify-center gap-3 text-muted-foreground">
                  <Loader2 className="size-7 animate-spin text-[#007AFF]" />
                  <span className="text-xs">正在加载文件…</span>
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
                <FinderMediaView fm={fm} />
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

      <UploadQueueDock
        tasks={fm.uploadTasks}
        onClearFinished={fm.clearFinishedUploads}
      />
    </div>
  );
};

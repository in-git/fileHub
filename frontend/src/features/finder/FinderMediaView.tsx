import * as React from 'react';
import { ImageOff, Play } from 'lucide-react';
import { cn } from 'cn';
import { FileGlyph } from '@/components/common/FileGlyph';
import { StarToggle } from '@/components/common/StarToggle';
import { NodeContextMenu } from '@/src/features/finder/FinderContextMenus';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes, getPreviewCapability } from '@/src/utils/formatters';
import {
  canDragFilesToOs,
  prepareFileDragToOs,
  startFileDragToOs,
} from '@/src/utils/nativeDrag';
import { readDropEntries } from '@/src/utils/dropEntries';

interface FinderMediaViewProps {
  fm: FileManagerController;
}

const MASONRY_ROW_UNIT = 4;
const MASONRY_GAP = 12;

/** 媒体视图：瀑布流展示图片/视频（并保留文件夹用于导航），其余文件不展示 */
export const FinderMediaView: React.FC<FinderMediaViewProps> = ({ fm }) => {
  const mediaItems = React.useMemo(
    () =>
      fm.items.filter((node) => {
        if (node.kind === 'folder') return true;
        const capability = getPreviewCapability(node);
        return capability === 'image' || capability === 'video';
      }),
    [fm.items]
  );

  const columnWidth = Math.max(140, Math.round(fm.iconScale * 2.2));

  if (mediaItems.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2.5 text-muted-foreground">
        <ImageOff className="size-7 opacity-50" />
        <span className="text-xs">此目录没有图片或视频</span>
      </div>
    );
  }

  return (
    <div
      className="p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) fm.clearSelection();
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(auto-fill, minmax(${columnWidth}px, 1fr))`,
          gridAutoRows: `${MASONRY_ROW_UNIT}px`,
          gridAutoFlow: 'dense',
          columnGap: MASONRY_GAP,
          rowGap: 0,
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) fm.clearSelection();
        }}
      >
        {mediaItems.map((node) => (
          <MasonryItem
            key={node.id}
            node={node}
            fm={fm}
            selected={fm.selectedIds.includes(node.id)}
            isCut={
              fm.clipboard?.mode === 'cut' && fm.clipboard.nodeIds.includes(node.id)
            }
            rowUnit={MASONRY_ROW_UNIT}
            gap={MASONRY_GAP}
          />
        ))}
      </div>
    </div>
  );
};

interface MasonryItemProps {
  node: FileNode;
  fm: FileManagerController;
  selected: boolean;
  isCut: boolean;
  rowUnit: number;
  gap: number;
}

/** 按卡片实际高度计算跨行数，让瀑布流始终紧密填满每一列。 */
const MasonryItem: React.FC<MasonryItemProps> = ({
  node,
  fm,
  selected,
  isCut,
  rowUnit,
  gap,
}) => {
  const wrapperRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const content = wrapper?.firstElementChild;
    if (!wrapper || !content) return;
    const applySpan = () => {
      const span = Math.max(1, Math.ceil((content.getBoundingClientRect().height + gap) / rowUnit));
      wrapper.style.gridRowEnd = `span ${span}`;
    };
    applySpan();
    const observer = new ResizeObserver(applySpan);
    observer.observe(content);
    return () => observer.disconnect();
  }, [rowUnit, gap]);

  return (
    <div ref={wrapperRef} style={{ minWidth: 0 }}>
      <MediaTile node={node} fm={fm} selected={selected} isCut={isCut} />
    </div>
  );
};

interface MediaTileProps {
  node: FileNode;
  fm: FileManagerController;
  selected: boolean;
  isCut: boolean;
}

const MediaTile: React.FC<MediaTileProps> = ({ node, fm, selected, isCut }) => {
  const capability = getPreviewCapability(node);
  const isFolder = node.kind === 'folder';
  const isMedia = capability === 'image' || capability === 'video';

  const [previewUrl, setPreviewUrl] = React.useState<string | null>(
    node.thumbnailUrl || null
  );
  const [visible, setVisible] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [dimensions, setDimensions] = React.useState<{ w: number; h: number } | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const tileRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isMedia || previewUrl) return;
    const element = tileRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [isMedia, previewUrl]);

  React.useEffect(() => {
    if (!visible || previewUrl) return;
    let cancelled = false;
    serviceRegistry
      .getActiveService()
      .getPreviewUrl(node.id)
      .then((url) => {
        if (cancelled) return;
        if (url) {
          setPreviewUrl(url);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, previewUrl, node.id]);

  const handleDragStart = (e: React.DragEvent) => {
    const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
    if (canDragFilesToOs() && node.kind === 'file' && !node.isTrashed) {
      e.preventDefault();
      startFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
      return;
    }
    e.dataTransfer.setData('application/x-finder-nodes', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const raw = e.dataTransfer.getData('application/x-finder-nodes');
    if (raw) {
      try {
        const ids = JSON.parse(raw) as string[];
        if (!ids.includes(node.id)) {
          await fm.moveNodesTo(ids, node.id);
        }
      } catch {
        // ignore
      }
      return;
    }

    const dropped = await readDropEntries(e.dataTransfer);
    if (dropped.length > 0) {
      await fm.uploadDroppedFiles(dropped, node.id);
    }
  };

  return (
    <NodeContextMenu node={node} fm={fm}>
      <div
        ref={tileRef}
        role="button"
        tabIndex={0}
        data-node-id={node.id}
        draggable={!node.isTrashed}
        onPointerDown={(e) => {
          if (e.button !== 0 || !canDragFilesToOs()) return;
          const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
          prepareFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
        }}
        onDragStart={handleDragStart}
        onDragOver={(e) => {
          if (isFolder && !node.isTrashed) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (isFolder && !node.isTrashed) {
            handleDrop(e);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          fm.selectItem(node.id, {
            multi: e.metaKey || e.ctrlKey,
            range: e.shiftKey,
          });
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          fm.openNode(node);
        }}
        className={cn(
          'group relative block w-full overflow-hidden rounded-xl border border-border bg-card text-left select-none cursor-default outline-none transition-shadow duration-150',
          selected
            ? 'ring-2 ring-[#007AFF] border-transparent'
            : 'hover:shadow-lg hover:shadow-black/5',
          dragOver && 'ring-2 ring-[#007AFF]',
          isCut && 'opacity-50'
        )}
      >
        {isMedia && !failed ? (
          !previewUrl ? (
            <div className="aspect-[4/3] w-full animate-pulse bg-muted" />
          ) : (
            <div className="relative">
              {!loaded && (
                <div className="absolute inset-0 z-10 animate-pulse bg-muted" />
              )}
              {capability === 'image' ? (
                <img
                  src={previewUrl}
                  alt={node.name}
                  loading="lazy"
                  onLoad={(event) => {
                    const image = event.currentTarget;
                    setLoaded(true);
                    if (image.naturalWidth && image.naturalHeight) {
                      setDimensions({ w: image.naturalWidth, h: image.naturalHeight });
                    }
                  }}
                  onError={() => setFailed(true)}
                  className={cn(
                    'w-full block bg-muted',
                    loaded ? 'h-auto' : 'aspect-[4/3] object-cover'
                  )}
                />
              ) : (
                <video
                  src={`${previewUrl}#t=0.1`}
                  preload="metadata"
                  muted
                  playsInline
                  onLoadedMetadata={() => setLoaded(true)}
                  onError={() => setFailed(true)}
                  className={cn(
                    'w-full block bg-black',
                    loaded ? 'h-auto' : 'aspect-[4/3] object-cover'
                  )}
                />
              )}
              {loaded && capability === 'video' && (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="flex size-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm">
                    <Play className="size-4 fill-current" />
                  </span>
                </span>
              )}
              {loaded && capability === 'image' && dimensions && (
                <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white backdrop-blur-sm">
                  {dimensions.w} × {dimensions.h}
                </span>
              )}
            </div>
          )
        ) : (
          <div
            className={cn(
              'aspect-[4/3] flex items-center justify-center',
              isFolder ? 'bg-[#007AFF]/5' : 'bg-muted/40'
            )}
          >
            <FileGlyph
              kind={node.kind}
              name={node.name}
              extension={node.extension}
              size="xl"
              className="size-16"
            />
          </div>
        )}

        <StarToggle
          node={node}
          fm={fm}
          className={cn(
            'absolute top-1.5 right-1.5 z-10 bg-background/70 backdrop-blur-sm',
            !node.isStarred && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          )}
        />

        {isFolder ? (
          <div className="px-2.5 py-2 text-center">
            <div className="truncate text-[11px] font-medium leading-tight text-foreground">
              {node.name}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">文件夹</div>
          </div>
        ) : !isMedia || loaded || failed ? (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-7 pb-2 text-white">
            <div className="truncate text-[11px] font-medium leading-tight drop-shadow">
              {node.name}
            </div>
            <div className="mt-0.5 text-[10px] text-white/75 tabular-nums">
              {`${capability === 'video' ? '视频' : '图片'} · ${formatBytes(node.size)}`}
            </div>
          </div>
        ) : null}
      </div>
    </NodeContextMenu>
  );
};

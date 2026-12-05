import * as React from 'react';
import { cn } from 'cn';
import { FileGlyph } from '@/components/common/FileGlyph';
import { StarToggle } from '@/components/common/StarToggle';
import { NodeContextMenu } from '@/src/features/finder/FinderContextMenus';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes } from '@/src/utils/formatters';
import {
  canDragFilesToOs,
  prepareFileDragToOs,
  startFileDragToOs,
} from '@/src/utils/nativeDrag';
import { readDropEntries } from '@/src/utils/dropEntries';

interface FinderGridViewProps {
  fm: FileManagerController;
}

export const FinderGridView: React.FC<FinderGridViewProps> = ({ fm }) => {
  const [dragOverFolderId, setDragOverFolderId] = React.useState<string | null>(null);

  const handleDragStart = (e: React.DragEvent, node: FileNode) => {
    if (canDragFilesToOs() && node.kind === 'file' && !node.isTrashed) {
      e.preventDefault();
      const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
      startFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
      return;
    }
    const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
    e.dataTransfer.setData('application/x-finder-nodes', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleFolderDrop = async (e: React.DragEvent, folder: FileNode) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);

    const raw = e.dataTransfer.getData('application/x-finder-nodes');
    if (raw) {
      try {
        const ids = JSON.parse(raw) as string[];
        if (!ids.includes(folder.id)) {
          await fm.moveNodesTo(ids, folder.id);
        }
      } catch {
        // ignore
      }
      return;
    }

    const dropped = await readDropEntries(e.dataTransfer);
    if (dropped.length > 0) {
      await fm.uploadDroppedFiles(dropped, folder.id);
    }
  };

  const colWidth = Math.max(80, fm.iconScale + 24);
  const glyphSize = fm.iconScale >= 104 ? 'xl' : 'lg';

  return (
    <div
      className="p-4 grid gap-2 content-start"
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${colWidth}px, 1fr))`,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) fm.clearSelection();
      }}
    >
      {fm.items.map((node) => {
        const selected = fm.selectedIds.includes(node.id);
        const isCut =
          fm.clipboard?.mode === 'cut' && fm.clipboard.nodeIds.includes(node.id);
        const isDropTarget = dragOverFolderId === node.id;

        return (
          <NodeContextMenu key={node.id} node={node} fm={fm}>
            <div
              role="button"
              tabIndex={0}
              data-node-id={node.id}
              draggable={!node.isTrashed}
              onPointerDown={(e) => {
                if (e.button !== 0 || !canDragFilesToOs()) return;
                const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
                prepareFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
              }}
              onDragStart={(e) => handleDragStart(e, node)}
              onDragOver={(e) => {
                if (node.kind === 'folder' && !node.isTrashed) {
                  e.preventDefault();
                  setDragOverFolderId(node.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverFolderId === node.id) setDragOverFolderId(null);
              }}
              onDrop={(e) => {
                if (node.kind === 'folder' && !node.isTrashed) {
                  handleFolderDrop(e, node);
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
                'group relative flex flex-col items-center px-2 pt-2 pb-1.5 rounded-xl transition-colors duration-150 select-none cursor-default outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF]/60',
                selected
                  ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22'
                  : 'hover:bg-muted/60',
                isDropTarget && 'ring-2 ring-[#007AFF] bg-[#007AFF]/12 scale-[1.02]',
                isCut && 'opacity-50'
              )}
            >
              <StarToggle
                node={node}
                fm={fm}
                className={cn(
                  'absolute top-1.5 right-1.5 z-10 bg-background/70 backdrop-blur-sm',
                  !node.isStarred && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                )}
              />

              <div
                className="flex items-center justify-center mb-1 transition-transform duration-150 group-hover:scale-[1.03]"
                style={{
                  width: `${fm.iconScale}px`,
                  height: `${Math.round(fm.iconScale * 0.76)}px`,
                }}
              >
                <FileGlyph
                  kind={node.kind}
                  name={node.name}
                  extension={node.extension}
                  thumbnailUrl={node.thumbnailUrl}
                  size={glyphSize}
                  className={glyphSize === 'xl' ? 'size-20' : 'size-14'}
                />
              </div>

              <div className="w-full text-center px-1">
                <div
                  className={cn(
                    'text-[12px] leading-tight font-medium line-clamp-2 break-all rounded px-0.5',
                    selected
                      ? 'text-[#007AFF] dark:text-[#64B5FF] font-semibold'
                      : 'text-foreground'
                  )}
                >
                  {node.name}
                </div>

                <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground font-mono tabular-nums">
                  <span>{node.kind === 'folder' ? '文件夹' : formatBytes(node.size)}</span>
                </div>
              </div>
            </div>
          </NodeContextMenu>
        );
      })}
    </div>
  );
};

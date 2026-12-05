import * as React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from 'cn';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { FileGlyph } from '@/components/common/FileGlyph';
import { StarToggle } from '@/components/common/StarToggle';
import { NodeContextMenu } from '@/src/features/finder/FinderContextMenus';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { SortField } from '@/src/types/fileSystem';
import { formatBytes, formatFinderDate, getHumanKindLabel } from '@/src/utils/formatters';
import {
  canDragFilesToOs,
  prepareFileDragToOs,
  startFileDragToOs,
} from '@/src/utils/nativeDrag';

interface FinderListViewProps {
  fm: FileManagerController;
}

export const FinderListView: React.FC<FinderListViewProps> = ({ fm }) => {
  const nativeDragEnabled = canDragFilesToOs();

  const handleDragStart = (e: React.DragEvent, nodeId: string) => {
    e.preventDefault();
    const ids = fm.selectedIds.includes(nodeId) ? fm.selectedIds : [nodeId];
    startFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
  };
  const toggleSort = (field: SortField) => {
    if (fm.sortBy === field) {
      fm.setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      fm.setSortBy(field);
      fm.setSortOrder('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (fm.sortBy !== field) return null;
    return fm.sortOrder === 'asc' ? (
      <ArrowUp className="size-3 inline ml-1" />
    ) : (
      <ArrowDown className="size-3 inline ml-1" />
    );
  };

  return (
    <div
      className="h-full"
      onClick={(e) => {
        if (e.target === e.currentTarget) fm.clearSelection();
      }}
    >
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-background/95 backdrop-blur-md">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[44%]">
              <button
                type="button"
                onClick={() => toggleSort('name')}
                className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                名称
                {renderSortIcon('name')}
              </button>
            </TableHead>
            <TableHead className="w-[22%]">
              <button
                type="button"
                onClick={() => toggleSort('updatedAt')}
                className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                修改日期
                {renderSortIcon('updatedAt')}
              </button>
            </TableHead>
            <TableHead className="w-[14%] text-right">
              <button
                type="button"
                onClick={() => toggleSort('size')}
                className="inline-flex items-center justify-end text-xs font-medium text-muted-foreground hover:text-foreground ml-auto"
              >
                大小
                {renderSortIcon('size')}
              </button>
            </TableHead>
            <TableHead className="w-[20%]">
              <button
                type="button"
                onClick={() => toggleSort('kind')}
                className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                类型
                {renderSortIcon('kind')}
              </button>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fm.items.map((node) => {
            const selected = fm.selectedIds.includes(node.id);
            const isCut =
              fm.clipboard?.mode === 'cut' && fm.clipboard.nodeIds.includes(node.id);

            return (
              <NodeContextMenu key={node.id} node={node} fm={fm}>
                <TableRow
                  data-node-id={node.id}
                  draggable={nativeDragEnabled && node.kind === 'file' && !node.isTrashed}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !nativeDragEnabled) return;
                    const ids = fm.selectedIds.includes(node.id) ? fm.selectedIds : [node.id];
                    prepareFileDragToOs(fm.items.filter((item) => ids.includes(item.id)));
                  }}
                  onDragStart={(e) => handleDragStart(e, node.id)}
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
                    'group h-8 cursor-default select-none transition-colors',
                    selected
                      ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 hover:bg-[#007AFF]/15'
                      : 'hover:bg-muted/50',
                    isCut && 'opacity-50'
                  )}
                >
                  <TableCell className="py-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileGlyph
                        kind={node.kind}
                        name={node.name}
                        extension={node.extension}
                        size="sm"
                      />
                      <span
                        className={cn(
                          'text-[13px] font-medium truncate',
                          selected
                            ? 'text-[#007AFF] dark:text-[#64B5FF] font-semibold'
                            : 'text-foreground'
                        )}
                      >
                        {node.name}
                      </span>
                      <StarToggle
                        node={node}
                        fm={fm}
                        className={cn(
                          '-mr-1 shrink-0',
                          !node.isStarred &&
                            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                        )}
                      />
                    </div>
                  </TableCell>
                  <TableCell className="py-1 text-xs text-muted-foreground font-mono tabular-nums whitespace-nowrap">
                    {formatFinderDate(node.updatedAt)}
                  </TableCell>
                  <TableCell className="py-1 text-right text-xs text-muted-foreground font-mono tabular-nums whitespace-nowrap">
                    {node.kind === 'folder' ? '—' : formatBytes(node.size)}
                  </TableCell>
                  <TableCell className="py-1 text-xs text-muted-foreground whitespace-nowrap">
                    {getHumanKindLabel(node)}
                  </TableCell>
                </TableRow>
              </NodeContextMenu>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
};

import * as React from 'react';
import { ChevronRight, ExternalLink, Info, Pencil } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { FileGlyph } from '@/components/common/FileGlyph';
import { NodeContextMenu } from '@/src/features/finder/FinderContextMenus';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes, formatFinderDate, getHumanKindLabel } from '@/src/utils/formatters';

interface FinderColumnViewProps {
  fm: FileManagerController;
}

export const FinderColumnView: React.FC<FinderColumnViewProps> = ({ fm }) => {
  const [columnParentIds, setColumnParentIds] = React.useState<Array<string | null>>([
    fm.currentLocation.parentId,
  ]);
  const [columnsData, setColumnsData] = React.useState<Record<string, FileNode[]>>({});
  const [inspectedNode, setInspectedNode] = React.useState<FileNode | null>(null);

  const service = serviceRegistry.getActiveService();

  React.useEffect(() => {
    setColumnParentIds([fm.currentLocation.parentId]);
    setInspectedNode(null);
  }, [fm.currentLocation.parentId, fm.currentLocation.special]);

  React.useEffect(() => {
    let cancelled = false;
    const loadColumns = async () => {
      const next: Record<string, FileNode[]> = {};
      for (let i = 0; i < columnParentIds.length; i++) {
        const pid = columnParentIds[i];
        const key = pid ?? '__root__';
        if (i === 0) {
          next[key] = fm.items;
        } else {
          next[key] = await service.listDirectory({
            parentId: pid,
            sortBy: fm.sortBy,
            sortOrder: fm.sortOrder,
          });
        }
      }
      if (!cancelled) setColumnsData(next);
    };
    loadColumns();
    return () => {
      cancelled = true;
    };
  }, [columnParentIds, fm.items, fm.sortBy, fm.sortOrder, service]);

  const handleSelectColumnNode = (colIdx: number, node: FileNode) => {
    fm.selectItem(node.id);
    setInspectedNode(node);

    if (node.kind === 'folder' && !node.isTrashed) {
      setColumnParentIds((prev) => [...prev.slice(0, colIdx + 1), node.id]);
    } else {
      setColumnParentIds((prev) => prev.slice(0, colIdx + 1));
    }
  };

  return (
    <div className="flex h-full min-h-0 overflow-x-auto bg-background">
      {columnParentIds.map((pid, colIdx) => {
        const key = pid ?? '__root__';
        const list = columnsData[key] || [];

        return (
          <div
            key={`${key}-${colIdx}`}
            className="w-60 shrink-0 border-r border-border overflow-y-auto p-1.5 space-y-0.5"
          >
            {list.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground">空目录</div>
            ) : (
              list.map((node) => {
                const isSelected =
                  inspectedNode?.id === node.id || columnParentIds[colIdx + 1] === node.id;

                return (
                  <NodeContextMenu key={node.id} node={node} fm={fm}>
                    <button
                      type="button"
                      onClick={() => handleSelectColumnNode(colIdx, node)}
                      onDoubleClick={() => fm.openNode(node)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg text-[13px] text-left transition-colors',
                        isSelected
                          ? 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64B5FF] font-semibold hover:bg-[#007AFF]/15'
                          : 'text-foreground hover:bg-muted/70'
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileGlyph
                          kind={node.kind}
                          name={node.name}
                          extension={node.extension}
                          size="xs"
                        />
                        <span className="truncate">{node.name}</span>
                      </span>
                      {node.kind === 'folder' && (
                        <span className="flex items-center gap-1 shrink-0">
                          <ChevronRight
                            className={cn(
                              'size-3.5',
                              isSelected ? 'text-[#007AFF] dark:text-[#64B5FF]' : 'text-muted-foreground'
                            )}
                          />
                        </span>
                      )}
                    </button>
                  </NodeContextMenu>
                );
              })
            )}
          </div>
        );
      })}

      {/* Rightmost Mac Finder Inspector Column */}
      {inspectedNode && (
        <div className="w-72 shrink-0 p-5 flex flex-col items-center text-center bg-muted/20 border-r border-border overflow-y-auto">
          <div className="mt-4 mb-4">
            <FileGlyph
              kind={inspectedNode.kind}
              name={inspectedNode.name}
              extension={inspectedNode.extension}
              thumbnailUrl={inspectedNode.thumbnailUrl}
              size="xl"
              className="size-28"
            />
          </div>
          <h4 className="font-heading text-sm font-semibold text-foreground break-all">
            {inspectedNode.name}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground">
            {getHumanKindLabel(inspectedNode)} ·{' '}
            {inspectedNode.kind === 'folder' ? '目录' : formatBytes(inspectedNode.size)}
          </p>

          <div className="mt-5 w-full space-y-2 text-xs border-t border-border pt-4 text-left">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">创建时间</span>
              <span className="font-mono tabular-nums text-foreground">
                {formatFinderDate(inspectedNode.createdAt)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">修改时间</span>
              <span className="font-mono tabular-nums text-foreground">
                {formatFinderDate(inspectedNode.updatedAt)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">权限</span>
              <span className="font-mono text-foreground">{inspectedNode.permissions}</span>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2 w-full">
            <Button
              type="button"
              size="xs"
              onClick={() => fm.openNode(inspectedNode, 'preview')}
              className="gap-1"
            >
              <ExternalLink className="size-3.5" />
              {inspectedNode.kind === 'folder' ? '进入目录' : '快速预览'}
            </Button>
            {inspectedNode.kind === 'file' && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => fm.openNode(inspectedNode, 'edit')}
                className="gap-1"
              >
                <Pencil className="size-3.5" />
                编辑
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => fm.setDialogs((d) => ({ ...d, infoNode: inspectedNode }))}
              className="gap-1"
            >
              <Info className="size-3.5" />
              简介
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

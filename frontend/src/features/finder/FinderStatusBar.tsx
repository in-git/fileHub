import * as React from 'react';
import { Slider } from '@/components/ui/slider';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import { formatBytes } from '@/src/utils/formatters';
import { UploadQueueDock } from '@/src/features/finder/UploadQueueDock';

interface FinderStatusBarProps {
  fm: FileManagerController;
}

export const FinderStatusBar: React.FC<FinderStatusBarProps> = ({ fm }) => {
  const freeBytes = Math.max(0, fm.quota.totalBytes - fm.quota.usedBytes);

  return (
    <footer className="h-8 px-4 flex items-center justify-between gap-4 border-t border-border bg-muted/40 text-[11px] text-muted-foreground select-none shrink-0">
      <div className="flex items-center gap-2 font-mono tabular-nums truncate">
        <span>{fm.items.length} 个项目</span>
        {fm.selectedNodes.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-foreground font-medium">
              已选中 {fm.selectedNodes.length} 项
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>可用 {formatBytes(freeBytes)}</span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {(fm.viewMode === 'grid' || fm.viewMode === 'media') && (
          <div className="flex items-center gap-2 w-32 shrink-0 whitespace-nowrap">
            <span className="text-[10px] shrink-0">缩放</span>
            <Slider
              min={64}
              max={128}
              step={4}
              value={[fm.iconScale]}
              onValueChange={(v) => fm.setIconScale(Array.isArray(v) ? v[0] : Number(v))}
            />
          </div>
        )}
        <UploadQueueDock
          tasks={fm.uploadTasks}
          onClearFinished={fm.clearFinishedUploads}
        />
      </div>
    </footer>
  );
};

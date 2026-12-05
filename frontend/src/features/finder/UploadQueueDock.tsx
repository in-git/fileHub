import * as React from 'react';
import { CheckCircle2, Loader2, UploadCloud, XCircle } from 'lucide-react';
import { cn } from 'cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { UploadTask } from '@/src/hooks/useFileManager';
import { formatBytes } from '@/src/utils/formatters';

interface UploadQueueDockProps {
  tasks: UploadTask[];
  onClearFinished: () => void;
}

export const UploadQueueDock: React.FC<UploadQueueDockProps> = ({
  tasks,
  onClearFinished,
}) => {
  if (tasks.length === 0) return null;

  const activeTasks = tasks.filter(
    (task) => task.status === 'queued' || task.status === 'uploading'
  );
  const doneCount = tasks.filter((task) => task.status === 'done').length;
  const errorCount = tasks.filter((task) => task.status === 'error').length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="上传队列"
        className="relative flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {activeTasks.length > 0 ? (
          <Loader2 className="size-3.5 animate-spin text-[#007AFF]" />
        ) : (
          <UploadCloud
            className={
              errorCount > 0 ? 'size-3.5 text-destructive' : 'size-3.5 text-emerald-500'
            }
          />
        )}
        {errorCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex size-3 items-center justify-center rounded-full bg-destructive text-[8px] leading-none text-white">
            {errorCount}
          </span>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={10}
        style={{ width: 340 }}
        className="max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold text-foreground">上传队列</span>
            <span className="text-[10px] text-muted-foreground">
              {doneCount} 已完成 · {errorCount} 失败
            </span>
          </div>
          {(doneCount > 0 || errorCount > 0) && (
            <button
              type="button"
              onClick={onClearFinished}
              className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              清除已完成
            </button>
          )}
        </div>

        <div className="max-h-72 overflow-y-auto p-1">
          {tasks.map((task) => (
            <div key={task.id} className="rounded-md px-2 py-1.5 hover:bg-muted/60">
              <div className="flex items-center gap-2 text-xs">
                {task.status === 'done' ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                ) : task.status === 'error' ? (
                  <XCircle className="size-3.5 shrink-0 text-destructive" />
                ) : task.status === 'uploading' ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-[#007AFF]" />
                ) : (
                  <UploadCloud className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="flex-1 truncate text-foreground" title={task.name}>
                  {task.name}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {task.status === 'error'
                    ? '失败'
                    : task.status === 'done'
                      ? '完成'
                      : `${task.progress}%`}
                </span>
              </div>

              <div className="mt-1 flex items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all duration-150',
                      task.status === 'error'
                        ? 'bg-destructive'
                        : task.status === 'done'
                          ? 'bg-emerald-500'
                          : 'bg-[#007AFF]'
                    )}
                    style={{
                      width: `${task.status === 'error' ? 100 : task.progress}%`,
                    }}
                  />
                </div>
                <span className="w-14 shrink-0 text-right text-[10px] text-muted-foreground tabular-nums">
                  {formatBytes(task.size)}
                </span>
              </div>

              {task.error && (
                <div
                  className="mt-1 truncate text-[10px] text-destructive"
                  title={task.error}
                >
                  {task.error}
                </div>
              )}
            </div>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

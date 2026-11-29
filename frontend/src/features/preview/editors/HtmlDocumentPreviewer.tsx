import * as React from 'react';
import { Columns2, Eye, Pencil, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';

interface HtmlDocumentPreviewerProps {
  content: string;
  initialMode?: 'preview' | 'edit' | 'split';
  onChange: (next: string) => void;
}

export const HtmlDocumentPreviewer: React.FC<HtmlDocumentPreviewerProps> = ({
  content,
  initialMode = 'split',
  onChange,
}) => {
  const [mode, setMode] = React.useState<'preview' | 'edit' | 'split'>(initialMode);
  const [reloadKey, setReloadKey] = React.useState(0);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>HTML 沙箱实时渲染</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="刷新预览"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-muted border border-border">
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              mode === 'preview'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Eye className="size-3.5" />
            预览
          </button>
          <button
            type="button"
            onClick={() => setMode('split')}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              mode === 'split'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Columns2 className="size-3.5" />
            分栏
          </button>
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={cn(
              'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              mode === 'edit'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Pencil className="size-3.5" />
            源码
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {(mode === 'edit' || mode === 'split') && (
          <textarea
            value={content}
            onChange={(e) => onChange(e.target.value)}
            spellCheck={false}
            className={cn(
              'h-full resize-none bg-background p-4 font-mono text-[13px] leading-6 text-foreground outline-none overflow-auto',
              mode === 'split' ? 'w-1/2 border-r border-border' : 'w-full'
            )}
          />
        )}

        {(mode === 'preview' || mode === 'split') && (
          <iframe
            key={reloadKey}
            title="HTML Sandbox Preview"
            sandbox="allow-scripts"
            srcDoc={content}
            className={cn(
              'h-full bg-white border-0',
              mode === 'split' ? 'w-1/2' : 'w-full'
            )}
          />
        )}
      </div>
    </div>
  );
};

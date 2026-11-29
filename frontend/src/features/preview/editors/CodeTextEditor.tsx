import * as React from 'react';
import { Check, Code2, Search, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { FileNode } from '@/src/types/fileSystem';

interface CodeTextEditorProps {
  node: FileNode;
  content: string;
  isJson: boolean;
  onChange: (next: string) => void;
  onSave: () => void;
}

export const CodeTextEditor: React.FC<CodeTextEditorProps> = ({
  node,
  content,
  isJson,
  onChange,
  onSave,
}) => {
  const [findOpen, setFindOpen] = React.useState(false);
  const [findQuery, setFindQuery] = React.useState('');
  const [jsonError, setJsonError] = React.useState<string | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const lines = React.useMemo(() => content.split('\n'), [content]);

  React.useEffect(() => {
    if (!isJson) {
      setJsonError(null);
      return;
    }
    try {
      JSON.parse(content);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'JSON 语法错误');
    }
  }, [content, isJson]);

  const handleFormatJson = () => {
    try {
      const formatted = JSON.stringify(JSON.parse(content), null, 2);
      onChange(formatted);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'JSON 无法格式化');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setFindOpen((v) => !v);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = content.slice(0, start) + '  ' + content.slice(end);
      onChange(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const matchCount = React.useMemo(() => {
    if (!findQuery.trim()) return 0;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (content.match(new RegExp(escaped, 'gi')) || []).length;
  }, [content, findQuery]);

  const jumpToMatch = () => {
    if (!findQuery.trim() || !textareaRef.current) return;
    const el = textareaRef.current;
    const idx = content.toLowerCase().indexOf(findQuery.toLowerCase(), el.selectionEnd);
    const targetIdx = idx !== -1 ? idx : content.toLowerCase().indexOf(findQuery.toLowerCase());
    if (targetIdx !== -1) {
      el.focus();
      el.setSelectionRange(targetIdx, targetIdx + findQuery.length);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-3 text-xs text-muted-foreground font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-foreground font-medium">
            <Code2 className="size-3.5 text-[#007AFF]" />
            {node.extension?.toUpperCase() || 'TEXT'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{lines.length} 行</span>
          <span aria-hidden="true">·</span>
          <span>{content.length} 字符</span>
          {isJson && (
            <>
              <span aria-hidden="true">·</span>
              <span className={jsonError ? 'text-[#FF3B30]' : 'text-[#34C759]'}>
                {jsonError ? 'JSON 语法异常' : 'JSON 有效'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isJson && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleFormatJson}
              className="gap-1 text-xs"
            >
              <Sparkles className="size-3.5" />
              格式化 JSON
            </Button>
          )}
          <Button
            type="button"
            variant={findOpen ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setFindOpen((v) => !v)}
            className="gap-1 text-xs"
          >
            <Search className="size-3.5" />
            查找
          </Button>
        </div>
      </div>

      {findOpen && (
        <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-background">
          <Input
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && jumpToMatch()}
            placeholder="输入关键字按 Enter 定位..."
            className="h-7 max-w-xs text-xs"
            autoFocus
          />
          <span className="text-xs text-muted-foreground tabular-nums">
            {findQuery ? `匹配 ${matchCount} 处` : ''}
          </span>
          <Button type="button" size="xs" variant="outline" onClick={jumpToMatch}>
            下一处
          </Button>
        </div>
      )}

      {jsonError && (
        <div className="px-4 py-1.5 text-xs bg-[#FF3B30]/10 text-[#FF3B30] border-b border-[#FF3B30]/20 font-mono truncate">
          {jsonError}
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden bg-background">
        <div
          aria-hidden="true"
          className="w-12 shrink-0 py-3 pr-2.5 text-right font-mono text-xs leading-6 text-muted-foreground/60 select-none bg-muted/25 border-r border-border overflow-hidden tabular-nums"
        >
          {lines.map((_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          className="flex-1 w-full h-full resize-none bg-transparent p-3 font-mono text-[13px] leading-6 text-foreground outline-none overflow-auto"
          aria-label={`编辑 ${node.name}`}
        />
      </div>

      <div className="flex items-center justify-between px-4 py-1.5 border-t border-border bg-muted/30 text-[11px] text-muted-foreground">
        <span>UTF-8 · Tab 缩进 2 空格</span>
        <span className="inline-flex items-center gap-1">
          <Check className="size-3 text-[#34C759]" />
          按 Cmd/Ctrl + S 快速保存
        </span>
      </div>
    </div>
  );
};

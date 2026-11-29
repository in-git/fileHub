import * as React from 'react';
import {
  Bold,
  Code,
  Columns2,
  Eye,
  Heading1,
  Heading2,
  Italic,
  List,
  Pencil,
  Quote,
  Table2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';

interface MarkdownEditorProps {
  content: string;
  initialMode?: 'preview' | 'edit' | 'split';
  onChange: (next: string) => void;
  onSave: () => void;
}

function renderInlineTokens(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-muted font-mono text-[0.85em] text-[#007AFF]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (match[2] && match[3]) {
      parts.push(
        <a
          key={key++}
          href={match[3]}
          target="_blank"
          rel="noreferrer"
          className="text-[#007AFF] underline underline-offset-3 hover:opacity-80"
        >
          {match[2]}
        </a>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function MarkdownRenderer({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      elements.push(
        <div key={`code-${i}`} className="my-3 rounded-xl border border-border overflow-hidden bg-muted/60">
          {lang && (
            <div className="px-3 py-1 text-[11px] font-mono text-muted-foreground border-b border-border bg-muted/80">
              {lang}
            </div>
          )}
          <pre className="p-3.5 text-xs font-mono leading-relaxed overflow-x-auto text-foreground">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>
      );
      i++;
      continue;
    }

    // Markdown table
    if (line.includes('|') && lines[i + 1]?.trim().match(/^\|?[\s:-]+\|/)) {
      const parseRow = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes('|')) {
        bodyRows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={`tbl-${i}`} className="my-4 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-muted/60 border-b border-border">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-3 py-2 text-left font-medium text-foreground">
                    {renderInlineTokens(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-border last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-muted-foreground">
                      {renderInlineTokens(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      const cls =
        level === 1
          ? 'text-2xl font-heading font-bold tracking-tight mt-2 mb-3 text-foreground'
          : level === 2
            ? 'text-lg font-heading font-semibold tracking-tight mt-6 mb-2.5 pb-1.5 border-b border-border text-foreground'
            : 'text-base font-heading font-semibold mt-4 mb-2 text-foreground';
      elements.push(
        <div key={`h-${i}`} className={cls}>
          {renderInlineTokens(content)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith('> ')) {
      elements.push(
        <blockquote
          key={`q-${i}`}
          className="my-3 rounded-lg border border-border bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground"
        >
          {renderInlineTokens(line.trim().slice(2))}
        </blockquote>
      );
      i++;
      continue;
    }

    // Unordered list
    if (line.trim().match(/^[-*]\s+/)) {
      const items: string[] = [];
      while (i < lines.length && lines[i].trim().match(/^[-*]\s+/)) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-2.5 pl-5 list-disc space-y-1.5 text-sm text-foreground/90">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineTokens(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (line.trim() === '---') {
      elements.push(<hr key={`hr-${i}`} className="my-5 border-border" />);
      i++;
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    elements.push(
      <p key={`p-${i}`} className="my-2 text-sm leading-7 text-foreground/90">
        {renderInlineTokens(line)}
      </p>
    );
    i++;
  }

  return <div className="max-w-3xl mx-auto">{elements}</div>;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  content,
  initialMode = 'split',
  onChange,
  onSave,
}) => {
  const [mode, setMode] = React.useState<'preview' | 'edit' | 'split'>(initialMode);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const insertSnippet = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el) {
      onChange(content + before + after);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-1">
          {mode !== 'preview' && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="一级标题"
                onClick={() => insertSnippet('# ')}
              >
                <Heading1 className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="二级标题"
                onClick={() => insertSnippet('## ')}
              >
                <Heading2 className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="加粗"
                onClick={() => insertSnippet('**', '**')}
              >
                <Bold className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="斜体"
                onClick={() => insertSnippet('*', '*')}
              >
                <Italic className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="行内代码"
                onClick={() => insertSnippet('`', '`')}
              >
                <Code className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="引用"
                onClick={() => insertSnippet('> ')}
              >
                <Quote className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="列表"
                onClick={() => insertSnippet('- ')}
              >
                <List className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="插入表格"
                onClick={() =>
                  insertSnippet('\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n')
                }
              >
                <Table2 className="size-3.5" />
              </Button>
            </>
          )}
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
            ref={textareaRef}
            value={content}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                onSave();
              }
            }}
            spellCheck={false}
            className={cn(
              'h-full resize-none bg-background p-5 font-mono text-[13px] leading-6 text-foreground outline-none overflow-auto',
              mode === 'split' ? 'w-1/2 border-r border-border' : 'w-full'
            )}
          />
        )}

        {(mode === 'preview' || mode === 'split') && (
          <div
            className={cn(
              'h-full overflow-y-auto p-6 bg-background',
              mode === 'split' ? 'w-1/2' : 'w-full'
            )}
          >
            <MarkdownRenderer markdown={content} />
          </div>
        )}
      </div>
    </div>
  );
};

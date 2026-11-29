import * as React from 'react';
import { Archive, Download, FileText, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { FileNode } from '@/src/types/fileSystem';
import { formatBytes, formatFinderDate, getHumanKindLabel } from '@/src/utils/formatters';

interface DocumentArchivePreviewerProps {
  node: FileNode;
  content: string;
  capability: 'pdf' | 'archive' | 'binary';
  onDownload: () => void;
  onExtractArchive?: () => void;
}

interface ParsedPdfJson {
  title: string;
  author?: string;
  pages: Array<{ page: number; heading: string; body: string }>;
}

export const DocumentArchivePreviewer: React.FC<DocumentArchivePreviewerProps> = ({
  node,
  content,
  capability,
  onDownload,
  onExtractArchive,
}) => {
  if (capability === 'pdf') {
    // If real uploaded PDF data URL
    if (content.startsWith('data:application/pdf')) {
      return (
        <iframe
          title={node.name}
          src={content}
          className="w-full h-full border-0 bg-muted"
        />
      );
    }

    // Structured Apple-sheet preview for seeded sample PDF
    let parsed: ParsedPdfJson | null = null;
    try {
      parsed = JSON.parse(content) as ParsedPdfJson;
    } catch {
      parsed = null;
    }

    if (parsed && Array.isArray(parsed.pages)) {
      return (
        <div className="h-full overflow-y-auto bg-[#EFEFF2] dark:bg-[#141416] p-6 sm:p-10 space-y-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between text-xs text-muted-foreground">
            <span>{parsed.title}</span>
            <span className="font-mono tabular-nums">{parsed.pages.length} 页</span>
          </div>
          {parsed.pages.map((p) => (
            <div
              key={p.page}
              className="max-w-2xl mx-auto rounded-xl bg-white dark:bg-[#242426] border border-border shadow-sm p-8 sm:p-10 space-y-4"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground border-b border-border pb-3">
                <span>{parsed?.author || 'Document'}</span>
                <span className="font-mono tabular-nums">第 {p.page} 页</span>
              </div>
              <h3 className="font-heading text-lg font-semibold text-foreground">{p.heading}</h3>
              <p className="text-sm leading-7 text-foreground/85">{p.body}</p>
            </div>
          ))}
        </div>
      );
    }
  }

  if (capability === 'archive') {
    const entries = node.archiveEntries ?? [];
    return (
      <div className="flex flex-col items-center justify-center h-full bg-muted/25 p-6">
        <div className="w-full max-w-lg rounded-2xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#A2845E]/15 text-[#A2845E] shrink-0">
                <Archive className="size-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground truncate">{node.name}</div>
                <div className="text-xs text-muted-foreground font-mono tabular-nums">
                  {entries.length} 个归档条目 · {formatBytes(node.size)}
                </div>
              </div>
            </div>
            {onExtractArchive && (
              <Button type="button" size="sm" onClick={onExtractArchive} className="gap-1.5 shrink-0">
                <FolderOpen className="size-3.5" />
                解压到此目录
              </Button>
            )}
          </div>

          <div className="divide-y divide-border max-h-72 overflow-y-auto">
            {entries.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                暂无归档目录清单，可直接下载或尝试解压
              </div>
            ) : (
              entries.map((entry, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between px-5 py-2.5 text-xs hover:bg-muted/40"
                >
                  <span className="font-mono text-foreground truncate">{entry.name}</span>
                  <span className="font-mono tabular-nums text-muted-foreground shrink-0 ml-4">
                    {entry.kind === 'folder' ? '文件夹' : formatBytes(entry.size)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full bg-muted/20 p-6 text-center">
      <div className="flex size-16 items-center justify-center rounded-2xl bg-card border border-border shadow-xs mb-4">
        <FileText className="size-7 text-muted-foreground" />
      </div>
      <h3 className="font-heading text-base font-semibold text-foreground">{node.name}</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {getHumanKindLabel(node)} · {formatBytes(node.size)} · 修改于 {formatFinderDate(node.updatedAt)}
      </p>
      <p className="mt-3 text-xs text-muted-foreground max-w-sm">
        该二进制格式暂不支持内联编辑器，您可以直接将其下载到本地查看。
      </p>
      <Button type="button" size="sm" onClick={onDownload} className="mt-5 gap-1.5">
        <Download className="size-3.5" />
        下载文件
      </Button>
    </div>
  );
};

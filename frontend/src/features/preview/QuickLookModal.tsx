import * as React from 'react';
import { Download, Info, Save } from 'lucide-react';
import { toast } from '@/src/utils/toast';
import { cn } from 'cn';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { FileGlyph } from '@/components/common/FileGlyph';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import type { FileNode } from '@/src/types/fileSystem';
import {
  formatBytes,
  formatFinderDate,
  getHumanKindLabel,
  getPreviewCapability,
} from '@/src/utils/formatters';
import { CodeTextEditor } from '@/src/features/preview/editors/CodeTextEditor';
import { MarkdownEditor } from '@/src/features/preview/editors/MarkdownEditor';
import { ImageEditor } from '@/src/features/preview/editors/ImageEditor';
import { CsvTableEditor } from '@/src/features/preview/editors/CsvTableEditor';
import { HtmlDocumentPreviewer } from '@/src/features/preview/editors/HtmlDocumentPreviewer';
import { MediaPreviewer } from '@/src/features/preview/editors/MediaPreviewer';
import { DocumentArchivePreviewer } from '@/src/features/preview/editors/DocumentArchivePreviewer';

interface QuickLookModalProps {
  node: FileNode | null;
  initialMode?: 'preview' | 'edit' | 'split';
  onClose: () => void;
  onSaved: () => Promise<void>;
  onOpenInfo: (node: FileNode) => void;
  onExtractArchive: (node: FileNode) => Promise<void>;
}

export const QuickLookModal: React.FC<QuickLookModalProps> = ({
  node,
  initialMode = 'split',
  onClose,
  onSaved,
  onOpenInfo,
  onExtractArchive,
}) => {
  const [content, setContent] = React.useState('');
  const [originalContent, setOriginalContent] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const service = serviceRegistry.getActiveService();

  React.useEffect(() => {
    if (!node) return;
    let cancelled = false;
    setLoading(true);
    service
      .getFileContent(node.id)
      .then((payload) => {
        if (cancelled) return;
        setContent(payload.content);
        setOriginalContent(payload.content);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : '读取文件内容失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [node, service]);

  if (!node) return null;

  const capability = getPreviewCapability(node);
  const isTextEditable = ['markdown', 'code', 'json', 'text', 'csv', 'html'].includes(capability);
  const isDirty = isTextEditable && content !== originalContent;

  const handleSave = async () => {
    setSaving(true);
    try {
      await service.saveFileContent(node.id, content, 'utf-8');
      setOriginalContent(content);
      toast.success(`已保存 “${node.name}”`);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveImageDataUrl = async (dataUrl: string) => {
    await service.saveFileContent(node.id, dataUrl, 'data-url');
    setContent(dataUrl);
    setOriginalContent(dataUrl);
    toast.success(`已保存编辑后的图像 “${node.name}”`);
    await onSaved();
  };

  const handleDownload = async () => {
    await service.downloadNode(node.id);
    toast.success(`开始下载 “${node.name}”`);
  };

  return (
    <Dialog open={!!node} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={true}
        className={cn(
          'sm:max-w-5xl w-[94vw] h-[84vh] p-0 gap-0 flex flex-col overflow-hidden rounded-2xl border border-border shadow-2xl',
          capability === 'image' && 'sm:max-w-[84vw] w-[84vw] h-[94vh]'
        )}
      >
        <DialogHeader className="flex-row items-center justify-between gap-4 px-4 py-3 pr-11 border-b border-border bg-muted/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FileGlyph
              kind={node.kind}
              name={node.name}
              extension={node.extension}
              size="sm"
            />
            <div className="min-w-0">
              <DialogTitle className="font-heading text-sm font-semibold text-foreground truncate flex items-center gap-2">
                <span className="truncate">{node.name}</span>
                {isDirty && (
                  <span className="text-[11px] font-normal text-[#FF9500] shrink-0">
                    · 未保存更改
                  </span>
                )}
              </DialogTitle>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                <span>{getHumanKindLabel(node)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(node.size)}</span>
                <span aria-hidden="true">·</span>
                <span>修改于 {formatFinderDate(node.updatedAt)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onOpenInfo(node)}
              className="gap-1"
            >
              <Info className="size-3.5" />
              <span className="hidden sm:inline">简介</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleDownload}
              className="gap-1"
            >
              <Download className="size-3.5" />
              <span className="hidden sm:inline">下载</span>
            </Button>
            {isTextEditable && (
              <Button
                type="button"
                size="xs"
                onClick={handleSave}
                disabled={saving || !isDirty}
                className="gap-1"
              >
                <Save className="size-3.5" />
                {saving ? '保存中...' : '保存'}
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-hidden bg-background">
          {loading ? (
            <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
              正在读取文件内容...
            </div>
          ) : capability === 'markdown' ? (
            <MarkdownEditor
              content={content}
              initialMode={initialMode}
              onChange={setContent}
              onSave={handleSave}
            />
          ) : capability === 'code' || capability === 'json' || capability === 'text' ? (
            <CodeTextEditor
              node={node}
              content={content}
              isJson={capability === 'json'}
              onChange={setContent}
              onSave={handleSave}
            />
          ) : capability === 'csv' ? (
            <CsvTableEditor content={content} onChange={setContent} />
          ) : capability === 'html' ? (
            <HtmlDocumentPreviewer
              content={content}
              initialMode={initialMode}
              onChange={setContent}
            />
          ) : capability === 'image' ? (
            <ImageEditor
              node={node}
              src={content || node.thumbnailUrl || ''}
              onSaveDataUrl={handleSaveImageDataUrl}
            />
          ) : capability === 'audio' || capability === 'video' ? (
            <MediaPreviewer node={node} src={content} kind={capability} />
          ) : (
            <DocumentArchivePreviewer
              node={node}
              content={content}
              capability={capability}
              onDownload={handleDownload}
              onExtractArchive={
                capability === 'archive'
                  ? async () => {
                      await onExtractArchive(node);
                      onClose();
                    }
                  : undefined
              }
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

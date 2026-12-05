import * as React from 'react';
import {
  Check,
  Folder,
  HardDrive,
  Trash2,
} from 'lucide-react';
import { toast } from '@/src/utils/toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { FileGlyph } from '@/components/common/FileGlyph';
import { ShareQrDialog } from '@/src/features/finder/ShareQrDialog';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import { formatBytes, formatFinderDate, getHumanKindLabel } from '@/src/utils/formatters';
import { cn } from 'cn';

interface FinderDialogsProps {
  fm: FileManagerController;
}

const FILE_TEMPLATES: Record<string, { label: string; defaultName: string; content: string }> = {
  md: {
    label: 'Markdown 文稿 (.md)',
    defaultName: '新建文稿.md',
    content: '# 新建文稿\n\n在此输入 Markdown 内容...\n',
  },
  txt: {
    label: '纯文本文档 (.txt)',
    defaultName: '新建文本.txt',
    content: '',
  },
  ts: {
    label: 'TypeScript 源码 (.ts)',
    defaultName: 'module.ts',
    content: 'export function hello(name: string): string {\n  return `Hello, ${name}`;\n}\n',
  },
  json: {
    label: 'JSON 数据 (.json)',
    defaultName: 'data.json',
    content: '{\n  "name": "finder-workspace",\n  "enabled": true\n}\n',
  },
  csv: {
    label: 'CSV 表格 (.csv)',
    defaultName: '数据表.csv',
    content: '名称,分类,数值,备注\n示例项目,默认,100,可在线编辑\n',
  },
  html: {
    label: 'HTML 网页 (.html)',
    defaultName: 'page.html',
    content:
      '<!doctype html>\n<html>\n<body style="font-family:sans-serif;padding:24px;">\n  <h2>新建 HTML 网页</h2>\n  <p>支持左侧实时渲染预览。</p>\n</body>\n</html>\n',
  },
};

export const FinderDialogs: React.FC<FinderDialogsProps> = ({ fm }) => {
  // New Folder state
  const [folderName, setFolderName] = React.useState('未命名文件夹');
  const folderNameRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!fm.dialogs.newFolderOpen) {
      setFolderName('未命名文件夹');
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      folderNameRef.current?.focus();
      folderNameRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fm.dialogs.newFolderOpen]);

  // New File state
  const [fileExt, setFileExt] = React.useState('md');
  const [fileName, setFileName] = React.useState('新建文稿.md');
  React.useEffect(() => {
    if (fm.dialogs.newFileOpen) {
      const ext = fm.dialogs.newFilePresetExt || 'md';
      setFileExt(ext);
      setFileName(FILE_TEMPLATES[ext]?.defaultName || `新建文件.${ext}`);
    }
  }, [fm.dialogs.newFileOpen, fm.dialogs.newFilePresetExt]);

  // Rename state
  const [renameValue, setRenameValue] = React.useState('');
  React.useEffect(() => {
    if (fm.dialogs.renameNode) setRenameValue(fm.dialogs.renameNode.name);
  }, [fm.dialogs.renameNode]);

  // Move/Copy target state
  const [targetFolderId, setTargetFolderId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (fm.dialogs.transferModal) setTargetFolderId(fm.currentLocation.parentId);
  }, [fm.dialogs.transferModal, fm.currentLocation.parentId]);

  // Get Info notes state
  const [notesDraft, setNotesDraft] = React.useState('');
  React.useEffect(() => {
    if (fm.dialogs.infoNode) setNotesDraft(fm.dialogs.infoNode.notes || '');
  }, [fm.dialogs.infoNode]);

  const quotaFreeBytes = Math.max(0, fm.quota.totalBytes - fm.quota.usedBytes);
  const quotaUsedPct = Math.min(
    100,
    (fm.quota.usedBytes / Math.max(1, fm.quota.totalBytes)) * 100
  );

  return (
    <>
      {/* 1. New Folder Dialog */}
      <Dialog
        open={fm.dialogs.newFolderOpen}
        onOpenChange={(open) => fm.setDialogs((d) => ({ ...d, newFolderOpen: open }))}
      >
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base">新建文件夹</DialogTitle>
            <DialogDescription>输入新文件夹名称，将自动避免重名冲突。</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await fm.createFolder(folderName, fm.dialogs.newFolderParentId);
              fm.setDialogs((d) => ({ ...d, newFolderOpen: false }));
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="new-folder-name" className="text-xs">
                文件夹名称
              </Label>
              <Input
                id="new-folder-name"
                ref={folderNameRef}
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fm.setDialogs((d) => ({ ...d, newFolderOpen: false }))}
              >
                取消
              </Button>
              <Button type="submit" size="sm">
                创建
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 2. New File Dialog */}
      <Dialog
        open={fm.dialogs.newFileOpen}
        onOpenChange={(open) => fm.setDialogs((d) => ({ ...d, newFileOpen: open }))}
      >
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base">新建文件</DialogTitle>
            <DialogDescription>选择文件模板类型并命名，创建后将自动打开编辑器。</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const tpl = FILE_TEMPLATES[fileExt]?.content ?? '';
              await fm.createFile(fileName, tpl, fm.dialogs.newFileParentId, true);
              fm.setDialogs((d) => ({ ...d, newFileOpen: false }));
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label className="text-xs">模板类型</Label>
              <Select
                value={fileExt}
                onValueChange={(val) => {
                  const ext = String(val);
                  setFileExt(ext);
                  setFileName(FILE_TEMPLATES[ext]?.defaultName || `file.${ext}`);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(FILE_TEMPLATES).map(([ext, meta]) => (
                    <SelectItem key={ext} value={ext}>
                      {meta.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-file-name" className="text-xs">
                文件名
              </Label>
              <Input
                id="new-file-name"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fm.setDialogs((d) => ({ ...d, newFileOpen: false }))}
              >
                取消
              </Button>
              <Button type="submit" size="sm">
                创建并编辑
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 3. Rename Dialog */}
      <Dialog
        open={!!fm.dialogs.renameNode}
        onOpenChange={(open) => !open && fm.setDialogs((d) => ({ ...d, renameNode: null }))}
      >
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base">重命名</DialogTitle>
            <DialogDescription>
              修改 “{fm.dialogs.renameNode?.name}” 的名称。
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (fm.dialogs.renameNode && renameValue.trim()) {
                await fm.renameNode(fm.dialogs.renameNode.id, renameValue);
              }
              fm.setDialogs((d) => ({ ...d, renameNode: null }));
            }}
            className="space-y-4"
          >
            <Input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fm.setDialogs((d) => ({ ...d, renameNode: null }))}
              >
                取消
              </Button>
              <Button type="submit" size="sm">
                保存名称
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 4. Move / Copy Destination Tree Dialog */}
      <Dialog
        open={!!fm.dialogs.transferModal}
        onOpenChange={(open) => !open && fm.setDialogs((d) => ({ ...d, transferModal: null }))}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base">
              {fm.dialogs.transferModal?.mode === 'move' ? '移动到目标目录' : '复制到目标目录'}
            </DialogTitle>
            <DialogDescription>
              已选中 {fm.dialogs.transferModal?.nodes.length || 0} 个项目，请选择目标文件夹：
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 overflow-y-auto rounded-xl border border-border p-1.5 space-y-0.5 bg-muted/20">
            <button
              type="button"
              onClick={() => setTargetFolderId(null)}
              className={cn(
                'w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors',
                targetFolderId === null
                  ? 'bg-[#007AFF] text-white font-medium'
                  : 'hover:bg-muted text-foreground'
              )}
            >
              <span className="flex items-center gap-2">
                <HardDrive className="size-4" />
                全部文件（根目录）
              </span>
              {targetFolderId === null && <Check className="size-3.5" />}
            </button>

            {fm.folderTree
              .filter(
                (f) => !fm.dialogs.transferModal?.nodes.some((src) => src.id === f.id)
              )
              .map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => setTargetFolderId(folder.id)}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors',
                    targetFolderId === folder.id
                      ? 'bg-[#007AFF] text-white font-medium'
                      : 'hover:bg-muted text-foreground'
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Folder className="size-4 shrink-0" />
                    <span className="truncate">{folder.name}</span>
                  </span>
                  {targetFolderId === folder.id && <Check className="size-3.5 shrink-0" />}
                </button>
              ))}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fm.setDialogs((d) => ({ ...d, transferModal: null }))}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                const modal = fm.dialogs.transferModal;
                if (!modal) return;
                const ids = modal.nodes.map((n) => n.id);
                if (modal.mode === 'move') {
                  await fm.moveNodesTo(ids, targetFolderId);
                } else {
                  await fm.copyNodesTo(ids, targetFolderId);
                }
                fm.setDialogs((d) => ({ ...d, transferModal: null }));
              }}
            >
              确认{fm.dialogs.transferModal?.mode === 'move' ? '移动' : '复制'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. macOS Get Info Inspector Dialog */}
      <Dialog
        open={!!fm.dialogs.infoNode}
        onOpenChange={(open) => !open && fm.setDialogs((d) => ({ ...d, infoNode: null }))}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          {fm.dialogs.infoNode && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <FileGlyph
                    kind={fm.dialogs.infoNode.kind}
                    name={fm.dialogs.infoNode.name}
                    extension={fm.dialogs.infoNode.extension}
                    thumbnailUrl={fm.dialogs.infoNode.thumbnailUrl}
                    size="md"
                  />
                  <div className="min-w-0">
                    <DialogTitle className="font-heading text-sm font-semibold truncate">
                      {fm.dialogs.infoNode.name}
                    </DialogTitle>
                    <DialogDescription className="text-xs font-mono tabular-nums">
                      {getHumanKindLabel(fm.dialogs.infoNode)} ·{' '}
                      {fm.dialogs.infoNode.kind === 'folder'
                        ? '目录'
                        : formatBytes(fm.dialogs.infoNode.size)}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">MIME 类型</span>
                    <span className="font-mono text-foreground">{fm.dialogs.infoNode.mimeType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">创建时间</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatFinderDate(fm.dialogs.infoNode.createdAt)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">修改时间</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatFinderDate(fm.dialogs.infoNode.updatedAt)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">所有者 / 权限</span>
                    <span className="font-mono text-foreground">
                      {fm.dialogs.infoNode.owner} · {fm.dialogs.infoNode.permissions}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="info-notes" className="text-xs text-muted-foreground">
                    简介备注
                  </Label>
                  <Textarea
                    id="info-notes"
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="添加文件备注信息..."
                    className="text-xs"
                  />
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fm.setDialogs((d) => ({ ...d, infoNode: null }))}
                >
                  关闭
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    if (!fm.dialogs.infoNode) return;
                    await serviceRegistry
                      .getActiveService()
                      .updateNotes(fm.dialogs.infoNode.id, notesDraft);
                    toast.success('简介备注已更新');
                    await fm.refresh();
                    fm.setDialogs((d) => ({ ...d, infoNode: null }));
                  }}
                >
                  保存备注
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* 7. Storage Usage */}
      <Dialog
        open={fm.dialogs.storageOpen}
        onOpenChange={(open) => fm.setDialogs((d) => ({ ...d, storageOpen: open }))}
      >
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-base flex items-center gap-2">
              <HardDrive className="size-4 text-[#007AFF]" />
              存储空间
            </DialogTitle>
            <DialogDescription>
              当前账号在后端的存储占用与文件统计，数据来自存储配额接口。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">已使用</span>
                <span className="font-mono tabular-nums text-foreground">
                  {quotaUsedPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#007AFF] transition-all duration-300"
                  style={{ width: `${Math.max(1, quotaUsedPct)}%` }}
                />
              </div>
              <div className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {formatBytes(fm.quota.usedBytes)} / {formatBytes(fm.quota.totalBytes)}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-border px-3 py-2.5">
                <div className="text-[11px] text-muted-foreground">可用空间</div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums">
                  {formatBytes(quotaFreeBytes)}
                </div>
              </div>
              <div className="rounded-xl border border-border px-3 py-2.5">
                <div className="text-[11px] text-muted-foreground">废纸篓占用</div>
                <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums">
                  {formatBytes(fm.quota.trashBytes)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border divide-y divide-border text-xs">
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-muted-foreground">文件数量</span>
                <span className="font-mono tabular-nums">{fm.quota.fileCount}</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-muted-foreground">文件夹数量</span>
                <span className="font-mono tabular-nums">{fm.quota.folderCount}</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-muted-foreground">当前目录项目</span>
                <span className="font-mono tabular-nums">{fm.items.length}</span>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {fm.quota.trashBytes > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => fm.setDialogs((d) => ({ ...d, confirmEmptyTrash: true }))}
              >
                <Trash2 className="size-3.5" />
                清空废纸篓
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  fm.refresh();
                  toast.success('存储信息已更新');
                }}
              >
                刷新
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => fm.setDialogs((d) => ({ ...d, storageOpen: false }))}
              >
                完成
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ShareQrDialog
        node={fm.dialogs.shareNode}
        onClose={() => fm.setDialogs((d) => ({ ...d, shareNode: null }))}
      />

      {/* 7. Empty Trash Confirm */}
      <ConfirmDialog
        open={fm.dialogs.confirmEmptyTrash}
        onOpenChange={(open) => fm.setDialogs((d) => ({ ...d, confirmEmptyTrash: open }))}
        title="确定要清空废纸篓吗？"
        description="清空后废纸篓中的所有文件和文件夹将被永久移除，此操作无法撤销。"
        confirmLabel="清空废纸篓"
        destructive={true}
        onConfirm={fm.emptyTrash}
      />

      {/* 8. Permanent Delete Confirm */}
      <ConfirmDialog
        open={!!fm.dialogs.confirmPermanentDelete}
        onOpenChange={(open) =>
          !open && fm.setDialogs((d) => ({ ...d, confirmPermanentDelete: null }))
        }
        title="彻底删除所选项目？"
        description={`将永久删除 ${fm.dialogs.confirmPermanentDelete?.length || 0} 个项目，无法恢复。`}
        confirmLabel="立即删除"
        destructive={true}
        onConfirm={async () => {
          if (fm.dialogs.confirmPermanentDelete) {
            await fm.permanentlyDelete(fm.dialogs.confirmPermanentDelete);
          }
        }}
      />
    </>
  );
};

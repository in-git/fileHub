import * as React from 'react';
import {
  Archive,
  ArrowDownAZ,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  Info,
  LayoutGrid,
  List,
  Images,
  Pencil,
  QrCode,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sparkles,
  Star,
  Trash2,
  Upload,
  CheckSquare,
  Link2,
} from 'lucide-react';
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { FileNode, SortField, ViewMode } from '@/src/types/fileSystem';
import { getPreviewCapability } from '@/src/utils/formatters';

interface NodeContextMenuProps {
  node: FileNode;
  fm: FileManagerController;
  children: React.ReactElement;
}

/**
 * Full-featured right-click context menu for any file or folder item
 */
export const NodeContextMenu: React.FC<NodeContextMenuProps> = ({ node, fm, children }) => {
  const [targetNodes, setTargetNodes] = React.useState<FileNode[]>([node]);

  const handleOpenChange = (open: boolean) => {
    if (open) {
      const resolved = fm.ensureSelectedForContext(node.id);
      setTargetNodes(resolved.length > 0 ? resolved : [node]);
    }
  };

  const single = targetNodes.length === 1 ? targetNodes[0] : null;
  const isTrashView = fm.currentLocation.special === 'trash' || node.isTrashed;
  const capability = single ? getPreviewCapability(single) : null;
  const isEditable =
    capability && ['markdown', 'code', 'json', 'text', 'csv', 'html', 'image'].includes(capability);
  const isZip = single?.extension === 'zip';
  const allStarred = targetNodes.every((n) => n.isStarred);

  return (
    <ContextMenu onOpenChange={handleOpenChange}>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent className="w-60 rounded-xl shadow-xl backdrop-blur-xl">
        {isTrashView ? (
          <>
            <ContextMenuItem onClick={() => fm.restoreFromTrash(targetNodes)}>
              <RotateCcw className="size-4" />
              放回原处
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onClick={() =>
                fm.setDialogs((d) => ({ ...d, confirmPermanentDelete: targetNodes }))
              }
            >
              <Trash2 className="size-4" />
              立即彻底删除 ({targetNodes.length})
              <ContextMenuShortcut>⌫</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        ) : (
          <>
            {single && (
              <ContextMenuItem onClick={() => fm.openNode(single, 'preview')}>
                {single.kind === 'folder' ? (
                  <FolderOpen className="size-4 text-[#007AFF]" />
                ) : (
                  <ExternalLink className="size-4 text-[#007AFF]" />
                )}
                {single.kind === 'folder' ? '打开文件夹' : '快速预览 (Quick Look)'}
                <ContextMenuShortcut>Space</ContextMenuShortcut>
              </ContextMenuItem>
            )}

            {single && isEditable && (
              <ContextMenuItem onClick={() => fm.openNode(single, 'edit')}>
                <Pencil className="size-4" />
                使用在线编辑器打开
              </ContextMenuItem>
            )}

            {single && isZip && (
              <ContextMenuItem onClick={() => fm.extractArchive(single)}>
                <Sparkles className="size-4 text-[#A2845E]" />
                解压到此目录
              </ContextMenuItem>
            )}

            <ContextMenuSeparator />

            {single && (
              <ContextMenuItem onClick={() => fm.setDialogs((d) => ({ ...d, renameNode: single }))}>
                <Pencil className="size-4" />
                重命名
                <ContextMenuShortcut>Enter</ContextMenuShortcut>
              </ContextMenuItem>
            )}

            <ContextMenuItem onClick={() => fm.duplicateNodes(targetNodes)}>
              <Copy className="size-4" />
              创建副本
            </ContextMenuItem>

            <ContextMenuItem onClick={() => fm.copyToClipboard(targetNodes)}>
              <Copy className="size-4" />
              复制 {targetNodes.length > 1 ? `(${targetNodes.length} 项)` : ''}
              <ContextMenuShortcut>⌘C</ContextMenuShortcut>
            </ContextMenuItem>

            <ContextMenuItem onClick={() => fm.cutToClipboard(targetNodes)}>
              <Scissors className="size-4" />
              剪切
              <ContextMenuShortcut>⌘X</ContextMenuShortcut>
            </ContextMenuItem>

            <ContextMenuSeparator />

            <ContextMenuItem
              onClick={() =>
                fm.setDialogs((d) => ({
                  ...d,
                  transferModal: { mode: 'move', nodes: targetNodes },
                }))
              }
            >
              <FolderInput className="size-4" />
              移动到...
            </ContextMenuItem>

            <ContextMenuItem
              onClick={() =>
                fm.setDialogs((d) => ({
                  ...d,
                  transferModal: { mode: 'copy', nodes: targetNodes },
                }))
              }
            >
              <FolderPlus className="size-4" />
              复制到...
            </ContextMenuItem>

            <ContextMenuItem onClick={() => fm.compressNodes(targetNodes)}>
              <Archive className="size-4" />
              {targetNodes.length > 1 ? `压缩 ${targetNodes.length} 个项目为 ZIP` : '压缩为 ZIP'}
            </ContextMenuItem>

            <ContextMenuSeparator />

            <ContextMenuItem onClick={() => fm.toggleFavorite(targetNodes)}>
              <Star
                className={
                  allStarred ? 'size-4 fill-[#FFCC00] text-[#FFCC00]' : 'size-4'
                }
              />
              {allStarred ? '取消星标收藏' : '添加到星标收藏'}
            </ContextMenuItem>

            <ContextMenuSeparator />

            {single && (
              <ContextMenuItem onClick={() => fm.copyPath(single)}>
                <Link2 className="size-4" />
                复制路径
              </ContextMenuItem>
            )}

            <ContextMenuItem onClick={() => fm.downloadNodes(targetNodes)}>
              <Download className="size-4" />
              下载到本地
            </ContextMenuItem>

            {single && single.kind === 'file' && (
              <ContextMenuItem
                onClick={() => fm.setDialogs((d) => ({ ...d, shareNode: single }))}
              >
                <QrCode className="size-4" />
                扫码分享
              </ContextMenuItem>
            )}

            {single && (
              <ContextMenuItem onClick={() => fm.setDialogs((d) => ({ ...d, infoNode: single }))}>
                <Info className="size-4" />
                显示简介
              </ContextMenuItem>
            )}

            <ContextMenuSeparator />

            <ContextMenuItem variant="destructive" onClick={() => fm.moveToTrash(targetNodes)}>
              <Trash2 className="size-4" />
              移到废纸篓
              <ContextMenuShortcut>⌫</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

interface CanvasContextMenuProps {
  fm: FileManagerController;
  onTriggerUpload: () => void;
  children: React.ReactNode;
}

/**
 * Full-featured right-click context menu for empty workspace canvas
 */
export const CanvasContextMenu: React.FC<CanvasContextMenuProps> = ({
  fm,
  onTriggerUpload,
  children,
}) => {
  const isTrash = fm.currentLocation.special === 'trash';
  const canCreate = !fm.currentLocation.special;

  return (
    <ContextMenu>
      <ContextMenuTrigger className="flex-1 flex flex-col min-h-0 h-full">
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56 rounded-xl shadow-xl backdrop-blur-xl">
        {isTrash ? (
          <>
            <ContextMenuItem
              variant="destructive"
              disabled={fm.items.length === 0}
              onClick={() => fm.setDialogs((d) => ({ ...d, confirmEmptyTrash: true }))}
            >
              <Trash2 className="size-4" />
              清空废纸篓
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        ) : (
          <>
            {canCreate && (
              <>
                <ContextMenuItem
                  onClick={() =>
                    fm.setDialogs((d) => ({
                      ...d,
                      newFolderOpen: true,
                      newFolderParentId: fm.currentLocation.parentId,
                    }))
                  }
                >
                  <FolderPlus className="size-4 text-[#007AFF]" />
                  新建文件夹
                </ContextMenuItem>

                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <FilePlus2 className="size-4" />
                    新建文件
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-48 rounded-xl">
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'md',
                        }))
                      }
                    >
                      <FileText className="size-4 text-[#007AFF]" />
                      Markdown 文稿 (.md)
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'txt',
                        }))
                      }
                    >
                      <FileText className="size-4" />
                      纯文本文档 (.txt)
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'ts',
                        }))
                      }
                    >
                      <FileCode2 className="size-4 text-[#007AFF]" />
                      TypeScript 源码 (.ts)
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'json',
                        }))
                      }
                    >
                      <FileCode2 className="size-4 text-[#FF9500]" />
                      JSON 配置 (.json)
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'csv',
                        }))
                      }
                    >
                      <FileSpreadsheet className="size-4 text-[#34C759]" />
                      CSV 电子表格 (.csv)
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() =>
                        fm.setDialogs((d) => ({
                          ...d,
                          newFileOpen: true,
                          newFileParentId: fm.currentLocation.parentId,
                          newFilePresetExt: 'html',
                        }))
                      }
                    >
                      <Globe className="size-4 text-[#5856D6]" />
                      HTML 网页 (.html)
                    </ContextMenuItem>
                  </ContextMenuSubContent>
                </ContextMenuSub>

                <ContextMenuItem onClick={onTriggerUpload}>
                  <Upload className="size-4" />
                  上传本地文件...
                </ContextMenuItem>

                <ContextMenuSeparator />

                <ContextMenuItem
                  disabled={!fm.clipboard || fm.clipboard.nodeIds.length === 0}
                  onClick={() => fm.pasteFromClipboard()}
                >
                  <ClipboardPaste className="size-4" />
                  粘贴项目
                  {fm.clipboard ? ` (${fm.clipboard.nodeIds.length})` : ''}
                  <ContextMenuShortcut>⌘V</ContextMenuShortcut>
                </ContextMenuItem>

                <ContextMenuSeparator />
              </>
            )}
          </>
        )}

        <ContextMenuItem onClick={() => fm.selectAll()} disabled={fm.items.length === 0}>
          <CheckSquare className="size-4" />
          全选
          <ContextMenuShortcut>⌘A</ContextMenuShortcut>
        </ContextMenuItem>

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <LayoutGrid className="size-4" />
            查看方式
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-40 rounded-xl">
            <ContextMenuRadioGroup
              value={fm.viewMode}
              onValueChange={(v) => fm.setViewMode(v as ViewMode)}
            >
              <ContextMenuRadioItem value="grid">
                <LayoutGrid className="size-4" />
                图标视图
              </ContextMenuRadioItem>
              <ContextMenuRadioItem value="list">
                <List className="size-4" />
                列表视图
              </ContextMenuRadioItem>
              <ContextMenuRadioItem value="media">
                <Images className="size-4" />
                媒体视图
              </ContextMenuRadioItem>
            </ContextMenuRadioGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <ArrowDownAZ className="size-4" />
            排序方式
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-44 rounded-xl">
            <ContextMenuRadioGroup
              value={fm.sortBy}
              onValueChange={(v) => fm.setSortBy(v as SortField)}
            >
              <ContextMenuRadioItem value="name">按名称</ContextMenuRadioItem>
              <ContextMenuRadioItem value="updatedAt">按修改日期</ContextMenuRadioItem>
              <ContextMenuRadioItem value="size">按大小</ContextMenuRadioItem>
              <ContextMenuRadioItem value="kind">按类型</ContextMenuRadioItem>
            </ContextMenuRadioGroup>
            <ContextMenuSeparator />
            <ContextMenuCheckboxItem
              checked={fm.sortOrder === 'asc'}
              onCheckedChange={() =>
                fm.setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))
              }
            >
              升序排列
            </ContextMenuCheckboxItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        <ContextMenuSeparator />

        <ContextMenuItem onClick={() => fm.refresh()}>
          <RefreshCw className="size-4" />
          刷新目录
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
};

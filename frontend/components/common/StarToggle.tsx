import * as React from 'react';
import { Star } from 'lucide-react';
import { cn } from 'cn';
import type { FileManagerController } from '@/src/hooks/useFileManager';
import type { FileNode } from '@/src/types/fileSystem';

interface StarToggleProps {
  node: FileNode;
  fm: FileManagerController;
  className?: string;
}

/** 文件项上的星标按钮：单击即切换收藏状态，不触发选中/打开。 */
export const StarToggle: React.FC<StarToggleProps> = ({ node, fm, className }) => {
  const [busy, setBusy] = React.useState(false);

  const handleClick = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      await fm.toggleFavorite([node]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      title={node.isStarred ? '取消星标' : '添加星标'}
      aria-label={node.isStarred ? '取消星标' : '添加星标'}
      onClick={handleClick}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        'inline-flex items-center justify-center rounded-md p-1 text-muted-foreground/70 hover:text-[#FF9500] hover:bg-background/90 transition-colors',
        node.isStarred && 'text-[#FF9500]',
        busy && 'pointer-events-none opacity-50',
        className
      )}
    >
      <Star
        className={cn('size-3.5', node.isStarred && 'fill-[#FFCC00] text-[#FFCC00]')}
      />
    </button>
  );
};

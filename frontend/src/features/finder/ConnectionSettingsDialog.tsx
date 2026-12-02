import * as React from 'react';
import { Moon, RotateCcw, Sun, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { authService } from '@/src/services/authService';
import { serviceRegistry } from '@/src/services/serviceRegistry';

interface ConnectionSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const ConnectionSettingsDialog: React.FC<ConnectionSettingsDialogProps> = ({
  open,
  onOpenChange,
  theme,
  onToggleTheme,
}) => {
  const handleClearFiles = async () => {
    if (!window.confirm('确定要清空所有文件吗？此操作不可撤销。')) return;
    const result = await authService.clearFiles();
    if (result.error) {
      toast.error(`清空文件失败：${result.error}`);
      return;
    }
    toast.success('文件已清空');
    window.setTimeout(() => window.location.reload(), 300);
  };

  const handleResetConfig = () => {
    if (!window.confirm('确定要重置所有配置吗？此操作不可撤销。')) return;
    serviceRegistry.resetConfig();
    authService.logout();
    toast.success('配置已重置');
    window.setTimeout(() => window.location.reload(), 300);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-base">设置</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-3 text-left transition-colors hover:bg-muted/60"
          >
            <span className="flex items-center gap-2.5">
              {theme === 'dark' ? (
                <Moon className="size-4 text-[#007AFF]" />
              ) : (
                <Sun className="size-4 text-[#007AFF]" />
              )}
              <span className="text-sm">深色模式</span>
            </span>
            <Switch
              checked={theme === 'dark'}
              aria-label="深色模式"
              tabIndex={-1}
              className="pointer-events-none"
            />
          </button>

          {theme === 'dark' && (
            <div className="space-y-2 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => void handleClearFiles()}
                className="flex w-full items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
              >
                <Trash2 className="size-4" />
                清空文件
              </button>
              <button
                type="button"
                onClick={handleResetConfig}
                className="flex w-full items-center gap-2.5 rounded-xl border border-border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60"
              >
                <RotateCcw className="size-4" />
                重置配置
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

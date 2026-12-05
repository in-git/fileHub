import * as React from 'react';
import { Power, Monitor, Moon, RotateCcw, Sun, Trash2 } from 'lucide-react';
import { toast } from '@/src/utils/toast';
import { invoke } from '@tauri-apps/api/core';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { authService } from '@/src/services/authService';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import { isTauriDesktop } from '@/src/utils/tauriWindow';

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
  const desktop = isTauriDesktop();
  const [autostart, setAutostart] = React.useState(false);
  const [trayEnabled, setTrayEnabled] = React.useState(false);

  React.useEffect(() => {
    if (!open || !desktop) return;
    let cancelled = false;
    void invoke<boolean>('get_autostart')
      .then((value) => {
        if (!cancelled) setAutostart(Boolean(value));
      })
      .catch(() => {});
    void invoke<boolean>('get_close_to_tray')
      .then((value) => {
        if (!cancelled) setTrayEnabled(Boolean(value));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, desktop]);

  const handleToggleAutostart = async () => {
    const next = !autostart;
    try {
      await invoke('set_autostart', { enabled: next });
      setAutostart(next);
      toast.success(next ? '已开启开机启动' : '已关闭开机启动');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const handleToggleTray = async () => {
    const next = !trayEnabled;
    try {
      await invoke('set_close_to_tray', { enabled: next });
      setTrayEnabled(next);
      toast.success(next ? '已开启常驻托盘' : '已关闭常驻托盘');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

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

          {desktop && (
            <div className="space-y-2 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => void handleToggleAutostart()}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-3 text-left transition-colors hover:bg-muted/60"
              >
                <span className="flex items-center gap-2.5">
                  <Power className="size-4 text-[#007AFF]" />
                  <span className="text-sm">开机启动</span>
                </span>
                <Switch
                  checked={autostart}
                  aria-label="开机启动"
                  tabIndex={-1}
                  className="pointer-events-none"
                />
              </button>

              <button
                type="button"
                onClick={() => void handleToggleTray()}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-3 text-left transition-colors hover:bg-muted/60"
              >
                <span className="flex items-center gap-2.5">
                  <Monitor className="size-4 text-[#007AFF]" />
                  <span className="text-sm">常驻托盘</span>
                </span>
                <Switch
                  checked={trayEnabled}
                  aria-label="常驻托盘"
                  tabIndex={-1}
                  className="pointer-events-none"
                />
              </button>
            </div>
          )}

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

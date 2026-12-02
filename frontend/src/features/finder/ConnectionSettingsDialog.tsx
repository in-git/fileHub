import * as React from 'react';
import { Link2, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from 'cn';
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
import { authService } from '@/src/services/authService';
import { serviceRegistry } from '@/src/services/serviceRegistry';

interface ConnectionSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

export const ConnectionSettingsDialog: React.FC<ConnectionSettingsDialogProps> = ({
  open,
  onOpenChange,
  onSaved,
}) => {
  const [baseUrl, setBaseUrl] = React.useState('');
  const [sharecode, setSharecode] = React.useState('');
  const [accessMode, setAccessMode] = React.useState<'local' | 'account'>('local');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [registerMode, setRegisterMode] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const config = serviceRegistry.getConfig();
    setBaseUrl(config.baseUrl || '');
    setSharecode(config.sharecode || '');
    setAccessMode(config.accessMode === 'account' ? 'account' : 'local');
    setUsername('');
    setPassword('');
    setRegisterMode(false);
  }, [open]);

  const handleReset = async () => {
    if (!window.confirm('确定要清空所有网盘数据并恢复初始设置吗？此操作不可撤销。')) return;
    try {
      await authService.resetAll();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重置失败');
    }
  };

  const handleSave = async () => {
    if (saving) return;
    let url = baseUrl.trim();
    let code = sharecode.trim();
    // 支持直接粘贴带 ?sharecode=... 的完整分享链接
    try {
      const parsed = new URL(url);
      code = code || (parsed.searchParams.get('sharecode') || '').trim();
      url = `${parsed.origin}${parsed.pathname}`;
    } catch {
      // 非完整 URL，交给下面的格式校验提示
    }
    url = url.replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(url)) {
      toast.error('请输入以 http:// 或 https:// 开头的后端地址');
      return;
    }
    const name = username.trim();
    if (accessMode === 'account' && Boolean(name) !== Boolean(password)) {
      toast.error('请同时填写账号和密码，或都留空稍后在登录页输入');
      return;
    }

    setSaving(true);
    try {
      serviceRegistry.updateConfig({
        adapterMode: 'rest',
        baseUrl: url,
        sharecode: code,
        accessMode,
        authToken: '',
      });
      if (accessMode === 'local') {
        authService.switchAccessMode('local');
        toast.success('已切换到本地模式，无需登录');
      } else {
        authService.switchAccessMode('account');
        if (name && password) {
          if (registerMode) {
            await authService.register(name, password);
            toast.success('账号已创建并登录');
          } else {
            await authService.login(name, password);
            toast.success('登录成功');
          }
        } else {
          toast.success('已切换到账号模式，请登录');
        }
      }
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-base flex items-center gap-2">
            <Link2 className="size-4 text-[#007AFF]" />
            配置后端连接
          </DialogTitle>
          <DialogDescription>
            本地模式免登录直接使用，账号模式需要填写账号密码登录。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">访问模式</Label>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
              {(
                [
                  ['local', '本地模式（免登录）'],
                  ['account', '账号模式（需登录）'],
                ] as Array<['local' | 'account', string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAccessMode(value)}
                  className={cn(
                    'h-9 rounded-lg px-2 text-xs font-medium transition-all',
                    accessMode === value
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="backend-url" className="text-xs">
              后端地址
            </Label>
            <Input
              id="backend-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://localhost:51837"
              autoFocus
            />
            <p className="text-[11px] text-muted-foreground">
              请输入后端服务根地址，例如 http://localhost:51837
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="backend-sharecode" className="text-xs">
              访问码 sharecode
            </Label>
            <Input
              id="backend-sharecode"
              value={sharecode}
              onChange={(event) => setSharecode(event.target.value)}
              placeholder="留空表示不需要（本地后端）"
            />
            <p className="text-[11px] text-muted-foreground">
              WorkBuddy 网关部署的后端必填，会自动以 ?sharecode=... 附加到每个请求。
            </p>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium">一键重置</p>
              <p className="text-[11px] text-muted-foreground">清空所有数据并恢复初始设置</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleReset()}
              className="shrink-0 gap-1 text-destructive"
            >
              <RotateCcw className="size-3.5" />
              重置
            </Button>
          </div>

          {accessMode === 'account' && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">账号凭据</span>
                <div className="flex gap-1 rounded-lg bg-muted p-0.5">
                  {(
                    [
                      [false, '登录'],
                      [true, '注册'],
                    ] as Array<[boolean, string]>
                  ).map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setRegisterMode(value)}
                      className={cn(
                        'rounded-md px-2 py-1 text-[11px] transition-colors',
                        registerMode === value
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="用户名（3-24 位）"
                autoComplete="username"
              />
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="密码（至少 6 位）"
                autoComplete={registerMode ? 'new-password' : 'current-password'}
              />
              <p className="text-[11px] text-muted-foreground">
                填写后保存即自动登录；留空则切换到账号模式后再到登录页输入。
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="button" size="sm" onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

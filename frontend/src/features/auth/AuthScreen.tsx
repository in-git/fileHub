import * as React from 'react';
import {
  FolderOpen,
  HardDrive,
  Link2,
  Loader2,
  LockKeyhole,
  Moon,
  Server,
  Sun,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from 'cn';
import wallpaper from '@/src/assets/images/macos_sequoia_abstract_1795939804035.jpg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authService } from '@/src/services/authService';
import { serviceRegistry } from '@/src/services/serviceRegistry';
import { ConnectionSettingsDialog } from '@/src/features/finder/ConnectionSettingsDialog';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { isTauriDesktop } from '@/src/utils/tauriWindow';

interface AuthScreenProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

type AuthMode = 'login' | 'register';

export const AuthScreen: React.FC<AuthScreenProps> = ({ theme, onToggleTheme }) => {
  const [mode, setMode] = React.useState<AuthMode>('login');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirm, setConfirm] = React.useState('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [connectionOpen, setConnectionOpen] = React.useState(false);

  const [, forceUpdate] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => serviceRegistry.subscribe(() => forceUpdate()), []);

  const configured = authService.isConfigured();

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setConfirm('');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;

    const name = username.trim();
    if (!name || !password) {
      setError('请输入用户名和密码');
      return;
    }
    if (mode === 'register') {
      if (password.length < 6) {
        setError('密码长度至少 6 位');
        return;
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致');
        return;
      }
    }

    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await authService.login(name, password);
        toast.success('登录成功');
      } else {
        await authService.register(name, password);
        toast.success('注册成功，已自动登录');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden flex items-center justify-center bg-background ${
        isTauriDesktop() ? 'pt-7' : ''
      }`}
    >
      <img
        src={wallpaper}
        alt=""
        className="absolute inset-0 h-full w-full object-cover opacity-70 dark:opacity-35"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-background/30 via-background/60 to-background/95" />

      <div className="absolute top-10 right-5 flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            authService.switchAccessMode('local');
            toast.success('已切换到本地模式，无需登录');
          }}
          className="gap-1.5 rounded-full bg-background/60 px-3 backdrop-blur-xl"
          title="切换到免登录的本地模式"
        >
          <HardDrive className="size-4" />
          本地模式
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setConnectionOpen(true)}
          className="rounded-full bg-background/60 backdrop-blur-xl"
          title="配置后端连接"
          aria-label="配置后端连接"
        >
          <Link2 className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleTheme}
          className="rounded-full bg-background/60 backdrop-blur-xl"
          aria-label="切换主题"
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
      </div>

      <div className="relative w-full max-w-[420px] px-5">
        <div className="rounded-[28px] border border-border bg-card/80 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.18)] overflow-hidden">
          <div className="px-7 pt-7 pb-6">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-2xl bg-[#007AFF] flex items-center justify-center shadow-lg shadow-[#007AFF]/25">
                <FolderOpen className="size-6 text-white" />
              </div>
              <div>
                <h1 className="font-heading text-xl font-semibold tracking-tight">文龙多通网盘</h1>
                <p className="text-[11px] text-muted-foreground">账号模式 · 请登录或创建账号</p>
              </div>
            </div>

            {configured ? (
              <>
                <button
                  type="button"
                  onClick={() => setConnectionOpen(true)}
                  className="mt-4 w-full flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-left transition-colors hover:bg-muted/70"
                  title="修改后端连接"
                >
                  <span className="flex items-center gap-1.5 min-w-0 text-[11px] font-mono text-muted-foreground">
                    <Server className="size-3.5 shrink-0 text-[#007AFF]" />
                    <span className="truncate">{authService.getBaseUrl()}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[#007AFF]">修改</span>
                </button>

                <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                  {(
                    [
                      ['login', '登录'],
                      ['register', '注册'],
                    ] as Array<[AuthMode, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => switchMode(value)}
                      className={cn(
                        'h-8 rounded-lg text-sm font-medium transition-all',
                        mode === value
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-username" className="text-xs">
                      用户名
                    </Label>
                    <div className="relative">
                      <UserRound className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <Input
                        id="auth-username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="3-24 位字母、数字或下划线"
                        autoComplete="username"
                        className="h-10 rounded-xl pl-9 text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="auth-password" className="text-xs">
                      密码
                    </Label>
                    <div className="relative">
                      <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <Input
                        id="auth-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="至少 6 位"
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        className="h-10 rounded-xl pl-9 text-sm"
                      />
                    </div>
                  </div>

                  {mode === 'register' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="auth-confirm" className="text-xs">
                        确认密码
                      </Label>
                      <div className="relative">
                        <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                        <Input
                          id="auth-confirm"
                          type="password"
                          value={confirm}
                          onChange={(e) => setConfirm(e.target.value)}
                          placeholder="再次输入密码"
                          autoComplete="new-password"
                          className="h-10 rounded-xl pl-9 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {error && (
                    <div className="rounded-xl border border-destructive/25 bg-destructive/8 px-3 py-2 text-xs leading-relaxed text-destructive">
                      {error}
                    </div>
                  )}

                  <Button type="submit" size="lg" disabled={loading} className="h-10 w-full rounded-xl">
                    {loading && <Loader2 className="size-4 animate-spin" />}
                    {mode === 'login' ? '登录' : '创建账户'}
                  </Button>
                </form>
              </>
            ) : (
              <div className="mt-5 rounded-2xl border border-dashed border-border px-4 py-7 text-center">
                <div className="mx-auto size-11 rounded-2xl bg-muted flex items-center justify-center">
                  <Server className="size-5 text-muted-foreground" />
                </div>
                <div className="mt-3 text-sm font-medium">尚未配置远程后端</div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  请先填写后端服务地址，配置成功后才能登录使用。
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="mt-4 bg-[#007AFF] hover:bg-[#0071E3] text-white"
                  onClick={() => setConnectionOpen(true)}
                >
                  <Link2 className="size-3.5" />
                  配置后端地址
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConnectionSettingsDialog open={connectionOpen} onOpenChange={setConnectionOpen} />
    </div>
  );
};

import * as React from 'react';
import { FolderOpen, Loader2, LockKeyhole, Moon, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from 'cn';
import wallpaper from '@/src/assets/images/macos_sequoia_abstract_1795939804035.jpg';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authService } from '@/src/services/authService';
import type { ThemeMode } from '@/src/hooks/useTheme';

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
      setError(err instanceof Error ? err.message : '操作失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden flex items-center justify-center bg-background">
      <img
        src={wallpaper}
        alt=""
        className="absolute inset-0 h-full w-full object-cover opacity-70 dark:opacity-35"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-background/30 via-background/60 to-background/95" />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onToggleTheme}
        className="absolute top-5 right-5 rounded-full bg-background/60 backdrop-blur-xl"
        aria-label="切换主题"
      >
        {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </Button>

      <div className="relative w-full max-w-[420px] px-5">
        <div className="rounded-[28px] border border-border bg-card/80 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.18)] overflow-hidden">
          <div className="flex items-center gap-2 px-7 pt-6">
            <span className="size-3 rounded-full bg-[#FF5F56] ring-1 ring-black/10" />
            <span className="size-3 rounded-full bg-[#FFBD2E] ring-1 ring-black/10" />
            <span className="size-3 rounded-full bg-[#27C93F] ring-1 ring-black/10" />
          </div>

          <div className="px-7 pt-5 pb-6">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-2xl bg-[#007AFF] flex items-center justify-center shadow-lg shadow-[#007AFF]/25">
                <FolderOpen className="size-6 text-white" />
              </div>
              <div>
                <h1 className="font-heading text-xl font-semibold tracking-tight">FileHub</h1>
                <p className="text-xs text-muted-foreground">安全文件空间 · 国密通信</p>
              </div>
            </div>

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

            <div className="mt-5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="size-3.5 text-[#007AFF]" />
              国密 SM2 加密传输 · SM3 口令摘要
            </div>
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] font-mono text-muted-foreground/80">
          {authService.getBaseUrl()}
        </p>
      </div>
    </div>
  );
};

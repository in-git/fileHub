import * as React from 'react';
import { KeyRound, Loader2, UserRound } from 'lucide-react';
import { toast } from '@/src/utils/toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authService } from '@/src/services/authService';

interface PersonalCenterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const PersonalCenterDialog: React.FC<PersonalCenterDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const session = authService.getSession();
  const user = session?.user;

  const [displayName, setDisplayName] = React.useState('');
  const [savingName, setSavingName] = React.useState(false);
  const [oldPassword, setOldPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [changingPassword, setChangingPassword] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setDisplayName(authService.getSession()?.user.displayName ?? '');
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
  }, [open]);

  const trimmedName = displayName.trim();
  const nameDirty = trimmedName !== (user?.displayName ?? '') && trimmedName.length > 0;

  const handleSaveName = async () => {
    if (!trimmedName) {
      toast.error('昵称不能为空');
      return;
    }
    setSavingName(true);
    try {
      await authService.updateDisplayName(trimmedName);
      toast.success('昵称已更新');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '昵称更新失败');
    } finally {
      setSavingName(false);
    }
  };

  const handleChangePassword = async () => {
    if (!oldPassword) {
      toast.error('请输入当前密码');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 64) {
      toast.error('新密码长度需为 6-64 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    setChangingPassword(true);
    try {
      await authService.changePassword(oldPassword, newPassword);
      toast.success('密码已修改');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '密码修改失败');
    } finally {
      setChangingPassword(false);
    }
  };

  const initial = (user?.displayName || user?.username || '?').slice(0, 1).toUpperCase();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px] rounded-2xl p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/60">
          <div className="flex items-center gap-3">
            <div className="size-11 rounded-full bg-gradient-to-br from-[#007AFF] to-[#5AC8FA] flex items-center justify-center text-white text-base font-semibold shrink-0">
              {initial}
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base truncate">
                {user?.displayName || '个人中心'}
              </DialogTitle>
              <DialogDescription className="text-xs font-mono truncate">
                @{user?.username ?? '-'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="px-6 py-5 space-y-6 max-h-[70vh] overflow-y-auto">
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-medium">
              <UserRound className="size-4 text-[#007AFF]" />
              个人资料
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-username" className="text-xs text-muted-foreground">
                账号
              </Label>
              <Input id="pc-username" value={user?.username ?? ''} disabled className="h-8" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-display-name" className="text-xs text-muted-foreground">
                昵称
              </Label>
              <div className="flex gap-2">
                <Input
                  id="pc-display-name"
                  value={displayName}
                  maxLength={24}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className="h-8 flex-1"
                />
                <Button
                  size="sm"
                  className="h-8 bg-[#007AFF] hover:bg-[#0071E3] text-white"
                  disabled={!nameDirty || savingName}
                  onClick={handleSaveName}
                >
                  {savingName ? <Loader2 className="size-3.5 animate-spin" /> : '保存'}
                </Button>
              </div>
            </div>
          </section>

          <section className="space-y-3 pt-4 border-t border-border/60">
            <div className="flex items-center gap-2 text-[13px] font-medium">
              <KeyRound className="size-4 text-[#007AFF]" />
              修改密码
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-old-password" className="text-xs text-muted-foreground">
                当前密码
              </Label>
              <Input
                id="pc-old-password"
                type="password"
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
                className="h-8"
                autoComplete="current-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-new-password" className="text-xs text-muted-foreground">
                新密码
              </Label>
              <Input
                id="pc-new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className="h-8"
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pc-confirm-password" className="text-xs text-muted-foreground">
                确认新密码
              </Label>
              <Input
                id="pc-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className="h-8"
                autoComplete="new-password"
              />
            </div>
            <Button
              size="sm"
              className="w-full h-8 bg-[#007AFF] hover:bg-[#0071E3] text-white"
              disabled={changingPassword}
              onClick={handleChangePassword}
            >
              {changingPassword ? <Loader2 className="size-3.5 animate-spin" /> : '更新密码'}
            </Button>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};

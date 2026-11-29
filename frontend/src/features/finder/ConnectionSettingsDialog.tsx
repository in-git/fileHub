import * as React from 'react';
import { Link2 } from 'lucide-react';
import { toast } from 'sonner';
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

  React.useEffect(() => {
    if (!open) return;
    const config = serviceRegistry.getConfig();
    setBaseUrl(config.baseUrl || '');
    setSharecode(config.sharecode || '');
  }, [open]);

  const handleSave = () => {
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
    serviceRegistry.updateConfig({ adapterMode: 'rest', baseUrl: url, sharecode: code, authToken: '' });
    toast.success('已连接到后端服务');
    onSaved?.();
    onOpenChange(false);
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
            输入后端服务地址，前端所有请求都会指向该后端。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="backend-url" className="text-xs">
              后端地址
            </Label>
            <Input
              id="backend-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://localhost:8080"
              autoFocus
            />
            <p className="text-[11px] text-muted-foreground">
              请输入后端服务根地址，例如 http://localhost:8080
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
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="button" size="sm" onClick={handleSave}>
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

import * as React from 'react';
import { Copy, Loader2, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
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
import { authService } from '@/src/services/authService';
import type { FileNode } from '@/src/types/fileSystem';

interface ShareQrDialogProps {
  node: FileNode | null;
  onClose: () => void;
}

export const ShareQrDialog: React.FC<ShareQrDialogProps> = ({ node, onClose }) => {
  const [qrUrl, setQrUrl] = React.useState('');
  const [shareUrl, setShareUrl] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!node) return;
    let cancelled = false;
    setLoading(true);
    setQrUrl('');
    setShareUrl('');

    authService
      .createShareToken(node.id)
      .then(async ({ token }) => {
        const base = await authService.getLanBaseUrl();
        const url = `${base}/api/share/${token}`;
        const dataUrl = await QRCode.toDataURL(url, {
          width: 240,
          margin: 1,
          color: { dark: '#111827', light: '#ffffff' },
        });
        if (!cancelled) {
          setShareUrl(url);
          setQrUrl(dataUrl);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : '生成分享二维码失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [node]);

  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('分享链接已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  return (
    <Dialog open={!!node} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading text-sm font-semibold">扫码分享</DialogTitle>
          <DialogDescription className="text-xs truncate">{node?.name}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-2">
          {loading ? (
            <div className="flex h-60 w-60 items-center justify-center rounded-xl border border-border bg-muted/30">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ) : qrUrl ? (
            <img
              src={qrUrl}
              alt="文件分享二维码"
              className="size-60 rounded-xl border border-border bg-white p-2"
            />
          ) : (
            <div className="flex h-60 w-60 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted/30 text-muted-foreground">
              <QrCode className="size-8" />
              <span className="text-xs">暂无法生成二维码</span>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">二维码有效期 7 天，扫码即可下载文件</p>
        </div>

        <div className="flex items-center gap-2">
          <Input value={shareUrl} readOnly className="text-xs" placeholder="分享链接" />
          <Button type="button" variant="outline" size="icon" onClick={() => void copyLink()}>
            <Copy className="size-4" />
          </Button>
        </div>

        <DialogFooter>
          <Button type="button" size="sm" onClick={onClose}>
            完成
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

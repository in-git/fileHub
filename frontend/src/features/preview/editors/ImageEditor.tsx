import * as React from 'react';
import {
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import type { FileNode } from '@/src/types/fileSystem';

interface ImageEditorProps {
  node: FileNode;
  src: string;
  onSaveDataUrl: (dataUrl: string) => Promise<void>;
}

export const ImageEditor: React.FC<ImageEditorProps> = ({ node, src, onSaveDataUrl }) => {
  const [zoom, setZoom] = React.useState(100);
  const [rotateDeg, setRotateDeg] = React.useState(0);
  const [flipH, setFlipH] = React.useState(false);
  const [flipV, setFlipV] = React.useState(false);
  const [brightness, setBrightness] = React.useState(100);
  const [contrast, setContrast] = React.useState(100);
  const [saturate, setSaturate] = React.useState(100);
  const [grayscale, setGrayscale] = React.useState(false);
  const [showAdjustments, setShowAdjustments] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dimensions, setDimensions] = React.useState<{ w: number; h: number } | null>(null);

  const hasChanges =
    rotateDeg % 360 !== 0 ||
    flipH ||
    flipV ||
    brightness !== 100 ||
    contrast !== 100 ||
    saturate !== 100 ||
    grayscale;

  const resetAdjustments = () => {
    setRotateDeg(0);
    setFlipH(false);
    setFlipV(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setGrayscale(false);
    setZoom(100);
  };

  const handleApplyAndSave = async () => {
    setSaving(true);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('无法加载图像进行导出'));
        img.src = src;
      });

      const normalizedRot = ((rotateDeg % 360) + 360) % 360;
      const swapAxes = normalizedRot === 90 || normalizedRot === 270;
      const canvas = document.createElement('canvas');
      canvas.width = swapAxes ? img.naturalHeight : img.naturalWidth;
      canvas.height = swapAxes ? img.naturalWidth : img.naturalHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 初始化失败');

      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) grayscale(${
        grayscale ? 100 : 0
      }%)`;

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((normalizedRot * Math.PI) / 180);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

      const mime = node.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
      const dataUrl = canvas.toDataURL(mime, 0.92);
      await onSaveDataUrl(dataUrl);
      resetAdjustments();
    } finally {
      setSaving(false);
    }
  };

  const filterCss = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) grayscale(${
    grayscale ? 100 : 0
  }%)`;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-border bg-muted/40">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="逆时针旋转 90°"
            onClick={() => setRotateDeg((d) => d - 90)}
          >
            <RotateCcw className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="顺时针旋转 90°"
            onClick={() => setRotateDeg((d) => d + 90)}
          >
            <RotateCw className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant={flipH ? 'secondary' : 'ghost'}
            size="icon-xs"
            title="水平翻转"
            onClick={() => setFlipH((v) => !v)}
          >
            <FlipHorizontal2 className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant={flipV ? 'secondary' : 'ghost'}
            size="icon-xs"
            title="垂直翻转"
            onClick={() => setFlipV((v) => !v)}
          >
            <FlipVertical2 className="size-3.5" />
          </Button>
          <div className="h-4 w-px bg-border mx-1" />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="缩小"
            onClick={() => setZoom((z) => Math.max(25, z - 15))}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="text-xs font-mono tabular-nums w-11 text-center text-muted-foreground">
            {zoom}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="放大"
            onClick={() => setZoom((z) => Math.min(250, z + 15))}
          >
            <ZoomIn className="size-3.5" />
          </Button>
          {dimensions && (
            <span className="ml-2 text-xs text-muted-foreground font-mono tabular-nums hidden sm:inline">
              {dimensions.w} × {dimensions.h} px
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={showAdjustments ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setShowAdjustments((v) => !v)}
            className="gap-1.5"
          >
            <SlidersHorizontal className="size-3.5" />
            调色面板
          </Button>
          {hasChanges && (
            <>
              <Button type="button" variant="ghost" size="xs" onClick={resetAdjustments}>
                还原
              </Button>
              <Button
                type="button"
                size="xs"
                onClick={handleApplyAndSave}
                disabled={saving}
              >
                {saving ? '导出中...' : '应用并保存图像'}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex-1 flex items-center justify-center overflow-auto bg-[#F0F0F3] dark:bg-[#141416] p-6">
          <img
            src={src}
            alt={node.name}
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const target = e.currentTarget;
              setDimensions({ w: target.naturalWidth, h: target.naturalHeight });
            }}
            style={{
              transform: `scale(${zoom / 100}) rotate(${rotateDeg}deg) scaleX(${
                flipH ? -1 : 1
              }) scaleY(${flipV ? -1 : 1})`,
              filter: filterCss,
              transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="max-h-full max-w-full object-contain rounded-lg shadow-md select-none"
          />
        </div>

        {showAdjustments && (
          <aside className="w-64 shrink-0 border-l border-border bg-background p-4 space-y-5 overflow-y-auto">
            <div className="text-xs font-semibold text-foreground">图像光效调节</div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">亮度</span>
                <span className="font-mono tabular-nums">{brightness}%</span>
              </div>
              <Slider
                min={50}
                max={150}
                value={[brightness]}
                onValueChange={(v) => setBrightness(Array.isArray(v) ? v[0] : v)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">对比度</span>
                <span className="font-mono tabular-nums">{contrast}%</span>
              </div>
              <Slider
                min={50}
                max={150}
                value={[contrast]}
                onValueChange={(v) => setContrast(Array.isArray(v) ? v[0] : v)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">饱和度</span>
                <span className="font-mono tabular-nums">{saturate}%</span>
              </div>
              <Slider
                min={0}
                max={200}
                value={[saturate]}
                onValueChange={(v) => setSaturate(Array.isArray(v) ? v[0] : v)}
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <Label htmlFor="grayscale-switch" className="text-xs text-muted-foreground cursor-pointer">
                黑白胶片滤镜
              </Label>
              <Switch
                id="grayscale-switch"
                checked={grayscale}
                onCheckedChange={setGrayscale}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

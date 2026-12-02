import * as React from 'react';
import {
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Globe,
  Image as ImageIcon,
} from 'lucide-react';
import { cn } from 'cn';
import type { NodeKind } from '@/src/types/fileSystem';
import { getExtension } from '@/src/utils/formatters';

interface FileGlyphProps {
  kind: NodeKind;
  name: string;
  extension?: string;
  thumbnailUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-8',
  lg: 'size-14',
  xl: 'size-20',
};

/**
 * Reusable Apple-style vector folder & file glyph component
 */
export const FileGlyph: React.FC<FileGlyphProps> = ({
  kind,
  name,
  extension,
  thumbnailUrl,
  size = 'md',
  className,
}) => {
  const ext = (extension || getExtension(name)).toLowerCase();
  const boxClass = SIZE_MAP[size];
  const [dimensions, setDimensions] = React.useState<{ w: number; h: number } | null>(null);

  if (kind === 'folder') {
    return (
      <div className={cn('relative inline-flex items-center justify-center shrink-0', boxClass, className)}>
        <svg viewBox="0 0 64 56" fill="none" className="w-full h-full drop-shadow-[0_2px_4px_rgba(0,122,255,0.18)]">
          <path
            d="M4 11C4 7.68629 6.68629 5 10 5H22.3431C23.9344 5 25.4606 5.63214 26.5858 6.75736L30.4142 10.5858C31.5394 11.711 33.0656 12.3431 34.6569 12.3431H54C57.3137 12.3431 60 15.0294 60 18.3431V45C60 48.3137 57.3137 51 54 51H10C6.68629 51 4 48.3137 4 45V11Z"
            fill="url(#macosFolderBack)"
          />
          <rect
            x="4"
            y="14"
            width="56"
            height="37"
            rx="6"
            fill="url(#macosFolderFront)"
          />
          <rect
            x="4.5"
            y="14.5"
            width="55"
            height="36"
            rx="5.5"
            stroke="rgba(255,255,255,0.35)"
          />
          <defs>
            <linearGradient id="macosFolderBack" x1="32" y1="5" x2="32" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#5EC2FF" />
              <stop offset="1" stopColor="#2E9BFF" />
            </linearGradient>
            <linearGradient id="macosFolderFront" x1="32" y1="14" x2="32" y2="51" gradientUnits="userSpaceOnUse">
              <stop stopColor="#6BCEFF" />
              <stop offset="1" stopColor="#1E88F5" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    );
  }

  // Image thumbnail preview when available in larger views
  if (
    thumbnailUrl &&
    (size === 'lg' || size === 'xl') &&
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext)
  ) {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-lg border border-black/10 dark:border-white/15 bg-muted shadow-xs shrink-0',
          boxClass,
          className
        )}
      >
        <img
          src={thumbnailUrl}
          alt={name}
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            const image = event.currentTarget;
            if (image.naturalWidth && image.naturalHeight) {
              setDimensions({ w: image.naturalWidth, h: image.naturalHeight });
            }
          }}
          className="h-full w-full object-cover"
        />
        {dimensions && (
          <span className="pointer-events-none absolute left-0.5 top-0.5 rounded bg-black/60 px-1 text-[9px] font-medium tabular-nums text-white">
            {dimensions.w}×{dimensions.h}
          </span>
        )}
      </div>
    );
  }

  // File category icon styling
  let accentColor = 'text-[#6E6E73] dark:text-[#98989D]';
  let IconComponent = FileText;

  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext)) {
    accentColor = 'text-[#FF9500]';
    IconComponent = ImageIcon;
  } else if (['ts', 'tsx', 'js', 'jsx', 'json', 'css', 'py', 'sql', 'sh', 'yaml', 'yml'].includes(ext)) {
    accentColor = 'text-[#007AFF]';
    IconComponent = FileCode2;
  } else if (['csv', 'xlsx'].includes(ext)) {
    accentColor = 'text-[#34C759]';
    IconComponent = FileSpreadsheet;
  } else if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) {
    accentColor = 'text-[#AF52DE]';
    IconComponent = FileAudio;
  } else if (['mp4', 'mov', 'webm'].includes(ext)) {
    accentColor = 'text-[#FF2D55]';
    IconComponent = FileVideo;
  } else if (['html', 'htm'].includes(ext)) {
    accentColor = 'text-[#5856D6]';
    IconComponent = Globe;
  } else if (['zip', 'tar', 'gz', 'rar'].includes(ext)) {
    accentColor = 'text-[#A2845E]';
    IconComponent = FileArchive;
  } else if (ext === 'pdf') {
    accentColor = 'text-[#FF3B30]';
    IconComponent = FileText;
  } else if (ext === 'md') {
    accentColor = 'text-[#007AFF]';
    IconComponent = FileText;
  }

  const isCompact = size === 'xs' || size === 'sm';

  if (isCompact) {
    return (
      <div className={cn('inline-flex items-center justify-center shrink-0', boxClass, className)}>
        <IconComponent className={cn('w-full h-full stroke-[1.75]', accentColor)} />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative inline-flex flex-col items-center justify-center rounded-xl border border-black/8 dark:border-white/12 bg-white dark:bg-[#2C2C2E] shadow-[0_2px_8px_rgba(0,0,0,0.06)] shrink-0 select-none',
        boxClass,
        className
      )}
    >
      <IconComponent className={cn('size-[46%] stroke-[1.6]', accentColor)} />
      {ext && (
        <span className="mt-0.5 text-[9px] font-mono font-semibold uppercase tracking-tight text-muted-foreground leading-none">
          {ext.slice(0, 4)}
        </span>
      )}
    </div>
  );
};

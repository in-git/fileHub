import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from 'cn';

export interface BreadcrumbSegment {
  id: string | null;
  label: string;
}

interface PathBreadcrumbProps {
  segments: BreadcrumbSegment[];
  onNavigate: (id: string | null) => void;
  className?: string;
}

export const PathBreadcrumb: React.FC<PathBreadcrumbProps> = ({
  segments,
  onNavigate,
  className,
}) => {
  return (
    <nav aria-label="Breadcrumb" className={cn('flex items-center gap-1 text-xs min-w-0', className)}>
      {segments.map((seg, idx) => {
        const isLast = idx === segments.length - 1;
        return (
          <React.Fragment key={`${seg.id ?? 'root'}-${idx}`}>
            {idx > 0 && (
              <ChevronRight className="size-3.5 text-muted-foreground/60 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => onNavigate(seg.id)}
              disabled={isLast}
              className={cn(
                'px-1.5 py-0.5 rounded-md truncate max-w-[160px] transition-colors whitespace-nowrap shrink-0',
                isLast
                  ? 'font-medium text-foreground cursor-default'
                  : 'text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/8'
              )}
            >
              {seg.label}
            </button>
          </React.Fragment>
        );
      })}
    </nav>
  );
};

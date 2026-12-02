import { closeWindow, isTauriDesktop, minimizeWindow } from '@/src/utils/tauriWindow';

/**
 * 桌面端自定义标题栏：左侧显示「文龙文件管理」并可拖拽，
 * 右侧黄/红两个圆点分别最小化和关闭（悬停时显示符号），不提供最大化。
 */
export function WindowControls() {
  if (!isTauriDesktop()) return null;

  return (
    <div
      data-tauri-drag-region="deep"
      onMouseDown={(event) => {
        if (event.detail > 1) event.stopPropagation();
      }}
      className="fixed inset-x-0 top-0 z-[100] flex h-7 select-none items-center border-b border-border/60 bg-muted/90 backdrop-blur-xl"
    >
      <span className="pl-3 text-[11px] font-medium text-foreground/70">文龙文件管理</span>
      <div
        data-tauri-drag-region="false"
        className="group ml-auto flex h-full items-center gap-2 px-3"
      >
        <button
          type="button"
          aria-label="最小化窗口"
          title="最小化"
          onClick={() => void minimizeWindow()}
          className="flex size-3.5 items-center justify-center rounded-full bg-[#FFBD2E] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.12)] hover:brightness-95"
        >
          <span className="text-[11px] font-semibold leading-none text-black/60 opacity-0 transition-opacity group-hover:opacity-100">
            −
          </span>
        </button>
        <button
          type="button"
          aria-label="关闭窗口"
          title="关闭"
          onClick={() => void closeWindow()}
          className="flex size-3.5 items-center justify-center rounded-full bg-[#FF5F56] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.12)] hover:brightness-95"
        >
          <span className="text-[11px] font-semibold leading-none text-black/60 opacity-0 transition-opacity group-hover:opacity-100">
            ×
          </span>
        </button>
      </div>
    </div>
  );
}

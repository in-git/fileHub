interface TauriInternals {
  metadata?: { currentWindow?: { label?: string } };
  invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
}

function getInternals(): TauriInternals | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
}

/** 仅在 Tauri 桌面端返回 true，扩展页面不显示窗口控件 */
export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(getInternals()?.invoke);
}

async function callWindowCommand(command: 'close' | 'minimize'): Promise<void> {
  const internals = getInternals();
  if (!internals?.invoke) return;
  const label = internals.metadata?.currentWindow?.label || 'main';
  try {
    await internals.invoke(`plugin:window|${command}`, { label });
  } catch (error) {
    console.error(`[window] ${command} failed`, error);
  }
}

export function closeWindow(): Promise<void> {
  return callWindowCommand('close');
}

export function minimizeWindow(): Promise<void> {
  return callWindowCommand('minimize');
}

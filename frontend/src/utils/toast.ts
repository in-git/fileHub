import { toast as sonnerToast } from 'sonner';

/** 全局 toast 固定位置：底部中心。 */
export const GLOBAL_TOAST_POSITION = 'bottom-center' as const;

/** 全局 toast 层级：高于弹窗、抽屉和普通浮层。 */
export const GLOBAL_TOAST_Z_INDEX = 2147483647;

type ToastOptions = Parameters<typeof sonnerToast>[1];

function withGlobalOptions<T extends object | undefined>(options: T): T & { position: typeof GLOBAL_TOAST_POSITION } {
  return {
    ...((options ?? {}) as object),
    position: GLOBAL_TOAST_POSITION,
  } as T & { position: typeof GLOBAL_TOAST_POSITION };
}

function show(message: Parameters<typeof sonnerToast>[0], options?: ToastOptions) {
  return sonnerToast(message, withGlobalOptions(options));
}

function success(
  message: Parameters<typeof sonnerToast.success>[0],
  options?: Parameters<typeof sonnerToast.success>[1],
) {
  return sonnerToast.success(message, withGlobalOptions(options));
}

function info(
  message: Parameters<typeof sonnerToast.info>[0],
  options?: Parameters<typeof sonnerToast.info>[1],
) {
  return sonnerToast.info(message, withGlobalOptions(options));
}

function warning(
  message: Parameters<typeof sonnerToast.warning>[0],
  options?: Parameters<typeof sonnerToast.warning>[1],
) {
  return sonnerToast.warning(message, withGlobalOptions(options));
}

function error(
  message: Parameters<typeof sonnerToast.error>[0],
  options?: Parameters<typeof sonnerToast.error>[1],
) {
  return sonnerToast.error(message, withGlobalOptions(options));
}

function loading(
  message: Parameters<typeof sonnerToast.loading>[0],
  options?: Parameters<typeof sonnerToast.loading>[1],
) {
  return sonnerToast.loading(message, withGlobalOptions(options));
}

function custom(
  jsx: Parameters<typeof sonnerToast.custom>[0],
  options?: Parameters<typeof sonnerToast.custom>[1],
) {
  return sonnerToast.custom(jsx, withGlobalOptions(options));
}

const promise = ((
  promiseInput: Parameters<typeof sonnerToast.promise>[0],
  options?: Parameters<typeof sonnerToast.promise>[1],
) => sonnerToast.promise(promiseInput, withGlobalOptions(options))) as typeof sonnerToast.promise;

/**
 * 全局通用 toast。
 * 所有调用都会强制使用底部中心位置，无需在每个业务点重复传 position。
 */
export const toast = Object.assign(show, {
  success,
  info,
  warning,
  error,
  loading,
  message: show,
  custom,
  promise,
  dismiss: sonnerToast.dismiss,
  getHistory: sonnerToast.getHistory,
  getToasts: sonnerToast.getToasts,
});

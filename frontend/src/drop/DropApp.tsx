import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {
  ChangeEvent as ReactChangeEvent,
  DragEvent as ReactDragEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import type {FileNode} from '@/src/types/fileSystem';
import {
  cancelUpload,
  completeUpload,
  fetchFolderTree,
  fetchPrefillBlob,
  initUpload,
  loadApiContext,
  mimeExtension,
  subscribeAuthChanges,
  uploadChunk,
  type ApiContext,
} from './api';

type UploadState = 'queued' | 'uploading' | 'paused' | 'done' | 'error' | 'canceled';
type Step = 'select' | 'queue';

interface UploadTask {
  id: string;
  file: File;
  parentId: string | null;
  uploadId: string;
  fingerprint: string;
  uploaded: number;
  size: number;
  state: UploadState;
  error?: string;
}

interface TaskControl {
  paused: boolean;
  canceled: boolean;
  abort: AbortController | null;
}

interface StoredUploadSession {
  uploadId: string;
  offset: number;
}

const CHUNK_SIZE = 4 * 1024 * 1024;
const SESSION_STORE_KEY = 'filehub_upload_sessions_v1';

function readStoredSessions(): Record<string, StoredUploadSession> {
  try {
    const raw = localStorage.getItem(SESSION_STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredUploadSession>) : {};
  } catch {
    return {};
  }
}

function writeStoredSessions(sessions: Record<string, StoredUploadSession>) {
  try {
    localStorage.setItem(SESSION_STORE_KEY, JSON.stringify(sessions));
  } catch {
    // 存储空间不足时忽略
  }
}

function saveSession(fingerprint: string, session: StoredUploadSession) {
  const sessions = readStoredSessions();
  sessions[fingerprint] = session;
  writeStoredSessions(sessions);
}

function clearSession(fingerprint: string) {
  const sessions = readStoredSessions();
  if (!(fingerprint in sessions)) return;
  delete sessions[fingerprint];
  writeStoredSessions(sessions);
}

function createId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : '操作失败';

const postToParent = (type: string, data: Record<string, unknown> = {}) => {
  window.parent.postMessage({type, ...data}, '*');
};

const hasFiles = (dataTransfer: DataTransfer | null): boolean => {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types || []).includes('Files');
};

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

/** 断点记录按「目标目录 + 文件」隔离，避免换目录后复用上一次的 uploadId 传到旧目录。 */
function sessionKey(fingerprint: string, parentId: string | null): string {
  return `${parentId ?? 'root'}|${fingerprint}`;
}

const IMAGE_NAME_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'avif',
  'bmp',
  'svg',
  'heic',
  'heif',
]);

/** 用嗅探出的真实图片类型生成文件名，避免网页图片被存成无扩展名或错误扩展名。 */
function buildImageFileName(name: string | undefined, mime: string): string {
  const raw = (name || '').trim();
  const dot = raw.lastIndexOf('.');
  const existingExt = dot > 0 ? raw.slice(dot + 1).toLowerCase() : '';
  if (IMAGE_NAME_EXTENSIONS.has(existingExt)) return raw;
  const base = dot > 0 ? raw.slice(0, dot) : raw;
  return `${base || 'image'}.${mimeExtension(mime)}`;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function taskPercent(task: UploadTask): number {
  if (task.state === 'done') return 100;
  if (!task.size) return 0;
  return Math.min(100, Math.round((task.uploaded / task.size) * 100));
}

function taskStatusText(task: UploadTask): string {
  switch (task.state) {
    case 'queued':
      return '等待中';
    case 'uploading':
      return `${taskPercent(task)}%`;
    case 'paused':
      return '已暂停';
    case 'done':
      return '已完成';
    case 'error':
      return '失败';
    case 'canceled':
      return '已取消';
    default:
      return '';
  }
}

function FolderIcon({className}: {className?: string}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export default function DropApp() {
  const [ctx, setCtx] = useState<ApiContext | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [folders, setFolders] = useState<FileNode[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('select');
  const [pending, setPending] = useState<File[]>([]);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const ctxRef = useRef<ApiContext | null>(null);
  const tasksRef = useRef<UploadTask[]>([]);
  const controlsRef = useRef(new Map<string, TaskControl>());
  const pumpingRef = useRef(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const syncTasks = useCallback((updater: (previous: UploadTask[]) => UploadTask[]) => {
    tasksRef.current = updater(tasksRef.current);
    setTasks(tasksRef.current);
  }, []);

  const patchTask = useCallback(
    (id: string, patch: Partial<UploadTask>) => {
      syncTasks((previous) =>
        previous.map((task) => (task.id === id ? {...task, ...patch} : task))
      );
    },
    [syncTasks]
  );

  const refresh = useCallback(async (): Promise<ApiContext | null> => {
    const api = await loadApiContext();
    ctxRef.current = api;
    setCtx(api);
    setAuthReady(true);
    setError('');

    if (!api) {
      setFolders([]);
      return null;
    }

    try {
      setFolders(await fetchFolderTree(api));
    } catch (treeError) {
      setFolders([]);
      setError(errorText(treeError));
    }
    return api;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => subscribeAuthChanges(() => void refresh()), [refresh]);

  const runTask = useCallback(
    async (taskId: string) => {
      const api = ctxRef.current;
      const task = tasksRef.current.find((item) => item.id === taskId);
      if (!api || !task) return;

      const control = controlsRef.current.get(taskId) ?? {
        paused: false,
        canceled: false,
        abort: null,
      };
      controlsRef.current.set(taskId, control);
      control.paused = false;
      control.canceled = false;
      patchTask(taskId, {state: 'uploading', error: undefined});
      const session = sessionKey(task.fingerprint, task.parentId);

      try {
        const state = await initUpload(api, {
          uploadId: task.uploadId,
          name: task.file.name,
          size: task.size,
          mimeType: task.file.type || 'application/octet-stream',
          parentId: task.parentId,
        });
        let offset = Math.min(state.offset, task.size);
        patchTask(taskId, {uploaded: offset});
        saveSession(session, {uploadId: task.uploadId, offset});

        while (offset < task.size) {
          if (control.canceled) return;
          if (control.paused) {
            patchTask(taskId, {state: 'paused'});
            saveSession(session, {uploadId: task.uploadId, offset});
            return;
          }

          control.abort = new AbortController();
          const chunk = task.file.slice(offset, Math.min(offset + CHUNK_SIZE, task.size));
          const result = await uploadChunk(api, task.uploadId, offset, chunk, control.abort.signal);
          control.abort = null;
          offset = Math.min(result.offset, task.size);
          patchTask(taskId, {uploaded: offset});
          saveSession(session, {uploadId: task.uploadId, offset});
        }

        await completeUpload(api, task.uploadId);
        clearSession(session);
        patchTask(taskId, {state: 'done', uploaded: task.size});
      } catch (uploadError) {
        control.abort = null;
        if (control.canceled) return;
        const offset =
          tasksRef.current.find((item) => item.id === taskId)?.uploaded ?? task.uploaded;
        if (control.paused) {
          patchTask(taskId, {state: 'paused'});
          saveSession(session, {uploadId: task.uploadId, offset});
          return;
        }
        patchTask(taskId, {state: 'error', error: errorText(uploadError)});
        saveSession(session, {uploadId: task.uploadId, offset});
      }
    },
    [patchTask]
  );

  const pump = useCallback(async () => {
    if (pumpingRef.current) return;
    pumpingRef.current = true;
    try {
      while (true) {
        const next = tasksRef.current.find((task) => task.state === 'queued');
        if (!next) break;
        await runTask(next.id);
      }
    } finally {
      pumpingRef.current = false;
      if (tasksRef.current.some((task) => task.state === 'queued')) void pump();
    }
  }, [runTask]);

  const enqueueFiles = useCallback(
    (parentId: string | null, files: File[]) => {
      if (!ctxRef.current) {
        setError('未检测到登录状态，请先登录文龙多通网盘');
        return;
      }
      if (!files.length) return;

      const active = new Set(
        tasksRef.current
          .filter((task) => task.state !== 'done' && task.state !== 'canceled')
          .map((task) => sessionKey(task.fingerprint, task.parentId))
      );
      const stored = readStoredSessions();
      const added: UploadTask[] = [];

      for (const file of files) {
        const fingerprint = fileKey(file);
        const key = sessionKey(fingerprint, parentId);
        if (active.has(key)) continue;
        active.add(key);

        const saved = stored[key];
        added.push({
          id: createId(),
          file,
          parentId,
          uploadId: saved?.uploadId ?? createId(),
          fingerprint,
          uploaded: Math.min(saved?.offset ?? 0, file.size),
          size: file.size,
          state: 'queued',
        });
      }

      if (!added.length) return;
      added.forEach((task) =>
        controlsRef.current.set(task.id, {paused: false, canceled: false, abort: null})
      );
      syncTasks((previous) => [...previous, ...added]);
      void pump();
    },
    [pump, syncTasks]
  );

  const addPending = useCallback((files: File[]) => {
    if (!files.length) return;
    setPending((previous) => {
      const seen = new Set(previous.map(fileKey));
      const next = [...previous];
      files.forEach((file) => {
        const key = fileKey(file);
        if (seen.has(key)) return;
        seen.add(key);
        next.push(file);
      });
      return next;
    });
    setStep('select');
    setError('');
  }, []);

  const handlePickFiles = (event: ReactChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    if (files.length) addPending(files);
    event.target.value = '';
  };

  const removePending = (file: File) => {
    setPending((previous) => previous.filter((item) => fileKey(item) !== fileKey(file)));
  };

  const pauseTask = (taskId: string) => {
    const control = controlsRef.current.get(taskId);
    const task = tasksRef.current.find((item) => item.id === taskId);
    if (!task) return;
    if (control) {
      control.paused = true;
      control.abort?.abort();
    }
    if (task.state === 'queued' || task.state === 'uploading') {
      patchTask(taskId, {state: 'paused'});
    }
  };

  const resumeTask = (taskId: string) => {
    const control = controlsRef.current.get(taskId);
    const task = tasksRef.current.find((item) => item.id === taskId);
    if (!task) return;
    if (control) {
      control.paused = false;
      control.canceled = false;
    }
    patchTask(taskId, {state: 'queued', error: undefined});
    void pump();
  };

  const cancelTask = (taskId: string) => {
    const task = tasksRef.current.find((item) => item.id === taskId);
    const control = controlsRef.current.get(taskId);
    if (control) {
      control.canceled = true;
      control.abort?.abort();
    }
    if (!task) return;
    clearSession(sessionKey(task.fingerprint, task.parentId));
    syncTasks((previous) => previous.filter((item) => item.id !== taskId));
    const api = ctxRef.current;
    if (api) void cancelUpload(api, task.uploadId).catch(() => undefined);
  };

  const clearFinished = () => {
    syncTasks((previous) =>
      previous.filter((task) => task.state !== 'done' && task.state !== 'canceled')
    );
  };

  const toggleFolder = (id: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const ingestPrefill = useCallback(
    async (src?: string, name?: string, dataUrl?: string) => {
      const target = dataUrl || src;
      if (!target) return;

      let api = ctxRef.current;
      if (!api) api = await refresh();
      if (!api) {
        setError('未检测到登录状态，请先登录文龙多通网盘');
        return;
      }

      const image = await fetchPrefillBlob(target, dataUrl);
      if (!image) {
        setError('该图片无法读取（可能受防盗链保护），请右键“图片另存为”后再拖入');
        return;
      }
      addPending([
        new File([image.blob], buildImageFileName(name, image.mime), {type: image.mime}),
      ]);
    },
    [addPending, refresh]
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as
        | {type?: string; src?: string; name?: string; dataUrl?: string}
        | null;
      if (!data) return;
      if (data.type === 'filehub-drop:prefill') {
        void ingestPrefill(data.src, data.name, data.dataUrl);
      }
    };
    window.addEventListener('message', handleMessage);
    postToParent('filehub-drop:ready');
    return () => window.removeEventListener('message', handleMessage);
  }, [ingestPrefill]);

  useEffect(() => {
    const prevent = (event: globalThis.DragEvent) => event.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string | null, FileNode[]>();
    folders.forEach((folder) => {
      const key = folder.parentId ?? null;
      const list = map.get(key);
      if (list) list.push(folder);
      else map.set(key, [folder]);
    });
    return map;
  }, [folders]);

  const targetPath = useMemo(() => {
    if (!selectedId) return '根目录';
    const map = new Map(folders.map((folder) => [folder.id, folder]));
    const parts: string[] = [];
    let cursor = map.get(selectedId);
    let guard = 0;
    while (cursor && guard < 64) {
      parts.unshift(cursor.name);
      cursor = cursor.parentId ? map.get(cursor.parentId) : undefined;
      guard += 1;
    }
    return parts.length ? parts.join(' / ') : '根目录';
  }, [folders, selectedId]);

  const confirmUpload = () => {
    if (!ctxRef.current) {
      setError('未检测到登录状态，请先登录文龙多通网盘');
      return;
    }
    if (!pending.length) return;
    enqueueFiles(selectedId, pending);
    setPending([]);
    setStep('queue');
    setError('');
  };

  const renderTreeRows = (parentId: string | null, depth: number): ReactNode[] =>
    (grouped.get(parentId) || []).map((folder) => {
      const children = grouped.get(folder.id) || [];
      const isOpen = expanded.has(folder.id);
      const isSelected = selectedId === folder.id;
      return (
        <div key={folder.id}>
          <div
            className={`tree-row${isSelected ? ' selected' : ''}`}
            style={{paddingLeft: 4 + depth * 14}}
            onClick={() => setSelectedId(folder.id)}
          >
            <button
              type="button"
              className={`chevron${children.length ? '' : ' hidden'}${isOpen ? ' open' : ''}`}
              onClick={(event) => {
                event.stopPropagation();
                toggleFolder(folder.id);
              }}
              tabIndex={-1}
              aria-label="展开目录"
            >
              <ChevronIcon />
            </button>
            <FolderIcon className="tree-icon" />
            <span className="tree-name">{folder.name}</span>
          </div>
          {isOpen && children.length > 0 && renderTreeRows(folder.id, depth + 1)}
        </div>
      );
    });

  const handlePaneDragEnter = (event: ReactDragEvent<HTMLElement>) => {
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handlePaneDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handlePaneDragLeave = () => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };

  const handlePaneDrop = (event: ReactDragEvent<HTMLElement>) => {
    dragDepthRef.current = 0;
    setDragActive(false);
    if (!hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files);
    if (files.length) addPending(files);
  };

  const handleHeaderPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    postToParent('filehub-drop:move-start', {x: event.clientX, y: event.clientY});
  };

  return (
    <div
      className="panel"
      onDragEnter={handlePaneDragEnter}
      onDragOver={handlePaneDragOver}
      onDragLeave={handlePaneDragLeave}
      onDrop={handlePaneDrop}
    >
      <header className="chrome-bar" onPointerDown={handleHeaderPointerDown}>
        <div className="title">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
          </svg>
          上传到文龙多通网盘
        </div>
        <div className="actions">
          <button type="button" onClick={() => postToParent('filehub-drop:close')} title="关闭">
            ×
          </button>
        </div>
      </header>

      {error && <div className="error-bar">{error}</div>}

      {!authReady && <div className="pane-hint">加载中…</div>}

      {authReady && !ctx && (
        <div className="auth-box">
          <p>未检测到登录状态。请先打开文龙多通网盘登录。</p>
          <button type="button" onClick={() => postToParent('filehub-drop:open-app')}>
            打开网盘登录
          </button>
          <button type="button" className="ghost" onClick={() => void refresh()}>
            已登录，重新加载
          </button>
        </div>
      )}

      {authReady && ctx && step === 'select' && (
        <div className="select-body">
          <aside className="tree-pane">
            <div className="pane-head">
              <span>选择上传目录</span>
            </div>
            <div className="tree-scroll">
              <div
                className={`tree-row${selectedId === null ? ' selected' : ''}`}
                style={{paddingLeft: 4}}
                onClick={() => setSelectedId(null)}
              >
                <span className="chevron-space" />
                <FolderIcon className="tree-icon" />
                <span className="tree-name">根目录</span>
              </div>
              {renderTreeRows(null, 1)}
              {folders.length === 0 && <div className="pane-hint">暂无子目录</div>}
            </div>
          </aside>

          <section className="preview-pane">
            <div className="pane-head">
              <span>待上传文件{pending.length > 0 ? ` · ${pending.length}` : ''}</span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{display: 'none'}}
                onChange={handlePickFiles}
              />
              <button
                type="button"
                className="link-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                选择文件
              </button>
            </div>

            <div className="preview-scroll">
              {pending.length === 0 ? (
                <div className="preview-empty">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="3" width="18" height="18" rx="3" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="m21 15-5-5L5 21" />
                  </svg>
                  <span>拖拽图片到此处，或点击「选择文件」</span>
                </div>
              ) : (
                <ul className="preview-grid">
                  {pending.map((file) => (
                    <PendingFileCard
                      key={fileKey(file)}
                      file={file}
                      onRemove={() => removePending(file)}
                    />
                  ))}
                </ul>
              )}
            </div>

            <div className="preview-footer">
              <div className="target-label" title={targetPath}>
                上传到：<span>{targetPath}</span>
              </div>
              <div className="footer-actions">
                {tasks.length > 0 && (
                  <button type="button" className="link-btn" onClick={() => setStep('queue')}>
                    返回队列
                  </button>
                )}
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!pending.length}
                  onClick={confirmUpload}
                >
                  上传
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {authReady && ctx && step === 'queue' && (
        <>
          <div className="queue-target">
            <div className="target-label" title={targetPath}>
              上传到：<span>{targetPath}</span>
            </div>
            <div className="target-actions">
              {tasks.length > 0 && (
                <button type="button" className="link-btn" onClick={clearFinished}>
                  清除已完成
                </button>
              )}
              <button type="button" className="link-btn" onClick={() => setStep('select')}>
                更换目录
              </button>
            </div>
          </div>

          {tasks.length === 0 ? (
            <div className="pane-hint empty">
              暂无上传任务
              <span>右键图片或拖入文件后重新选择目录</span>
            </div>
          ) : (
            <ul className="queue-list">
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className={`queue-item ${task.state}`}
                  title={task.error || task.file.name}
                >
                  <div className="queue-row">
                    <span className="queue-name">{task.file.name}</span>
                    <span className="queue-meta">
                      {formatSize(task.uploaded)} / {formatSize(task.size)}
                    </span>
                    <span className={`queue-state ${task.state}`}>{taskStatusText(task)}</span>
                    <span className="queue-buttons">
                      {(task.state === 'queued' || task.state === 'uploading') && (
                        <button type="button" onClick={() => pauseTask(task.id)}>
                          暂停
                        </button>
                      )}
                      {(task.state === 'paused' || task.state === 'error') && (
                        <button type="button" onClick={() => resumeTask(task.id)}>
                          {task.state === 'error' ? '重试' : '继续'}
                        </button>
                      )}
                      {task.state !== 'done' && (
                        <button type="button" onClick={() => cancelTask(task.id)}>
                          取消
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="queue-bar">
                    <span className="queue-fill" style={{width: `${taskPercent(task)}%`}} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {dragActive && (
        <div className="drop-overlay">
          <div className="drop-overlay-inner">松开以添加文件</div>
        </div>
      )}
    </div>
  );
}

function PendingFileCard({file, onRemove}: {file: File; onRemove: () => void}) {
  const isImage = file.type.startsWith('image/');
  const [thumbnail, setThumbnail] = useState<string | null>(null);

  useEffect(() => {
    if (!isImage) return;
    const url = URL.createObjectURL(file);
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);

  const extension = file.name.includes('.') ? file.name.split('.').pop() || '' : '';

  return (
    <li className="preview-card" title={file.name}>
      <div className="preview-thumb">
        {thumbnail ? (
          <img src={thumbnail} alt={file.name} />
        ) : (
          <span className="preview-ext">{extension ? extension.slice(0, 5).toUpperCase() : 'FILE'}</span>
        )}
      </div>
      <div className="preview-meta">
        <span className="preview-name">{file.name}</span>
        <span className="preview-size">{formatSize(file.size)}</span>
      </div>
      <button type="button" className="preview-remove" onClick={onRemove} title="移除">
        ×
      </button>
    </li>
  );
}

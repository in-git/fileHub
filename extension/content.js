(() => {
  if (window.__filehubExtensionLoaded) {
    window.__filehubToggleModal?.();
    return;
  }
  window.__filehubExtensionLoaded = true;

  const MODAL_ID = '__filehub_modal_root__';
  const DROP_FRAME_ID = '__filehub_drop_frame';
  const DROP_WIDTH = 640;
  const DROP_HEIGHT = 440;
  const EDGE_MARGIN = 16;

  // ---------- 全屏模态框（点击扩展图标） ----------
  function toggleModal() {
    const existing = document.getElementById(MODAL_ID);
    if (existing) {
      document.documentElement.style.overflow = '';
      existing.remove();
      return;
    }

    const root = document.createElement('div');
    root.id = MODAL_ID;
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(0, 0, 0, 0.36)',
      backdropFilter: 'blur(8px)',
      WebkitBackdropFilter: 'blur(8px)',
    });

    const style = document.createElement('style');
    style.textContent =
      '@keyframes filehub-modal-in{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}';
    root.appendChild(style);

    const panel = document.createElement('div');
    Object.assign(panel.style, {
      position: 'relative',
      width: '70vw',
      height: '80vh',
      borderRadius: '18px',
      overflow: 'hidden',
      background: '#ffffff',
      boxShadow: '0 30px 90px rgba(0, 0, 0, 0.45)',
      animation: 'filehub-modal-in .18s ease-out',
    });

    const iframe = document.createElement('iframe');
    iframe.src = chrome.runtime.getURL('index.html');
    iframe.setAttribute('allow', 'clipboard-read; clipboard-write');
    Object.assign(iframe.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      border: '0',
      background: '#ffffff',
    });
    panel.appendChild(iframe);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '×';
    Object.assign(closeBtn.style, {
      position: 'absolute',
      top: '-12px',
      right: '-12px',
      zIndex: '2',
      width: '26px',
      height: '26px',
      padding: '0',
      border: 'none',
      borderRadius: '50%',
      background: 'rgba(28, 28, 30, 0.9)',
      color: '#ffffff',
      fontSize: '16px',
      lineHeight: '26px',
      textAlign: 'center',
      cursor: 'pointer',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
    });

    root.appendChild(panel);
    root.appendChild(closeBtn);

    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.appendChild(root);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') close();
    };

    function close() {
      document.documentElement.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
      root.remove();
    }

    closeBtn.addEventListener('click', close);
    root.addEventListener('mousedown', (event) => {
      if (event.target === root) close();
    });
    window.addEventListener('keydown', onKeyDown, true);
  }

  window.__filehubToggleModal = toggleModal;

  // ---------- 上传容器（右键上传 / 拖拽进入） ----------
  let dropFrame = null;
  let frameReady = false;
  let pendingPrefill = null;
  let lastContextPoint = null;
  let lastContextImage = null;
  let prefillSeq = 0;
  let moveOverlay = null;
  let moveOffset = null;
  let pageDragImage = null;
  let dragCatcher = null;

  const postToFrame = (message) => {
    if (dropFrame && dropFrame.contentWindow) {
      dropFrame.contentWindow.postMessage(message, '*');
    }
  };

  const guessFileName = (src) => {
    try {
      const url = new URL(src, window.location.href);
      const base = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
      return base || 'image.png';
    } catch {
      return 'image.png';
    }
  };

  const captureToDataUrl = async (img) => {
    if (!img || !img.complete || !img.naturalWidth) return null;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return null;
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  };

  const flushPendingPrefill = () => {
    if (!frameReady || !pendingPrefill) return;
    postToFrame({ type: 'filehub-drop:prefill', ...pendingPrefill });
    pendingPrefill = null;
  };

  function ensureDropFrame(clientX, clientY) {
    if (dropFrame) return;

    const width = Math.min(DROP_WIDTH, window.innerWidth - EDGE_MARGIN * 2);
    const height = Math.min(DROP_HEIGHT, window.innerHeight - EDGE_MARGIN * 2);
    const left = Math.min(
      Math.max(EDGE_MARGIN, clientX + 24),
      window.innerWidth - width - EDGE_MARGIN
    );
    const top = Math.min(
      Math.max(EDGE_MARGIN, clientY - 40),
      window.innerHeight - height - EDGE_MARGIN
    );

    dropFrame = document.createElement('iframe');
    dropFrame.id = DROP_FRAME_ID;
    dropFrame.src = chrome.runtime.getURL('drop.html');
    dropFrame.setAttribute('allow', 'clipboard-write');
    Object.assign(dropFrame.style, {
      position: 'fixed',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      border: '0',
      borderRadius: '14px',
      zIndex: '2147483645',
      background: 'transparent',
      boxShadow: '0 24px 70px rgba(0, 0, 0, 0.35)',
    });
    document.documentElement.appendChild(dropFrame);

    frameReady = false;
  }

  function destroyDropFrame() {
    if (!dropFrame) return;
    removeDragCatcher();
    endMove();
    dropFrame.remove();
    dropFrame = null;
    frameReady = false;
    pendingPrefill = null;
  }

  function beginMove(localX, localY) {
    if (!dropFrame) return;
    moveOffset = { x: localX, y: localY };
    moveOverlay = document.createElement('div');
    Object.assign(moveOverlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483646',
      cursor: 'grabbing',
      background: 'transparent',
    });
    moveOverlay.addEventListener('mousemove', handleMove);
    moveOverlay.addEventListener('mouseup', endMove);
    document.documentElement.appendChild(moveOverlay);
  }

  function handleMove(event) {
    if (!dropFrame || !moveOffset) return;
    const width = dropFrame.offsetWidth;
    const height = dropFrame.offsetHeight;
    const left = Math.min(Math.max(0, event.clientX - moveOffset.x), window.innerWidth - width);
    const top = Math.min(Math.max(0, event.clientY - moveOffset.y), window.innerHeight - height);
    dropFrame.style.left = `${left}px`;
    dropFrame.style.top = `${top}px`;
  }

  function endMove() {
    if (moveOverlay) moveOverlay.remove();
    moveOverlay = null;
    moveOffset = null;
  }

  window.addEventListener('message', (event) => {
    if (!dropFrame || event.source !== dropFrame.contentWindow) return;
    const data = event.data || {};
    switch (data.type) {
      case 'filehub-drop:ready':
        frameReady = true;
        flushPendingPrefill();
        break;
      case 'filehub-drop:move-start':
        beginMove(data.x, data.y);
        break;
      case 'filehub-drop:close':
        destroyDropFrame();
        break;
      case 'filehub-drop:open-app':
        toggleModal();
        break;
      default:
        break;
    }
  });

  document.addEventListener(
    'contextmenu',
    (event) => {
      lastContextPoint = { x: event.clientX, y: event.clientY };
      const target = event.target;
      const img = target instanceof Element ? target.closest('img') : null;
      lastContextImage = img instanceof HTMLImageElement ? img : null;
    },
    true
  );

  function draggedImageSrc(event) {
    if (pageDragImage instanceof HTMLImageElement) {
      return pageDragImage.currentSrc || pageDragImage.src;
    }
    const transfer = event.dataTransfer;
    if (!transfer) return '';
    const uriList = transfer.getData('text/uri-list') || '';
    const uri = uriList
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#'));
    if (!uri) return '';
    return /^data:image\//i.test(uri) || /^(https?:|blob:)/i.test(uri) ? uri : '';
  }

  function removeDragCatcher() {
    if (dragCatcher) {
      dragCatcher.remove();
      dragCatcher = null;
    }
    pageDragImage = null;
  }

  // 容器打开时，在容器上方铺一层透明承接层，让网页内拖拽的图片能落到父页面。
  function ensureDragCatcher() {
    if (!dropFrame || dragCatcher) return;
    const rect = dropFrame.getBoundingClientRect();
    dragCatcher = document.createElement('div');
    Object.assign(dragCatcher.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      zIndex: '2147483646',
      background: 'transparent',
    });
    dragCatcher.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    dragCatcher.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const src = draggedImageSrc(event);
      const image = pageDragImage;
      removeDragCatcher();
      if (src) openDropWithImage(event.clientX, event.clientY, src, image);
    });
    document.documentElement.appendChild(dragCatcher);
  }

  document.addEventListener(
    'dragstart',
    (event) => {
      if (!dropFrame) return;
      const target = event.target;
      const image = target instanceof Element ? target.closest('img') : null;
      if (!(image instanceof HTMLImageElement)) return;
      pageDragImage = image;
      ensureDragCatcher();
    },
    true
  );

  document.addEventListener('dragend', () => removeDragCatcher(), true);

  async function openDropWithImage(x, y, src, img) {
    if (!src) return;
    const seq = ++prefillSeq;

    if (!dropFrame) {
      ensureDropFrame(x, y);
    }

    const dataUrl = await captureToDataUrl(img);
    if (seq !== prefillSeq || !dropFrame) return;

    const payload = { src, name: guessFileName(src) };
    if (dataUrl) payload.dataUrl = dataUrl;
    pendingPrefill = payload;
    flushPendingPrefill();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === 'filehub:toggle-modal') {
      toggleModal();
    } else if (message.type === 'filehub:open-drop') {
      const point = lastContextPoint || {
        x: Math.round(window.innerWidth / 2),
        y: Math.round(window.innerHeight / 3),
      };
      const src = message.src || '';
      const image = src ? lastContextImage : null;
      lastContextPoint = null;
      lastContextImage = null;
      if (src) {
        openDropWithImage(point.x, point.y, src, image);
      } else {
        ensureDropFrame(point.x, point.y);
      }
    }
  });

  // ---------- 与网页端互通后端地址 / 登录态 ----------
  const SYNC_CONFIG_KEY = 'finder_backend_config_v1';
  const SYNC_SESSION_KEY = 'finder_auth_session_v1';
  const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
  let backendOrigin = '';

  const refreshBackendOrigin = () => {
    try {
      chrome.storage.local.get([SYNC_CONFIG_KEY], (items) => {
        const config = items && items[SYNC_CONFIG_KEY];
        try {
          backendOrigin = config && config.baseUrl ? new URL(config.baseUrl).origin : '';
        } catch {
          backendOrigin = '';
        }
      });
    } catch {
      backendOrigin = '';
    }
  };

  const isTrustedPage = () => {
    const { protocol, hostname, origin } = window.location;
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    if (LOCAL_HOSTS.includes(hostname)) return true;
    return Boolean(backendOrigin) && origin === backendOrigin;
  };

  const postSyncState = () => {
    chrome.storage.local.get([SYNC_CONFIG_KEY, SYNC_SESSION_KEY], (items) => {
      window.postMessage(
        {
          type: 'filehub:sync-state',
          source: 'filehub-extension',
          config: items[SYNC_CONFIG_KEY],
          session: items[SYNC_SESSION_KEY],
        },
        '*'
      );
    });
  };

  refreshBackendOrigin();

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[SYNC_CONFIG_KEY]) refreshBackendOrigin();
      if (!isTrustedPage()) return;
      if (changes[SYNC_CONFIG_KEY] || changes[SYNC_SESSION_KEY]) postSyncState();
    });
  } catch {
    // ignore
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || typeof data.type !== 'string') return;
    if (data.type !== 'filehub:sync-pull' && data.type !== 'filehub:sync-update') return;
    if (!isTrustedPage()) return;
    if (data.type === 'filehub:sync-pull') {
      postSyncState();
      return;
    }
    const payload = {};
    if ('config' in data) payload[SYNC_CONFIG_KEY] = data.config;
    if ('session' in data) payload[SYNC_SESSION_KEY] = data.session;
    if (Object.keys(payload).length) {
      chrome.storage.local.set(payload);
    }
  });
})();

(() => {
  if (window.__filehubExtensionLoaded) {
    window.__filehubToggleModal?.();
    return;
  }
  window.__filehubExtensionLoaded = true;

  const MODAL_ID = '__filehub_modal_root__';
  const DROP_FRAME_ID = '__filehub_drop_frame';
  const DROP_WIDTH = 540;
  const DROP_HEIGHT = 380;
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

  // ---------- 图片拖拽上传容器 ----------
  let dropFrame = null;
  let droppedInside = false;
  let lastRect = null;
  let moveOverlay = null;
  let moveOffset = null;
  let frameReady = false;
  let pendingPrefill = null;
  let minimizedFrame = false;
  let minimizeBadge = null;
  let lastContextImage = null;
  let draggingImage = null;
  let prefillSeq = 0;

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

  const hasFilesType = (dataTransfer) => {
    if (!dataTransfer) return false;
    const types = dataTransfer.types;
    if (!types) return false;
    for (const type of types) {
      if (type === 'Files') return true;
    }
    return false;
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

  const hasImageFile = (dataTransfer) => {
    if (!dataTransfer) return false;
    const items = dataTransfer.items;
    if (!items || !items.length) return false;
    for (const item of items) {
      if (item.kind === 'file' && /^image\//i.test(item.type || '')) return true;
    }
    return false;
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

    lastRect = { left, top, width, height };
    droppedInside = false;
    frameReady = false;
  }

  function destroyDropFrame() {
    if (!dropFrame) return;
    dropFrame.remove();
    dropFrame = null;
    droppedInside = false;
    lastRect = null;
    frameReady = false;
    pendingPrefill = null;
    minimizedFrame = false;
    hideMinimizeBadge();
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
    const left = Math.min(
      Math.max(0, event.clientX - moveOffset.x),
      window.innerWidth - width
    );
    const top = Math.min(
      Math.max(0, event.clientY - moveOffset.y),
      window.innerHeight - height
    );
    dropFrame.style.left = `${left}px`;
    dropFrame.style.top = `${top}px`;
    lastRect = { left, top, width, height };
  }

  function endMove() {
    if (moveOverlay) moveOverlay.remove();
    moveOverlay = null;
    moveOffset = null;
  }

  function showMinimizeBadge() {
    if (minimizeBadge) return;
    minimizeBadge = document.createElement('button');
    minimizeBadge.type = 'button';
    minimizeBadge.setAttribute('aria-label', '恢复 FileHub 上传窗口');
    minimizeBadge.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
    Object.assign(minimizeBadge.style, {
      position: 'fixed',
      right: `${EDGE_MARGIN}px`,
      bottom: `${EDGE_MARGIN}px`,
      width: '48px',
      height: '48px',
      border: '0',
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'linear-gradient(145deg, #0a84ff, #0060df)',
      color: '#ffffff',
      cursor: 'pointer',
      zIndex: '2147483646',
      boxShadow: '0 8px 24px rgba(0, 96, 223, 0.45)',
    });
    minimizeBadge.addEventListener('click', () => {
      hideMinimizeBadge();
      if (!dropFrame) return;
      dropFrame.style.display = 'block';
      restoreDropFrame();
      postToFrame({ type: 'filehub-drop:expand' });
    });
    document.documentElement.appendChild(minimizeBadge);
  }

  function hideMinimizeBadge() {
    if (!minimizeBadge) return;
    minimizeBadge.remove();
    minimizeBadge = null;
  }

  function minimizeDropFrame() {
    if (!dropFrame) return;
    const rect = dropFrame.getBoundingClientRect();
    lastRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    minimizedFrame = true;
    dropFrame.style.display = 'none';
    showMinimizeBadge();
  }

  function restoreDropFrame() {
    if (!dropFrame) return;
    minimizedFrame = false;
    hideMinimizeBadge();
    dropFrame.style.display = 'block';
    const rect = lastRect || {
      left: EDGE_MARGIN,
      top: EDGE_MARGIN,
      width: DROP_WIDTH,
      height: DROP_HEIGHT,
    };
    dropFrame.style.left = `${rect.left}px`;
    dropFrame.style.top = `${rect.top}px`;
    dropFrame.style.width = `${rect.width}px`;
    dropFrame.style.height = `${rect.height}px`;
    dropFrame.style.borderRadius = '14px';
  }

  window.addEventListener('message', (event) => {
    if (!dropFrame || event.source !== dropFrame.contentWindow) return;
    const data = event.data || {};
    switch (data.type) {
      case 'filehub-drop:ready':
        frameReady = true;
        flushPendingPrefill();
        break;
      case 'filehub-drop:dropped':
        droppedInside = true;
        break;
      case 'filehub-drop:move-start':
        beginMove(data.x, data.y);
        break;
      case 'filehub-drop:minimize':
        minimizeDropFrame();
        break;
      case 'filehub-drop:restore':
        restoreDropFrame();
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
    'dragstart',
    (event) => {
      const target = event.target;
      const img = target instanceof Element ? target.closest('img') : null;
      draggingImage = img instanceof HTMLImageElement ? img : null;
    },
    true
  );

  document.addEventListener(
    'dragenter',
    (event) => {
      if (dropFrame) return;
      if (hasImageFile(event.dataTransfer) || hasFilesType(event.dataTransfer)) {
        ensureDropFrame(event.clientX, event.clientY);
        return;
      }
      if (draggingImage) {
        const image = draggingImage;
        draggingImage = null;
        openDropWithImage(
          event.clientX,
          event.clientY,
          image.currentSrc || image.src,
          image
        );
      }
    },
    true
  );

  document.addEventListener(
    'dragover',
    (event) => {
      if (dropFrame) return;
      if (!hasImageFile(event.dataTransfer) && !hasFilesType(event.dataTransfer)) return;
      ensureDropFrame(event.clientX, event.clientY);
    },
    true
  );

  document.addEventListener(
    'dragend',
    () => {
      draggingImage = null;
    },
    true
  );

  let lastContextPoint = null;
  document.addEventListener(
    'contextmenu',
    (event) => {
      const target = event.target;
      const img = target instanceof Element ? target.closest('img') : null;
      if (img instanceof HTMLImageElement) {
        lastContextPoint = { x: event.clientX, y: event.clientY };
        lastContextImage = img;
      }
    },
    true
  );

  async function openDropWithImage(x, y, src, img) {
    if (!src) return;
    const seq = ++prefillSeq;

    if (!dropFrame) {
      ensureDropFrame(x, y);
    } else if (minimizedFrame) {
      restoreDropFrame();
      postToFrame({ type: 'filehub-drop:expand' });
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
    } else if (message.type === 'filehub:open-drop' && message.src) {
      const point = lastContextPoint || {
        x: Math.round(window.innerWidth / 2),
        y: Math.round(window.innerHeight / 3),
      };
      const image = lastContextImage;
      lastContextPoint = null;
      lastContextImage = null;
      openDropWithImage(point.x, point.y, message.src, image);
    }
  });
})();

const UPLOAD_IMAGE_MENU_ID = 'filehub-upload-image';

async function blobToDataUrl(blob) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:${blob.type || 'image/png'};base64,${btoa(binary)}`;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'filehub:fetch-image' || !message.src) return;
  (async () => {
    try {
      const res = await fetch(message.src);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (!blob.size) throw new Error('空文件');
      sendResponse({ ok: true, dataUrl: await blobToDataUrl(blob) });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error && error.message ? String(error.message) : '图片读取失败',
      });
    }
  })();
  return true;
});

function ensureContextMenu() {
  chrome.contextMenus.create(
    {
      id: UPLOAD_IMAGE_MENU_ID,
      title: '上传图片到 FileHub 文件空间',
      contexts: ['image'],
    },
    () => void chrome.runtime.lastError
  );
}

chrome.runtime.onInstalled.addListener(ensureContextMenu);
chrome.runtime.onStartup.addListener(ensureContextMenu);
ensureContextMenu();

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'filehub:toggle-modal' });
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
    } catch (error) {
      console.warn('[FileHub] 无法在当前页面注入模态框：', error);
    }
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== UPLOAD_IMAGE_MENU_ID || !tab || !tab.id) return;
  const src = info.srcUrl;
  if (!src) return;

  const message = { type: 'filehub:open-drop', src };
  try {
    await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
      await chrome.tabs.sendMessage(tab.id, message);
    } catch (error) {
      console.warn('[FileHub] 无法打开图片上传容器：', error);
    }
  }
});

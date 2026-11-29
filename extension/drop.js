const API_BASE = 'http://localhost:8080';
const SESSION_KEY = 'finder_auth_session_v1';

const $ = (id) => document.getElementById(id);

const state = {
  token: null,
  folders: [],
  selectedId: null,
  expanded: new Set(),
};

const prefill = {
  loading: false,
  error: '',
  file: null,
  url: null,
};

const hintHTML = $('dropbox').innerHTML;

const post = (type, data = {}) => {
  window.parent.postMessage({ type, ...data }, '*');
};

function readToken() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && parsed.token ? parsed.token : null;
  } catch {
    return null;
  }
}

// ---------- 目录树 ----------
async function loadTree() {
  state.token = readToken();
  const tree = $('tree');

  if (!state.token) {
    renderAuth(tree);
    return;
  }

  tree.textContent = '加载中…';
  try {
    const res = await fetch(`${API_BASE}/api/v1/files/tree`, {
      headers: { Authorization: `Bearer ${state.token}` },
    });
    if (!res.ok) throw new Error(res.status === 401 ? '登录已失效，请重新登录' : `目录加载失败 (${res.status})`);
    const json = await res.json();
    state.folders = Array.isArray(json && json.data) ? json.data : [];
    state.selectedId = null;
    state.expanded = new Set();
    renderTree();
  } catch (error) {
    tree.textContent = '';
    const tip = document.createElement('div');
    tip.className = 'tree-empty';
    tip.textContent = error instanceof Error ? error.message : '目录加载失败';
    tree.appendChild(tip);
  }
}

function renderAuth(container) {
  container.textContent = '';
  const box = document.createElement('div');
  box.className = 'auth';
  box.innerHTML = '未检测到登录状态。<br />请先打开 FileHub 登录。';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = '打开 FileHub 登录';
  openBtn.addEventListener('click', () => post('filehub-drop:open-app'));

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.textContent = '已登录，重新加载';
  retryBtn.style.marginTop = '6px';
  retryBtn.style.background = 'rgba(0, 122, 255, 0.14)';
  retryBtn.style.color = '#007aff';
  retryBtn.addEventListener('click', loadTree);

  box.append(openBtn, retryBtn);
  container.appendChild(box);
}

function groupByParent() {
  const map = new Map();
  state.folders.forEach((folder) => {
    const parent = folder.parentId || null;
    if (!map.has(parent)) map.set(parent, []);
    map.get(parent).push(folder);
  });
  return map;
}

function chevronSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '3');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M9 6l6 6-6 6');
  svg.appendChild(path);
  return svg;
}

function folderSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z');
  svg.appendChild(path);
  return svg;
}

function createRow(id, name, depth, hasChildren) {
  const row = document.createElement('div');
  row.className = 'tree-row' + (state.selectedId === id ? ' selected' : '');
  row.style.paddingLeft = `${4 + depth * 12}px`;

  const expanded = id !== null && state.expanded.has(id);
  const chevron = document.createElement('button');
  chevron.type = 'button';
  chevron.className = 'chevron' + (hasChildren ? '' : ' hidden') + (expanded ? ' open' : '');
  chevron.appendChild(chevronSvg());
  chevron.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!id) return;
    if (state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    renderTree();
  });

  const nameBtn = document.createElement('button');
  nameBtn.type = 'button';
  nameBtn.className = 'tree-name';
  nameBtn.appendChild(folderSvg());
  const label = document.createElement('span');
  label.textContent = name;
  nameBtn.appendChild(label);
  nameBtn.addEventListener('click', () => {
    state.selectedId = id;
    renderTree();
  });

  row.append(chevron, nameBtn);
  return row;
}

function buildChildren(parentId, depth, grouped) {
  const fragment = document.createDocumentFragment();
  const children = grouped.get(parentId) || [];
  children.forEach((folder) => {
    const grandChildren = grouped.get(folder.id) || [];
    fragment.appendChild(createRow(folder.id, folder.name, depth, grandChildren.length > 0));
    if (state.expanded.has(folder.id) && grandChildren.length > 0) {
      fragment.appendChild(buildChildren(folder.id, depth + 1, grouped));
    }
  });
  return fragment;
}

function renderTree() {
  const tree = $('tree');
  tree.textContent = '';
  const grouped = groupByParent();
  tree.appendChild(createRow(null, '根目录', 0, (grouped.get(null) || []).length > 0));
  tree.appendChild(buildChildren(null, 1, grouped));
}

// ---------- 预览 ----------
function clearPrefill() {
  if (prefill.url) URL.revokeObjectURL(prefill.url);
  prefill.loading = false;
  prefill.error = '';
  prefill.file = null;
  prefill.url = null;
  renderDropbox();
}

function renderDropbox() {
  const box = $('dropbox');
  box.textContent = '';

  if (prefill.loading) {
    const tip = document.createElement('p');
    tip.className = 'drop-sub';
    tip.textContent = '正在读取图片…';
    box.appendChild(tip);
    return;
  }

  if (prefill.file && prefill.url) {
    const img = document.createElement('img');
    img.className = 'preview-img';
    img.src = prefill.url;
    img.alt = '';

    const name = document.createElement('p');
    name.className = 'drop-title';
    name.textContent = prefill.file.name;

    const actions = document.createElement('div');
    actions.className = 'preview-actions';

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'pill primary';
    uploadBtn.textContent = '上传到选中目录';
    uploadBtn.addEventListener('click', () => {
      const file = prefill.file;
      clearPrefill();
      handleFiles([file]);
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'pill';
    removeBtn.textContent = '移除';
    removeBtn.addEventListener('click', clearPrefill);

    actions.append(uploadBtn, removeBtn);
    box.append(img, name, actions);
    return;
  }

  if (prefill.error) {
    const tip = document.createElement('p');
    tip.className = 'drop-sub';
    tip.textContent = prefill.error;
    box.appendChild(tip);
    return;
  }

  box.innerHTML = hintHTML;
}

function mimeExtension(type) {
  const sub = (type.split('/')[1] || 'png').toLowerCase();
  if (sub === 'jpeg') return 'jpg';
  if (sub === 'svg+xml') return 'svg';
  return sub.replace(/[^a-z0-9]/g, '') || 'png';
}

async function loadImageBlob(target) {
  try {
    const res = await fetch(target);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) {
        if (/^image\//i.test(blob.type)) return blob;
        return new Blob([blob], { type: 'image/png' });
      }
    }
  } catch {
    // 继续走后台兜底
  }

  try {
    const response = await chrome.runtime.sendMessage({ type: 'filehub:fetch-image', src: target });
    if (response && response.ok && response.dataUrl) {
      const res = await fetch(response.dataUrl);
      const blob = await res.blob();
      if (blob.size > 0) return blob;
    }
  } catch {
    // ignore
  }

  return null;
}

async function applyPrefill(src, name, dataUrl) {
  prefill.loading = true;
  prefill.error = '';
  if (prefill.url) URL.revokeObjectURL(prefill.url);
  prefill.file = null;
  prefill.url = null;
  renderDropbox();

  try {
    const target = dataUrl || src;
    const blob = await loadImageBlob(target);
    if (!blob) throw new Error('无法读取图片数据');

    const base = name && name.includes('.') ? name : `${name || 'image'}.${mimeExtension(blob.type)}`;
    prefill.file = new File([blob], base, { type: blob.type || 'image/png' });
    prefill.url = URL.createObjectURL(blob);
  } catch {
    prefill.error = '无法读取该图片，请尝试直接拖入';
  } finally {
    prefill.loading = false;
    renderDropbox();
  }
}

// ---------- 上传 ----------
function pushStatus(name, status) {
  const list = $('status');
  const item = document.createElement('li');
  item.className = status;

  const nameEl = document.createElement('span');
  nameEl.className = 'name';
  nameEl.textContent = name;

  const stateEl = document.createElement('span');
  stateEl.className = 'state';
  if (status === 'pending') {
    const spinner = document.createElement('span');
    spinner.className = 'spin';
    stateEl.appendChild(spinner);
  } else if (status === 'ok') {
    stateEl.textContent = '完成';
  } else {
    stateEl.textContent = '失败';
  }

  item.append(nameEl, stateEl);
  list.appendChild(item);
  list.scrollTop = list.scrollHeight;
  return item;
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) => /^image\//i.test(file.type));
  if (!files.length) {
    pushStatus('仅支持图片文件', 'error');
    return;
  }
  if (!state.token) {
    pushStatus('请先登录 FileHub', 'error');
    return;
  }

  post('filehub-drop:dropped');

  for (const file of files) {
    const row = pushStatus(file.name, 'pending');
    const body = new FormData();
    body.append('files', file);
    if (state.selectedId) body.append('parentId', state.selectedId);

    try {
      const res = await fetch(`${API_BASE}/api/v1/files/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${state.token}` },
        body,
      });
      if (!res.ok) {
        throw new Error((await res.text()) || `上传失败 (${res.status})`);
      }
      row.classList.remove('pending');
      row.classList.add('ok');
      row.querySelector('.state').textContent = '完成';
    } catch (error) {
      row.classList.remove('pending');
      row.classList.add('error');
      row.querySelector('.state').textContent = '失败';
      row.title = error instanceof Error ? error.message : '上传失败';
    }
  }
}

// ---------- 交互 ----------
function bindEvents() {
  const dropbox = $('dropbox');

  ['dragenter', 'dragover'].forEach((type) => {
    dropbox.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
      dropbox.classList.add('active');
    });
  });

  ['dragleave', 'dragend'].forEach((type) => {
    dropbox.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
      dropbox.classList.remove('active');
    });
  });

  dropbox.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    dropbox.classList.remove('active');
    post('filehub-drop:dropped');
    const files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) {
      handleFiles(files);
      return;
    }
    if (prefill.file) {
      const file = prefill.file;
      clearPrefill();
      handleFiles([file]);
    }
  });

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => event.preventDefault());

  $('header').addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return;
    event.preventDefault();
    post('filehub-drop:move-start', { x: event.clientX, y: event.clientY });
  });

  $('minimize').addEventListener('click', () => {
    post('filehub-drop:minimize');
  });

  $('close').addEventListener('click', () => post('filehub-drop:close'));

  window.addEventListener('storage', (event) => {
    if (event.key === SESSION_KEY) loadTree();
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    const data = event.data || {};
    if (data.type === 'filehub-drop:prefill') {
      applyPrefill(data.src, data.name, data.dataUrl);
    } else if (data.type === 'filehub-drop:expand') {
      document.body.classList.remove('minimized');
    }
  });
}

bindEvents();
loadTree();
post('filehub-drop:ready');

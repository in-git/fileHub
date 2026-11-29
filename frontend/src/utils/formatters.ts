import type { FileNode, FilePreviewCapability } from '@/src/types/fileSystem';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export function formatFinderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (isToday) {
    return `今天 ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `昨天 ${time}`;
  }

  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(
    date.getDate()
  ).padStart(2, '0')} ${time}`;
}

export function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx <= 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

export function inferMimeType(fileName: string): string {
  const ext = getExtension(fileName);
  const map: Record<string, string> = {
    md: 'text/markdown',
    txt: 'text/plain',
    log: 'text/plain',
    json: 'application/json',
    ts: 'text/typescript',
    tsx: 'text/typescript-jsx',
    js: 'text/javascript',
    jsx: 'text/javascript-jsx',
    css: 'text/css',
    html: 'text/html',
    htm: 'text/html',
    xml: 'application/xml',
    yaml: 'text/yaml',
    yml: 'text/yaml',
    py: 'text/x-python',
    sql: 'application/sql',
    sh: 'application/x-sh',
    csv: 'text/csv',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    pdf: 'application/pdf',
    zip: 'application/zip',
  };
  return map[ext] || 'application/octet-stream';
}

export function getPreviewCapability(node: FileNode): FilePreviewCapability {
  if (node.kind === 'folder') return 'binary';
  const ext = (node.extension || getExtension(node.name)).toLowerCase();
  const mime = (node.mimeType || '').toLowerCase();

  if (ext === 'md' || ext === 'markdown' || mime === 'text/markdown') return 'markdown';
  if (ext === 'json' || mime === 'application/json') return 'json';
  if (ext === 'csv' || mime === 'text/csv') return 'csv';
  if (ext === 'html' || ext === 'htm' || mime === 'text/html') return 'html';
  if (
    ['ts', 'tsx', 'js', 'jsx', 'css', 'py', 'sql', 'sh', 'yaml', 'yml', 'xml', 'svg'].includes(ext)
  ) {
    return 'code';
  }
  if (['txt', 'log', 'env', 'gitignore', 'conf', 'ini'].includes(ext) || mime.startsWith('text/')) {
    return 'text';
  }
  if (
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'].includes(ext) ||
    mime.startsWith('image/')
  ) {
    return 'image';
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) {
    return 'audio';
  }
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return 'video';
  }
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext) || mime === 'application/zip') {
    return 'archive';
  }
  return 'binary';
}

export function getHumanKindLabel(node: FileNode): string {
  if (node.kind === 'folder') return '文件夹';
  const ext = (node.extension || getExtension(node.name)).toLowerCase();
  const labels: Record<string, string> = {
    md: 'Markdown 文稿',
    txt: '纯文本文档',
    json: 'JSON 数据',
    ts: 'TypeScript 源码',
    tsx: 'React TSX 组件',
    js: 'JavaScript 脚本',
    css: 'CSS 样式表',
    html: 'HTML 网页',
    csv: 'CSV 电子表格',
    jpg: 'JPEG 图像',
    jpeg: 'JPEG 图像',
    png: 'PNG 图像',
    webp: 'WebP 图像',
    svg: 'SVG 矢量图',
    wav: 'WAV 音频',
    mp3: 'MP3 音频',
    mp4: 'MPEG-4 视频',
    pdf: 'PDF 文稿',
    zip: 'ZIP 归档',
  };
  return labels[ext] || (ext ? `${ext.toUpperCase()} 文件` : '文稿');
}

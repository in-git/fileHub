/**
 * HTML5 拖放只能从 dataTransfer.files 拿到扁平 File 列表，拖入文件夹时会丢失目录结构
 * （甚至只得到一个 0 字节的同名文件）。这里通过 webkitGetAsEntry 递归还原目录树。
 */

export interface DroppedFile {
  file: File;
  /** 相对于拖入根的目录路径，用 '/' 分隔；根目录下的文件为空字符串 */
  relativePath: string;
}

interface EntryReaderLike {
  readEntries(
    success: (entries: FileSystemEntryLike[]) => void,
    error?: (error: DOMException) => void
  ): void;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file(success: (file: File) => void, error?: (error: DOMException) => void): void;
  createReader(): EntryReaderLike;
}

interface DataTransferItemLike {
  kind: string;
  getAsFile(): File | null;
  webkitGetAsEntry?: () => FileSystemEntryLike | null;
}

function getEntry(item: DataTransferItemLike): FileSystemEntryLike | null {
  try {
    return item.webkitGetAsEntry?.() ?? null;
  } catch {
    return null;
  }
}

async function readEntry(
  entry: FileSystemEntryLike,
  parentPath: string,
  output: DroppedFile[]
): Promise<void> {
  if (entry.isFile) {
    await new Promise<void>((resolve) => {
      entry.file(
        (file) => {
          output.push({ file, relativePath: parentPath });
          resolve();
        },
        () => resolve()
      );
    });
    return;
  }

  if (!entry.isDirectory) return;

  const dirPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  await new Promise<void>((resolve) => {
    const reader = entry.createReader();
    const readBatch = () => {
      reader.readEntries(
        (children) => {
          if (children.length === 0) {
            resolve();
            return;
          }
          void (async () => {
            try {
              for (const child of children) {
                await readEntry(child, dirPath, output);
              }
              readBatch();
            } catch {
              resolve();
            }
          })();
        },
        () => resolve()
      );
    };
    readBatch();
  });
}

/** 读取拖入的文件与文件夹，失败时回退到扁平的 dataTransfer.files */
export async function readDropEntries(dataTransfer: DataTransfer): Promise<DroppedFile[]> {
  const items = Array.from(dataTransfer.items ?? []) as unknown as DataTransferItemLike[];
  const entries = items
    .filter((item) => item.kind === 'file')
    .map(getEntry)
    .filter((entry): entry is FileSystemEntryLike => entry !== null);

  if (entries.length > 0) {
    const output: DroppedFile[] = [];
    for (const entry of entries) {
      await readEntry(entry, '', output);
    }
    if (output.length > 0) return output;
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    file,
    relativePath: '',
  }));
}

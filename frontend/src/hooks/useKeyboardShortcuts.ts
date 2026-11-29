import * as React from 'react';
import type { FileManagerController } from '@/src/hooks/useFileManager';

export function useKeyboardShortcuts(fm: FileManagerController) {
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const hasOpenModal =
        fm.dialogs.previewNode !== null ||
        fm.dialogs.newFolderOpen ||
        fm.dialogs.newFileOpen ||
        fm.dialogs.renameNode !== null ||
        fm.dialogs.transferModal !== null ||
        fm.dialogs.infoNode !== null ||
        fm.dialogs.backendSettingsOpen ||
        fm.dialogs.confirmEmptyTrash ||
        fm.dialogs.confirmPermanentDelete !== null;

      if (isInputFocused || hasOpenModal) return;

      const meta = e.metaKey || e.ctrlKey;

      if (e.code === 'Space' && fm.selectedNodes.length > 0) {
        e.preventDefault();
        fm.openQuickLookSelected();
        return;
      }

      if (meta && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        fm.selectAll();
        return;
      }

      if (meta && e.key.toLowerCase() === 'c' && fm.selectedNodes.length > 0) {
        e.preventDefault();
        fm.copyToClipboard(fm.selectedNodes);
        return;
      }

      if (meta && e.key.toLowerCase() === 'x' && fm.selectedNodes.length > 0) {
        e.preventDefault();
        fm.cutToClipboard(fm.selectedNodes);
        return;
      }

      if (meta && e.key.toLowerCase() === 'v' && fm.clipboard) {
        e.preventDefault();
        fm.pasteFromClipboard();
        return;
      }

      if ((e.key === 'F2' || e.key === 'Enter') && fm.selectedNodes.length === 1) {
        e.preventDefault();
        if (e.key === 'Enter' && fm.selectedNodes[0].kind === 'folder') {
          fm.openNode(fm.selectedNodes[0]);
        } else {
          fm.setDialogs((d) => ({ ...d, renameNode: fm.selectedNodes[0] }));
        }
        return;
      }

      if ((e.key === 'Backspace' || e.key === 'Delete') && fm.selectedNodes.length > 0) {
        e.preventDefault();
        if (fm.currentLocation.special === 'trash') {
          fm.setDialogs((d) => ({ ...d, confirmPermanentDelete: fm.selectedNodes }));
        } else {
          fm.moveToTrash(fm.selectedNodes);
        }
        return;
      }

      if (e.key === 'Escape') {
        fm.clearSelection();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [fm]);
}

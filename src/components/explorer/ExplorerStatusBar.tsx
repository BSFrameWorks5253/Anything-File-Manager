import React from 'react';
import { FsItem } from '../../types';
import { isVideoExtension, isPhotoExtension, formatBytes } from '../../utils';

interface ExplorerStatusBarProps {
  totalShown: number;
  allItems: FsItem[];
  selectedPath: string | null;
  selectedCount?: number;
  selectedSize?: number;
}

export const ExplorerStatusBar: React.FC<ExplorerStatusBarProps> = ({
  totalShown,
  allItems,
  selectedPath,
  selectedCount = 0,
  selectedSize = 0
}) => {
  const videoCount = allItems.filter(i => isVideoExtension(i.ext)).length;
  const photoCount = allItems.filter(i => isPhotoExtension(i.ext)).length;

  return (
    <footer className="flex items-center justify-between px-4 py-1.5 rounded-2xl afm-dock text-[11px] text-[var(--mac-text-muted)] select-none transition-colors duration-200">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--mac-text-primary)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--mac-accent)] shadow-[0_0_6px_var(--mac-accent)]" />
          {totalShown} items
        </span>

        {videoCount > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 font-medium text-[10.5px]">
            {videoCount} video{videoCount > 1 ? 's' : ''}
          </span>
        )}
        {photoCount > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 font-medium text-[10.5px]">
            {photoCount} photo{photoCount > 1 ? 's' : ''}
          </span>
        )}

        {selectedCount > 0 && (
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--mac-accent)]/15 border border-[var(--mac-accent)]/30 text-[var(--mac-accent)] font-semibold text-[10.5px]">
            {selectedCount} selected
            {selectedSize > 0 ? ` · ${formatBytes(selectedSize)}` : ''}
          </span>
        )}
      </div>

      {selectedPath && (
        <span className="truncate max-w-xl text-[var(--mac-text-muted)] font-mono text-[10.5px] pl-3">
          {selectedPath}
        </span>
      )}
    </footer>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { FsItem } from '../../types';
import { ThumbnailCard } from './ThumbnailCard';
import { mediaService } from '../../services';
import { isPhotoExtension, isRawExtension } from '../../utils';

interface ExplorerGridProps {
  items: FsItem[];
  selectedPath: string | null;
  selectedPaths?: Set<string>;
  cutPaths?: Set<string>;
  renamingPath?: string | null;
  colorTags?: Record<string, string>;
  density?: 'compact' | 'normal' | 'broad';
  isHoverPreviewEnabled?: boolean;
  onSelectItem: (item: FsItem, e?: React.MouseEvent) => void;
  onOpenItem: (item: FsItem) => void;
  onQuickLook?: (item: FsItem) => void;
  onContextMenu?: (e: React.MouseEvent, item: FsItem | null) => void;
  onCommitRename?: (item: FsItem, newName: string) => void;
  onCancelRename?: () => void;
  onClearSelection?: () => void;
  onSelectMultiple?: (paths: string[]) => void;
  onDropItems?: (targetDir: string, items: string[], op: 'copy' | 'move') => void;
  onSpringOpenFolder?: (targetDir: string) => void;
  onHoverStart?: (item: FsItem, rect: DOMRect) => void;
  onHoverEnd?: () => void;
}

function getColumnCount(width: number, density: 'compact' | 'normal' | 'broad'): number {
  if (density === 'compact') {
    if (width >= 1280) return 10;
    if (width >= 1024) return 8;
    if (width >= 768) return 6;
    if (width >= 640) return 4;
    return 3;
  }
  if (density === 'broad') {
    if (width >= 1280) return 5;
    if (width >= 1024) return 4;
    if (width >= 768) return 3;
    return 2;
  }
  if (width >= 1536) return 8;
  if (width >= 1280) return 6;
  if (width >= 1024) return 5;
  if (width >= 768) return 4;
  if (width >= 640) return 3;
  return 2;
}

export const ExplorerGrid: React.FC<ExplorerGridProps> = ({
  items,
  selectedPath,
  selectedPaths,
  cutPaths,
  renamingPath,
  colorTags = {},
  density = 'normal',
  isHoverPreviewEnabled = true,
  onSelectItem,
  onOpenItem,
  onContextMenu,
  onCommitRename,
  onCancelRename,
  onClearSelection,
  onSelectMultiple,
  onDropItems,
  onSpringOpenFolder,
  onHoverStart,
  onHoverEnd
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1024);
  const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});
  const requestedPathsRef = useRef<Set<string>>(new Set());
  const isDragging = useRef(false);

  useEffect(() => {
    requestedPathsRef.current.clear();
  }, [items]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => setContainerWidth(el.clientWidth || 1024);
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columnsCount = useMemo(() => getColumnCount(containerWidth, density), [containerWidth, density]);
  const rowCount = Math.ceil(items.length / columnsCount);
  const estimatedRowHeight = density === 'compact' ? 148 : density === 'broad' ? 236 : 182;
  const paddingPx = density === 'compact' ? 12 : density === 'broad' ? 24 : 16;
  const gapPx = density === 'compact' ? 12 : density === 'broad' ? 24 : 16;

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => containerRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: 4,
  });

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.target !== containerRef.current || e.button !== 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    const startX = e.clientX - rect.left + containerRef.current.scrollLeft;
    const startY = e.clientY - rect.top + containerRef.current.scrollTop;

    isDragging.current = true;
    setDragBox({ x1: startX, y1: startY, x2: startX, y2: startY });
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      onClearSelection?.();
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const currentX = e.clientX - rect.left + containerRef.current.scrollLeft;
    const currentY = e.clientY - rect.top + containerRef.current.scrollTop;

    setDragBox(prev => (prev ? { ...prev, x2: currentX, y2: currentY } : null));

    if (dragBox && onSelectMultiple) {
      const boxX1 = Math.min(dragBox.x1, currentX);
      const boxX2 = Math.max(dragBox.x1, currentX);
      const boxY1 = Math.min(dragBox.y1, currentY);
      const boxY2 = Math.max(dragBox.y1, currentY);

      if (Math.abs(currentX - dragBox.x1) > 3 || Math.abs(currentY - dragBox.y1) > 3) {
        const cardEls = containerRef.current.querySelectorAll<HTMLElement>('[data-item-path]');
        const matched: string[] = [];
        cardEls.forEach(el => {
          const elRect = el.getBoundingClientRect();
          const cLeft = elRect.left - rect.left + containerRef.current!.scrollLeft;
          const cTop = elRect.top - rect.top + containerRef.current!.scrollTop;
          const cRight = cLeft + elRect.width;
          const cBottom = cTop + elRect.height;

          if (boxX1 <= cRight && boxX2 >= cLeft && boxY1 <= cBottom && boxY2 >= cTop) {
            const p = el.getAttribute('data-item-path');
            if (p) matched.push(p);
          }
        });
        onSelectMultiple(matched);
      }
    }
  };

  const handleMouseUp = () => {
    if (isDragging.current) {
      isDragging.current = false;
      setDragBox(null);
    }
  };

  const virtualRows = rowVirtualizer.getVirtualItems();
  const visibleRangeKey =
    virtualRows.length > 0
      ? `${virtualRows[0].index}-${virtualRows[virtualRows.length - 1].index}`
      : '';

  useEffect(() => {
    const unsub = mediaService.onThumbReady(({ filePath, thumbPath }) => {
      const url = mediaService.toLocalResourceUrl(thumbPath);
      setThumbMap(prev => (prev[filePath] === url ? prev : { ...prev, [filePath]: url }));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!visibleRangeKey || virtualRows.length === 0) return;
    const timer = setTimeout(() => {
      const visiblePaths: string[] = [];
      for (const vr of virtualRows) {
        const startIdx = vr.index * columnsCount;
        const slice = items.slice(startIdx, startIdx + columnsCount);
        for (const it of slice) {
          const ext = it.ext.toLowerCase();
          const needsThumb =
            isPhotoExtension(ext) ||
            isRawExtension(ext) ||
            ext === 'psd' ||
            ext === 'psb' ||
            ext === 'exe' ||
            ext === 'lnk' ||
            ext === 'url' ||
            ext === 'ico';
          if (!it.isDir && needsThumb && !requestedPathsRef.current.has(it.fullPath)) {
            requestedPathsRef.current.add(it.fullPath);
            visiblePaths.push(it.fullPath);
          }
        }
      }
      if (visiblePaths.length > 0) {
        mediaService.requestThumbnailsBatch(visiblePaths).catch(() => {});
      }
    }, 80);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRangeKey, columnsCount, items]);

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={e => {
        if (e.target === containerRef.current) {
          e.preventDefault();
          onContextMenu?.(e, null);
        }
      }}
      className="relative w-full h-full overflow-y-auto select-none"
    >
      {dragBox && (
        <div
          style={{
            left: `${Math.min(dragBox.x1, dragBox.x2)}px`,
            top: `${Math.min(dragBox.y1, dragBox.y2)}px`,
            width: `${Math.abs(dragBox.x2 - dragBox.x1)}px`,
            height: `${Math.abs(dragBox.y2 - dragBox.y1)}px`
          }}
          className="absolute z-30 pointer-events-none bg-[var(--mac-accent)]/20 border border-[var(--mac-accent)] rounded"
        />
      )}

      <div
        style={{
          height: `${rowVirtualizer.getTotalSize() + paddingPx * 2}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualRows.map(virtualRow => {
          const startIdx = virtualRow.index * columnsCount;
          const rowItems = items.slice(startIdx, startIdx + columnsCount);

          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start + paddingPx}px)`,
                display: 'grid',
                gridTemplateColumns: `repeat(${columnsCount}, minmax(0, 1fr))`,
                gap: `${gapPx}px`,
                paddingLeft: `${paddingPx}px`,
                paddingRight: `${paddingPx}px`,
                paddingBottom: `${gapPx}px`,
                justifyItems: 'center',
                alignItems: 'start',
              }}
            >
              {rowItems.map(item => {
                const isSelected = selectedPaths ? selectedPaths.has(item.fullPath) : selectedPath === item.fullPath;
                const isCut = cutPaths ? cutPaths.has(item.fullPath) : false;
                const isRenaming = renamingPath === item.fullPath;
                const tag = colorTags[item.fullPath] || null;

                return (
                  <ThumbnailCard
                    key={item.fullPath}
                    item={item}
                    density={density}
                    isSelected={isSelected}
                    selectedPaths={selectedPaths}
                    isCut={isCut}
                    isRenaming={isRenaming}
                    colorTag={tag}
                    isHoverPreviewEnabled={isHoverPreviewEnabled}
                    preloadedThumb={thumbMap[item.fullPath]}
                    onClick={e => onSelectItem(item, e)}
                    onOpen={() => onOpenItem(item)}
                    onContextMenu={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectItem(item, e);
                      onContextMenu?.(e, item);
                    }}
                    onCommitRename={newName => onCommitRename?.(item, newName)}
                    onCancelRename={onCancelRename}
                    onDropItems={onDropItems}
                    onSpringOpen={onSpringOpenFolder}
                    onHoverStart={onHoverStart}
                    onHoverEnd={onHoverEnd}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};

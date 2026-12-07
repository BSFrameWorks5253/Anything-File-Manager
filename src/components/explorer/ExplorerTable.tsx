import React, { useState, useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Film,
  Image as ImageIcon,
  Eye,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { FsItem, SortField, SortOrder } from '../../types';
import {
  isPhotoExtension,
  isVideoExtension,
  isRawExtension,
  formatBytes,
  formatDate,
  formatTimelapse
} from '../../utils';
import { mediaService, thumbnailService } from '../../services';
import { MacFolderIcon, MacDocumentIcon } from '../common/MacIcons';
import { classifyFolder } from '../../utils/afmTaxonomy';
import { useMarqueeSelection } from '../../hooks/useMarqueeSelection';

interface ExplorerTableProps {
  items: FsItem[];
  selectedPath: string | null;
  selectedPaths?: Set<string>;
  cutPaths?: Set<string>;
  renamingPath?: string | null;
  colorTags?: Record<string, string>;
  isHoverPreviewEnabled?: boolean;
  onSelectItem: (item: FsItem, e?: React.MouseEvent) => void;
  onOpenItem: (item: FsItem) => void;
  onQuickLook?: (item: FsItem) => void;
  onContextMenu?: (e: React.MouseEvent, item: FsItem | null) => void;
  onCommitRename?: (item: FsItem, newName: string) => void;
  onCancelRename?: () => void;
  onDropItems?: (targetDir: string, items: string[], op: 'copy' | 'move') => void;
  onSpringOpenFolder?: (targetDir: string) => void;
  onHoverStart?: (item: FsItem, rect: DOMRect) => void;
  onHoverEnd?: () => void;
  sortField?: SortField;
  sortOrder?: SortOrder;
  onSetSort?: (field: SortField) => void;
  onClearSelection?: () => void;
  onSelectMultiple?: (paths: string[]) => void;
}

function getItemKind(item: FsItem): string {
  if (item.isDir) return 'Folder';
  const ext = item.ext.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'JPEG image';
  if (ext === 'png') return 'PNG image';
  if (ext === 'gif') return 'GIF image';
  if (ext === 'webp') return 'WebP image';
  if (ext === 'svg') return 'SVG image';
  if (ext === 'mp4') return 'MP4 video';
  if (ext === 'mov') return 'QuickTime movie';
  if (ext === 'avi') return 'AVI video';
  if (ext === 'mkv') return 'Matroska video';
  if (ext === 'pdf') return 'PDF document';
  if (ext === 'zip' || ext === 'rar' || ext === '7z') return 'Archive';
  if (ext === 'exe' || ext === 'msi') return 'Application';
  if (ext === 'txt') return 'Plain text document';
  if (ext === 'md') return 'Markdown document';
  if (ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx' || ext === 'json') return 'Source code';
  return ext ? `${ext.toUpperCase()} document` : 'Document';
}

function VideoDurationBadge({ item }: { item: FsItem }) {
  const cached = thumbnailService.getCached(item.fullPath);
  const [duration, setDuration] = useState<number>(cached?.duration || 0);

  useEffect(() => {
    if (!isVideoExtension(item.ext)) return;
    const c = thumbnailService.getCached(item.fullPath);
    if (c && c.duration > 0) {
      setDuration(c.duration);
      return;
    }
    let isCurrent = true;
    // Fast 0.1ms duration lookup from container atom without generating video frames
    mediaService.getVideoDuration(item.fullPath).then(dur => {
      if (isCurrent && dur > 0) {
        setDuration(dur);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [item.fullPath, item.ext]);

  if (duration <= 0) return null;

  return (
    <span className="text-[11px] text-[var(--mac-text-muted)] font-mono ml-1.5 opacity-80">
      ({formatTimelapse(duration)})
    </span>
  );
}

export const ExplorerTable: React.FC<ExplorerTableProps> = ({
  items,
  selectedPath,
  selectedPaths,
  cutPaths,
  renamingPath,
  colorTags = {},
  isHoverPreviewEnabled = true,
  onSelectItem,
  onOpenItem,
  onQuickLook,
  onContextMenu,
  onCommitRename,
  onCancelRename,
  onDropItems,
  onSpringOpenFolder,
  onHoverStart,
  onHoverEnd,
  sortField,
  sortOrder,
  onSetSort,
  onClearSelection,
  onSelectMultiple
}) => {
  const [tableRenameVal, setTableRenameVal] = useState('');
  const [springHoverPath, setSpringHoverPath] = useState<string | null>(null);
  const tableRenameRef = useRef<HTMLInputElement>(null);
  const springTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const { dragBox, handleMouseDown } = useMarqueeSelection({
    containerRef: scrollContainerRef,
    onClearSelection,
    onSelectMultiple,
  });

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 34,
    overscan: 12,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom =
    virtualRows.length > 0
      ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
      : 0;

  useEffect(() => {
    if (renamingPath) {
      const target = items.find(i => i.fullPath === renamingPath);
      if (target) {
        setTableRenameVal(target.name);
        setTimeout(() => {
          if (tableRenameRef.current) {
            tableRenameRef.current.focus();
            const dotIdx = target.name.lastIndexOf('.');
            if (!target.isDir && dotIdx > 0) {
              tableRenameRef.current.setSelectionRange(0, dotIdx);
            } else {
              tableRenameRef.current.select();
            }
          }
        }, 50);
      }
    }
  }, [renamingPath, items]);

  // Authentic macOS Finder List View Column Widths (persisted)
  const [colWidths, setColWidths] = useState<{ name: number; date: number; size: number; kind: number }>(() => {
    try {
      const saved = localStorage.getItem('afm_table_col_widths');
      if (saved) return JSON.parse(saved);
    } catch {}
    return { name: 420, date: 190, size: 130, kind: 180 };
  });

  useEffect(() => {
    try {
      localStorage.setItem('afm_table_col_widths', JSON.stringify(colWidths));
    } catch {}
  }, [colWidths]);

  const resizingCol = useRef<string | null>(null);
  const startX = useRef<number>(0);
  const startWidth = useRef<number>(0);

  const startColResize = (colKey: keyof typeof colWidths, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizingCol.current = colKey;
    startX.current = e.clientX;
    startWidth.current = colWidths[colKey];

    const onMouseMove = (ev: MouseEvent) => {
      if (!resizingCol.current) return;
      const delta = ev.clientX - startX.current;
      const key = resizingCol.current as keyof typeof colWidths;
      const minW = key === 'name' ? 200 : 90;
      const newWidth = Math.max(minW, startWidth.current + delta);
      setColWidths(prev => ({ ...prev, [key]: newWidth }));
    };

    const onMouseUp = () => {
      resizingCol.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const autoFitColumn = (colKey: keyof typeof colWidths) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const headerFont = '500 12px Inter, system-ui, -apple-system, sans-serif';
    const bodyFont = '400 12px Inter, system-ui, -apple-system, sans-serif';
    const monoFont = '400 11px ui-monospace, SFMono-Regular, Menlo, monospace';

    const measure = (text: string, font: string) => {
      if (!ctx) return text.length * 7.5;
      ctx.font = font;
      return ctx.measureText(text).width;
    };

    let maxW = 0;
    const sample = items.length > 2000 ? items.slice(0, 2000) : items;

    if (colKey === 'name') {
      maxW = measure('Name', headerFont) + 44;
      for (const it of sample) {
        const w = measure(it.name, bodyFont) + 76; // icon + tag dot + padding
        if (w > maxW) maxW = w;
      }
      maxW = Math.max(200, Math.min(900, Math.ceil(maxW)));
    } else if (colKey === 'date') {
      maxW = measure('Date Modified', headerFont) + 44;
      for (const it of sample) {
        const w = measure(formatDate(it.mtime), monoFont) + 32;
        if (w > maxW) maxW = w;
      }
      maxW = Math.max(120, Math.min(360, Math.ceil(maxW)));
    } else if (colKey === 'size') {
      maxW = measure('Size', headerFont) + 44;
      for (const it of sample) {
        const label = it.isDir ? '—' : formatBytes(it.size);
        const w = measure(label, monoFont) + 32;
        if (w > maxW) maxW = w;
      }
      maxW = Math.max(90, Math.min(260, Math.ceil(maxW)));
    } else if (colKey === 'kind') {
      maxW = measure('Kind', headerFont) + 44;
      for (const it of sample) {
        const w = measure(getItemKind(it), bodyFont) + 32;
        if (w > maxW) maxW = w;
      }
      maxW = Math.max(100, Math.min(360, Math.ceil(maxW)));
    }

    setColWidths(prev => ({ ...prev, [colKey]: maxW }));
  };

  return (
    <div
      ref={scrollContainerRef}
      onMouseDown={handleMouseDown}
      onContextMenu={e => {
        const targetEl = e.target as HTMLElement | null;
        if (!targetEl?.closest('[data-item-path]')) {
          onContextMenu?.(e, null);
        }
      }}
      className="relative w-full h-full overflow-auto select-none mac-content transition-colors duration-200"
    >
      {dragBox && (
        <div
          style={{
            left: `${Math.min(dragBox.x1, dragBox.x2)}px`,
            top: `${Math.min(dragBox.y1, dragBox.y2)}px`,
            width: `${Math.abs(dragBox.x2 - dragBox.x1)}px`,
            height: `${Math.abs(dragBox.y2 - dragBox.y1)}px`,
          }}
          className="absolute z-30 pointer-events-none bg-[var(--mac-accent)]/20 border border-[var(--mac-accent)] rounded"
        />
      )}
      <table
        style={{
          width: `${colWidths.name + colWidths.date + colWidths.size + colWidths.kind}px`,
        }}
        className="text-sm border-collapse table-fixed"
      >
        <colgroup>
          <col style={{ width: `${colWidths.name}px` }} />
          <col style={{ width: `${colWidths.date}px` }} />
          <col style={{ width: `${colWidths.size}px` }} />
          <col style={{ width: `${colWidths.kind}px` }} />
        </colgroup>
        <thead className="sticky top-0 z-10 backdrop-blur-md">
          <tr className="text-xs text-[var(--mac-text-muted)] border-b border-[var(--mac-border)] mac-header select-none">
            {/* 1. Name Column */}
            <th
              onClick={() => onSetSort?.('name')}
              className="relative text-left py-2 px-3 font-medium cursor-pointer hover:text-[var(--mac-text-primary)] select-none"
            >
              <span className="inline-flex items-center gap-1 truncate">
                <span>Name</span>
                {sortField === 'name' && (sortOrder === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
              </span>
              <div
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                  e.stopPropagation();
                  autoFitColumn('name');
                }}
                onMouseDown={e => startColResize('name', e)}
                className="group/resizer absolute right-0 top-0 w-3 h-full cursor-col-resize flex items-center justify-end z-20"
                title="Drag to resize or double-click to auto-fit Name"
              >
                <span className="w-px h-4 bg-[var(--mac-border)] group-hover/resizer:w-0.5 group-hover/resizer:h-full group-hover/resizer:bg-[#007AFF] transition-all" />
              </div>
            </th>

            {/* 2. Date Modified Column */}
            <th
              onClick={() => onSetSort?.('date')}
              className="relative text-left py-2 px-3 font-medium cursor-pointer hover:text-[var(--mac-text-primary)] select-none"
            >
              <span className="inline-flex items-center gap-1 truncate">
                <span>Date Modified</span>
                {sortField === 'date' && (sortOrder === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
              </span>
              <div
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                  e.stopPropagation();
                  autoFitColumn('date');
                }}
                onMouseDown={e => startColResize('date', e)}
                className="group/resizer absolute right-0 top-0 w-3 h-full cursor-col-resize flex items-center justify-end z-20"
                title="Drag to resize or double-click to auto-fit Date Modified"
              >
                <span className="w-px h-4 bg-[var(--mac-border)] group-hover/resizer:w-0.5 group-hover/resizer:h-full group-hover/resizer:bg-[#007AFF] transition-all" />
              </div>
            </th>

            {/* 3. Size Column */}
            <th
              onClick={() => onSetSort?.('size')}
              className="relative text-right py-2 px-3 font-medium cursor-pointer hover:text-[var(--mac-text-primary)] select-none"
            >
              <span className="inline-flex items-center justify-end gap-1 truncate">
                <span>Size</span>
                {sortField === 'size' && (sortOrder === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
              </span>
              <div
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                  e.stopPropagation();
                  autoFitColumn('size');
                }}
                onMouseDown={e => startColResize('size', e)}
                className="group/resizer absolute right-0 top-0 w-3 h-full cursor-col-resize flex items-center justify-end z-20"
                title="Drag to resize or double-click to auto-fit Size"
              >
                <span className="w-px h-4 bg-[var(--mac-border)] group-hover/resizer:w-0.5 group-hover/resizer:h-full group-hover/resizer:bg-[#007AFF] transition-all" />
              </div>
            </th>

            {/* 4. Kind Column */}
            <th
              onClick={() => onSetSort?.('ext')}
              className="relative text-left py-2 px-3 font-medium cursor-pointer hover:text-[var(--mac-text-primary)] select-none"
            >
              <span className="inline-flex items-center gap-1 truncate">
                <span>Kind</span>
                {sortField === 'ext' && (sortOrder === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
              </span>
              <div
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                  e.stopPropagation();
                  autoFitColumn('kind');
                }}
                onMouseDown={e => startColResize('kind', e)}
                className="group/resizer absolute right-0 top-0 w-3 h-full cursor-col-resize flex items-center justify-end z-20"
                title="Drag to resize or double-click to auto-fit Kind"
              >
                <span className="w-px h-4 bg-[var(--mac-border)] group-hover/resizer:w-0.5 group-hover/resizer:h-full group-hover/resizer:bg-[#007AFF] transition-all" />
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 && (
            <tr>
              <td colSpan={4} style={{ height: `${paddingTop}px`, padding: 0, border: 0 }} />
            </tr>
          )}
          {virtualRows.map(virtualRow => {
            const item = items[virtualRow.index];
            if (!item) return null;
            const isSelected = selectedPaths ? selectedPaths.has(item.fullPath) : selectedPath === item.fullPath;
            const isCut = cutPaths ? cutPaths.has(item.fullPath) : false;
            const isRenaming = renamingPath === item.fullPath;
            const tag = colorTags[item.fullPath] || null;
            const isRaw = isRawExtension(item.ext);
            const isPhoto = isPhotoExtension(item.ext);
            const isVideo = isVideoExtension(item.ext);
            const isSpringTarget = springHoverPath === item.fullPath;

            return (
              <tr
                key={item.fullPath}
                data-item-path={item.fullPath}
                draggable={!isRenaming}
                onDragStart={e => {
                  const paths = selectedPaths && selectedPaths.has(item.fullPath)
                    ? Array.from(selectedPaths)
                    : [item.fullPath];
                  e.dataTransfer.setData('text/plain', item.fullPath);
                  e.dataTransfer.setData('application/json', JSON.stringify(paths));
                  e.dataTransfer.effectAllowed = 'copyMove';
                }}
                onDragOver={e => {
                  if (!item.isDir) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move';
                  if (springHoverPath !== item.fullPath) {
                    setSpringHoverPath(item.fullPath);
                  }
                }}
                onDragLeave={e => {
                  if (!item.isDir) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (springHoverPath === item.fullPath) {
                    if (springTimerRef.current) {
                      clearTimeout(springTimerRef.current);
                      springTimerRef.current = null;
                    }
                    setSpringHoverPath(null);
                  }
                }}
                onDrop={async e => {
                  if (!item.isDir) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (springTimerRef.current) {
                    clearTimeout(springTimerRef.current);
                    springTimerRef.current = null;
                  }
                  setSpringHoverPath(null);

                  let droppedPaths: string[] = [];
                  const jsonStr = e.dataTransfer.getData('application/json');
                  if (jsonStr) {
                    try {
                      const p = JSON.parse(jsonStr);
                      if (Array.isArray(p)) droppedPaths = p;
                    } catch {}
                  }
                  if (droppedPaths.length === 0) {
                    const text = e.dataTransfer.getData('text/plain');
                    if (text) droppedPaths = [text];
                  }

                  droppedPaths = droppedPaths.filter(p => p !== item.fullPath);
                  if (droppedPaths.length > 0) {
                    const op = e.altKey ? 'copy' : 'move';
                    if (onDropItems) {
                      onDropItems(item.fullPath, droppedPaths, op);
                    } else {
                      await mediaService.clipboardPaste(item.fullPath, droppedPaths, op);
                    }
                  }
                }}
                onClick={e => onSelectItem(item, e)}
                onDoubleClick={() => onOpenItem(item)}
                onMouseEnter={e => {
                  if (isHoverPreviewEnabled && onHoverStart) {
                    onHoverStart(item, e.currentTarget.getBoundingClientRect());
                  }
                }}
                onMouseLeave={() => onHoverEnd?.()}
                onContextMenu={e => {
                  e.stopPropagation();
                  onSelectItem(item, e);
                  onContextMenu?.(e, item);
                }}
                className={`group cursor-pointer transition-colors border-b border-[var(--mac-border-subtle)] text-xs ${
                  isSpringTarget ? 'mac-spring-target' : ''
                } ${
                  isSelected
                    ? 'bg-[#007AFF] text-white font-medium shadow-xs'
                    : 'hover:bg-black/5 dark:hover:bg-white/[0.04] text-[var(--mac-text-primary)]'
                } ${item.isHidden && !isSelected ? 'opacity-50 hover:opacity-100' : ''} ${
                  isCut ? 'opacity-40 filter grayscale-[40%]' : ''
                }`}
              >
                {/* 1. Name */}
                <td className="py-1.5 px-3 truncate">
                  <div className="flex items-center gap-2 truncate">
                    {/* Color Tag Dot */}
                    {tag && (
                      <span
                        style={{ backgroundColor: tag }}
                        className="w-2.5 h-2.5 rounded-full shadow-xs ring-1 ring-white/30 flex-shrink-0"
                        title={`Tag: ${tag}`}
                      />
                    )}

                    {/* Icon */}
                    {item.isDir ? (
                      <MacFolderIcon size={18} className="flex-shrink-0" />
                    ) : isRaw ? (
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <ImageIcon className="w-4 h-4 text-rose-400" />
                        <span className="text-[8.5px] font-bold px-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 uppercase">
                          RAW
                        </span>
                      </div>
                    ) : isPhoto ? (
                      <ImageIcon className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                    ) : isVideo ? (
                      <Film className="w-4 h-4 text-purple-400 flex-shrink-0" />
                    ) : (
                      <MacDocumentIcon size={18} ext={item.ext} className="flex-shrink-0" />
                    )}

                    {/* Inline Rename or Name */}
                    {isRenaming ? (
                      <input
                        ref={tableRenameRef}
                        type="text"
                        value={tableRenameVal}
                        onChange={e => setTableRenameVal(e.target.value)}
                        onClick={e => e.stopPropagation()}
                        onDoubleClick={e => e.stopPropagation()}
                        onKeyDown={e => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            onCommitRename?.(item, tableRenameVal);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            onCancelRename?.();
                          }
                        }}
                        onBlur={() => onCommitRename?.(item, tableRenameVal)}
                        className="w-full text-xs bg-white dark:bg-[#1a1c29] text-neutral-900 dark:text-white border-2 border-[#007AFF] rounded px-1.5 py-0.5 outline-none shadow font-medium"
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="truncate" title={item.name}>
                          {item.name}
                        </span>
                        {item.isDir && (() => {
                          const afm = classifyFolder(item.name, item.fullPath);
                          if (afm.type === 'slot_item_a' || afm.type === 'slot_item_b') {
                            return (
                              <span className="px-1.5 py-0.2 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 font-bold text-[8.5px] uppercase tracking-wider flex-shrink-0">
                                SLOT {afm.slotTokens?.slotNo || ''}
                              </span>
                            );
                          }
                          if (afm.type === 'date_session') {
                            return (
                              <span className="px-1.5 py-0.2 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/30 font-bold text-[8.5px] uppercase tracking-wider flex-shrink-0">
                                SESSION
                              </span>
                            );
                          }
                          if (afm.type === 'master_safar') {
                            return (
                              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold text-[8.5px] uppercase tracking-wider flex-shrink-0">
                                SAFAR
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>
                    )}

                    {/* Subtle Quick Look Eye icon on hover */}
                    {onQuickLook && !isRenaming && (
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          onQuickLook(item);
                        }}
                        className={`ml-auto opacity-0 group-hover:opacity-100 p-0.5 rounded transition-opacity ${
                          isSelected ? 'text-white/80 hover:text-white' : 'text-gray-400 hover:text-[var(--mac-text-primary)]'
                        }`}
                        title="Quick Look (Space)"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>

                {/* 2. Date Modified */}
                <td
                  className={`py-1.5 px-3 truncate ${
                    isSelected ? 'text-white/90' : 'text-[var(--mac-text-secondary)]'
                  }`}
                >
                  {formatDate(item.mtime)}
                </td>

                {/* 3. Size (Folders: X items; Files: formatted size) */}
                <td
                  className={`py-1.5 px-3 text-right tabular-nums truncate ${
                    isSelected ? 'text-white/90' : 'text-[var(--mac-text-secondary)]'
                  }`}
                >
                  {item.isDir
                    ? (item.childCount !== undefined
                        ? `${item.childCount} ${item.childCount === 1 ? 'item' : 'items'}`
                        : '—')
                    : formatBytes(item.size)}
                </td>

                {/* 4. Kind */}
                <td
                  className={`py-1.5 px-3 truncate ${
                    isSelected ? 'text-white/90' : 'text-[var(--mac-text-secondary)]'
                  }`}
                >
                  <span>{getItemKind(item)}</span>
                  {isVideo && <VideoDurationBadge item={item} />}
                </td>
              </tr>
            );
          })}
          {paddingBottom > 0 && (
            <tr>
              <td colSpan={4} style={{ height: `${paddingBottom}px`, padding: 0, border: 0 }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

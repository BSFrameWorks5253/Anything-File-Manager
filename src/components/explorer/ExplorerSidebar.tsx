import React from 'react';
import {
  HardDrive,
  Home,
  Monitor,
  Download,
  Image as ImageIcon,
  Film,
  FileText,
  Clock,
  Sparkles,
  X,
  Compass,
  Zap,
  Trash2,
  Pin
} from 'lucide-react';
import { FsItem, QuickAccessItem, DriveInfo, FilterCategory } from '../../types';
import { mediaService } from '../../services';
import { formatBytes } from '../../utils';
import { MacFolderIcon } from '../common/MacIcons';

export const APPLE_TAGS = [
  { id: 'red', label: 'Red', color: '#EF4444' },
  { id: 'orange', label: 'Orange', color: '#F97316' },
  { id: 'yellow', label: 'Yellow', color: '#EAB308' },
  { id: 'green', label: 'Green', color: '#10B981' },
  { id: 'blue', label: 'Blue', color: '#3B82F6' },
  { id: 'purple', label: 'Purple', color: '#8B5CF6' },
  { id: 'gray', label: 'Gray', color: '#6B7280' }
];

interface ExplorerSidebarProps {
  quickAccess: QuickAccessItem[];
  drivesWithSpace: DriveInfo[];
  currentPath: string;
  subfolders?: FsItem[];
  filterCategory: FilterCategory;
  onSetFilterCategory: (cat: FilterCategory) => void;
  onSelectPath: (path: string) => void;
  width?: number;
  colorTags?: Record<string, string>;
  selectedTagColor?: string | null;
  onSelectTagColor?: (color: string | null) => void;
  smartFilter?: string | null;
  onSelectSmartFilter?: (filter: string | null) => void;
  onDropItems?: (targetDir: string, items: string[], op: 'copy' | 'move') => void;
}

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = ({
  quickAccess,
  drivesWithSpace,
  currentPath,
  filterCategory,
  onSetFilterCategory,
  onSelectPath,
  width = 250,
  colorTags = {},
  selectedTagColor = null,
  onSelectTagColor,
  smartFilter = null,
  onSelectSmartFilter,
  onDropItems
}) => {
  const [springHoverPath, setSpringHoverPath] = React.useState<string | null>(null);
  const springTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [customPins, setCustomPins] = React.useState<{ name: string; path: string }[]>(() => {
    try {
      const saved = localStorage.getItem('afm_custom_pins');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const saveCustomPins = (pins: { name: string; path: string }[]) => {
    setCustomPins(pins);
    try {
      localStorage.setItem('afm_custom_pins', JSON.stringify(pins));
    } catch {}
  };

  const normalizedCurrent = (currentPath || '').replace(/[/\\]+$/, '').toLowerCase();
  const isInQuickAccess = quickAccess.some(
    q => q.path.replace(/[/\\]+$/, '').toLowerCase() === normalizedCurrent
  );
  const isCustomPinned = customPins.some(
    p => p.path.replace(/[/\\]+$/, '').toLowerCase() === normalizedCurrent
  );

  const togglePinCurrent = () => {
    if (!currentPath || isInQuickAccess) return;
    if (isCustomPinned) {
      saveCustomPins(customPins.filter(p => p.path.replace(/[/\\]+$/, '').toLowerCase() !== normalizedCurrent));
    } else {
      const name = currentPath.split(/[/\\]/).filter(Boolean).pop() || currentPath;
      saveCustomPins([...customPins, { name, path: currentPath }]);
    }
  };

  const handleDragOverItem = (e: React.DragEvent, fullPath: string) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.altKey ? 'copy' : 'move';

    if (springHoverPath !== fullPath) {
      setSpringHoverPath(fullPath);
      if (springTimerRef.current) clearTimeout(springTimerRef.current);
      springTimerRef.current = setTimeout(() => {
        onSelectPath(fullPath);
        setSpringHoverPath(null);
      }, 500);
    }
  };

  const handleDragLeaveItem = (e: React.DragEvent, fullPath: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (springHoverPath === fullPath) {
      if (springTimerRef.current) {
        clearTimeout(springTimerRef.current);
        springTimerRef.current = null;
      }
      setSpringHoverPath(null);
    }
  };

  const handleDropOnItem = async (e: React.DragEvent, targetDir: string) => {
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
    droppedPaths = droppedPaths.filter(p => p !== targetDir);
    if (droppedPaths.length > 0) {
      const op = e.altKey ? 'copy' : 'move';
      if (onDropItems) {
        onDropItems(targetDir, droppedPaths, op);
      } else {
        await mediaService.clipboardPaste(targetDir, droppedPaths, op);
      }
    }
  };

  const getIconForQuickAccess = (icon: string, active: boolean) => {
    const cls = active ? 'w-3.5 h-3.5 text-[var(--mac-accent)]' : 'w-3.5 h-3.5 text-[var(--mac-text-muted)]';
    switch (icon) {
      case 'home':
        return <Home className={cls} />;
      case 'desktop':
        return <Monitor className={cls} />;
      case 'downloads':
        return <Download className={cls} />;
      case 'pictures':
        return <ImageIcon className={cls} />;
      case 'videos':
        return <Film className={cls} />;
      case 'documents':
        return <FileText className={cls} />;
      default:
        return <MacFolderIcon size={15} />;
    }
  };

  const isPathActive = (p: string) => {
    if (!currentPath || !p) return false;
    const normCur = currentPath.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
    const normP = p.replace(/\\/g, '/').toLowerCase().replace(/\/$/, '');
    return normCur === normP;
  };

  const tagCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const color of Object.values(colorTags)) {
      counts[color.toLowerCase()] = (counts[color.toLowerCase()] || 0) + 1;
    }
    return counts;
  }, [colorTags]);

  return (
    <aside
      style={{ width: `${width}px` }}
      className="flex-shrink-0 rounded-2xl afm-island-sidebar overflow-y-auto flex flex-col p-3 gap-4 select-none text-[var(--mac-text-primary)] transition-colors duration-200"
    >
      {/* ── This PC Overview Button ── */}
      <button
        onClick={() => {
          onSelectTagColor?.(null);
          onSelectPath('');
        }}
        className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold transition-all border ${
          !currentPath && !selectedTagColor
            ? 'bg-[var(--mac-accent)]/14 text-[var(--mac-text-primary)] border-[var(--mac-accent)]/35'
            : 'border-[var(--mac-border-subtle)] bg-black/[0.03] dark:bg-white/[0.03] text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[var(--mac-text-primary)]'
        }`}
      >
        <Monitor className="w-4 h-4 text-[var(--mac-accent)]" />
        <span>This PC</span>
      </button>

      {/* ── Section 2: Pinned Spaces (Quick Access) ── */}
      <div>
        <div className="px-1.5 pb-1.5 text-[10px] font-bold text-[var(--mac-text-muted)] uppercase tracking-[0.12em] flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Compass className="w-3 h-3 text-[var(--mac-accent)]" />
            <span>Pinned Spaces</span>
          </div>
          {currentPath && !isInQuickAccess && (
            <button
              onClick={togglePinCurrent}
              title={isCustomPinned ? 'Unpin current folder' : 'Pin current folder'}
              className={`p-0.5 rounded transition-colors ${
                isCustomPinned
                  ? 'text-[var(--mac-accent)] hover:bg-black/5 dark:hover:bg-white/10'
                  : 'text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Pin className="w-3 h-3" />
            </button>
          )}
        </div>
        <div className="space-y-0.5">
          {quickAccess.map(item => {
            const active = isPathActive(item.path);
            const isSpringTarget = springHoverPath === item.path;
            return (
              <button
                key={item.path}
                onClick={() => {
                  onSelectTagColor?.(null);
                  onSelectPath(item.path);
                }}
                onDragOver={e => handleDragOverItem(e, item.path)}
                onDragLeave={e => handleDragLeaveItem(e, item.path)}
                onDrop={e => handleDropOnItem(e, item.path)}
                className={`relative w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all ${
                  isSpringTarget
                    ? 'mac-spring-target'
                    : active && !selectedTagColor
                    ? 'bg-[var(--mac-accent)]/14 text-[var(--mac-text-primary)] font-semibold border border-[var(--mac-accent)]/35'
                    : 'text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[var(--mac-text-primary)] border border-transparent'
                }`}
              >
                {active && !selectedTagColor && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-4 rounded-r-full bg-[var(--mac-accent)] shadow-[0_0_8px_var(--mac-accent)]" />
                )}
                {getIconForQuickAccess(item.icon, active && !selectedTagColor)}
                <span className="truncate">{item.name}</span>
              </button>
            );
          })}
          {customPins.map(pin => {
            const active = isPathActive(pin.path);
            const isSpringTarget = springHoverPath === pin.path;
            return (
              <div
                key={pin.path}
                className="group relative flex items-center"
              >
                <button
                  onClick={() => {
                    onSelectTagColor?.(null);
                    onSelectPath(pin.path);
                  }}
                  onDragOver={e => handleDragOverItem(e, pin.path)}
                  onDragLeave={e => handleDragLeaveItem(e, pin.path)}
                  onDrop={e => handleDropOnItem(e, pin.path)}
                  className={`relative w-full flex items-center gap-2.5 px-2.5 py-1.5 pr-7 rounded-xl text-xs font-medium transition-all ${
                    isSpringTarget
                      ? 'mac-spring-target'
                      : active && !selectedTagColor
                      ? 'bg-[var(--mac-accent)]/14 text-[var(--mac-text-primary)] font-semibold border border-[var(--mac-accent)]/35'
                      : 'text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[var(--mac-text-primary)] border border-transparent'
                  }`}
                >
                  {active && !selectedTagColor && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-4 rounded-r-full bg-[var(--mac-accent)] shadow-[0_0_8px_var(--mac-accent)]" />
                  )}
                  <Pin className={`w-3.5 h-3.5 flex-shrink-0 ${active && !selectedTagColor ? 'text-[var(--mac-accent)]' : 'text-[var(--mac-text-muted)]'}`} />
                  <span className="truncate">{pin.name}</span>
                </button>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    saveCustomPins(customPins.filter(p => p.path !== pin.path));
                  }}
                  title="Unpin"
                  className="absolute right-1.5 opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)] transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Section 3: Storage Volumes ── */}
      <div>
        <div className="px-1.5 pb-1.5 text-[10px] font-bold text-[var(--mac-text-muted)] uppercase tracking-[0.12em] flex items-center gap-1.5">
          <HardDrive className="w-3 h-3 text-[var(--mac-accent)]" />
          <span>Volumes</span>
        </div>
        <div className="space-y-1.5">
          {drivesWithSpace.map(d => {
            const active = currentPath.toLowerCase().startsWith(d.drive.toLowerCase());
            const isSpringTarget = springHoverPath === d.drive;
            return (
              <button
                key={d.drive}
                onClick={() => {
                  onSelectTagColor?.(null);
                  onSelectPath(d.drive);
                }}
                onDragOver={e => handleDragOverItem(e, d.drive)}
                onDragLeave={e => handleDragLeaveItem(e, d.drive)}
                onDrop={e => handleDropOnItem(e, d.drive)}
                className={`w-full flex flex-col p-2.5 rounded-xl text-xs transition-all border ${
                  isSpringTarget
                    ? 'mac-spring-target'
                    : active && !selectedTagColor
                    ? 'bg-[var(--mac-accent)]/12 border-[var(--mac-accent)]/40 text-[var(--mac-text-primary)]'
                    : 'border-[var(--mac-border-subtle)] bg-black/[0.025] dark:bg-white/[0.02] text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[var(--mac-text-primary)]'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1.5">
                  <div className="flex items-center gap-2 font-semibold">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        active ? 'bg-[var(--mac-accent)] shadow-[0_0_8px_var(--mac-accent)]' : 'bg-[var(--mac-text-muted)]/50'
                      }`}
                    />
                    <span className="font-display tracking-tight truncate">{d.drive.replace(/\\/g, '')}</span>
                  </div>
                  {d.total > 0 && (
                    <span className="text-[10px] text-[var(--mac-text-muted)] font-mono">
                      {formatBytes(d.free)} free
                    </span>
                  )}
                </div>
                {d.total > 0 && (
                  <div className="w-full bg-black/10 dark:bg-white/10 h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        d.usedPercent > 90
                          ? 'bg-gradient-to-r from-orange-500 via-red-500 to-rose-600'
                          : d.usedPercent > 75
                          ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-500'
                          : 'bg-[var(--mac-accent)]'
                      }`}
                      style={{ width: `${d.usedPercent}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Section 4b: System Trash / Recycle Bin ── */}
      <div>
        <button
          onClick={() => mediaService.openRecycleBin()}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--mac-text-secondary)] hover:bg-black/5 dark:hover:bg-white/[0.05] hover:text-[var(--mac-text-primary)] transition-all border border-transparent"
          title="Open Windows Recycle Bin"
        >
          <Trash2 className="w-4 h-4 text-[var(--mac-text-muted)]" />
          <span>Recycle Bin</span>
        </button>
      </div>

      {/* ── Section 5: Chroma Labels (Compact Swatch Bar) ── */}
      <div className="mt-auto pt-2 border-t border-[var(--mac-border-subtle)]">
        <div className="px-1 pb-2 text-[10px] font-bold text-[var(--mac-text-muted)] uppercase tracking-[0.12em] flex items-center justify-between">
          <span>Labels</span>
          {selectedTagColor && (
            <button
              onClick={() => onSelectTagColor?.(null)}
              className="text-[10px] font-bold text-[var(--mac-accent)] hover:underline flex items-center gap-0.5 lowercase tracking-normal"
            >
              <X className="w-3 h-3" />
              <span>reset</span>
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-1 px-1.5 py-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-[var(--mac-border-subtle)]">
          {APPLE_TAGS.map(t => {
            const isSelected = selectedTagColor?.toLowerCase() === t.color.toLowerCase();
            const count = tagCounts[t.color.toLowerCase()] || 0;
            return (
              <button
                key={t.id}
                onClick={() => onSelectTagColor?.(isSelected ? null : t.color)}
                className={`relative group flex items-center justify-center w-6 h-6 rounded-full transition-transform ${
                  isSelected ? 'scale-115 ring-2 ring-[var(--mac-text-primary)] ring-offset-2 ring-offset-transparent' : 'hover:scale-110'
                }`}
                title={`${t.label}${count > 0 ? ` (${count})` : ''}`}
              >
                <span
                  style={{ backgroundColor: t.color }}
                  className="w-3.5 h-3.5 rounded-full shadow-sm"
                />
                {count > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[13px] h-[13px] px-0.5 rounded-full bg-[var(--mac-bg-header)] border border-[var(--mac-border)] text-[8px] font-mono font-bold flex items-center justify-center text-[var(--mac-text-primary)]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
};

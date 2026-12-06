import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RefreshCw,
  Search,
  LayoutGrid,
  List,
  Columns,
  SquareCode,
  FolderOpen,
  PanelLeft,
  ArrowUpDown,
  Edit2,
  Check,
  X,
  Sun,
  Moon,
  Settings,
  Eye,
  EyeOff,
  FolderPlus,
  Scissors,
  Copy,
  Clipboard,
  Trash2,
  CopyPlus,
  MoreHorizontal,
  Info,
  Film,
  Split,
  Sparkles,
  Home,
  Minus,
  Square
} from 'lucide-react';
import { ViewMode, SortField, SortOrder } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import { mediaService } from '../../services';
import { MacFolderIcon } from '../common/MacIcons';

interface ExplorerToolbarProps {
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoUp: () => void;
  onRefresh: () => void;
  onGoHome: () => void;
  currentPath: string;
  breadcrumbs: string[];
  onNavigateBreadcrumb: (path: string) => void;
  onNavigateDirectPath: (path: string) => void;
  search: string;
  onSearchChange: (val: string) => void;
  viewMode: ViewMode;
  onSetViewMode: (mode: ViewMode) => void;
  sortField: SortField;
  sortOrder: SortOrder;
  onSetSort: (field: SortField) => void;
  onOpenProperties?: () => void;
  isInspectorOpen: boolean;
  onToggleInspector: () => void;
  isSidebarVisible?: boolean;
  onToggleSidebar?: () => void;
  onChooseFolder: () => void;
  onOpenSettings?: () => void;
  showHidden?: boolean;
  onToggleShowHidden?: () => void;
  density?: 'compact' | 'normal' | 'broad';
  onSetDensity?: (d: 'compact' | 'normal' | 'broad') => void;
  onNewFolder?: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
  selectedCount?: number;
  clipboardCount?: number;
  clipboardOp?: 'copy' | 'move' | null;
  onOpenSequenceMaker?: () => void;
  onOpenJumpPalette?: () => void;
  isDualPane?: boolean;
  onToggleDualPane?: () => void;
  onOpenBatchRename?: () => void;
  isHoverPreviewEnabled?: boolean;
  onToggleHoverPreview?: () => void;
}

export const ExplorerToolbar: React.FC<ExplorerToolbarProps> = ({
  canGoBack,
  canGoForward,
  canGoUp,
  onGoBack,
  onGoForward,
  onGoUp,
  onRefresh,
  onGoHome,
  currentPath,
  breadcrumbs,
  onNavigateDirectPath,
  search,
  onSearchChange,
  viewMode,
  onSetViewMode,
  sortField,
  onSetSort,
  onOpenProperties,
  isInspectorOpen,
  onToggleInspector,
  isSidebarVisible = true,
  onToggleSidebar,
  onChooseFolder,
  onOpenSettings,
  showHidden = false,
  onToggleShowHidden,
  onNewFolder,
  onCut,
  onCopy,
  onPaste,
  onRename,
  onDelete,
  onDuplicate,
  selectedCount = 0,
  clipboardCount = 0,
  onOpenSequenceMaker,
  onOpenJumpPalette,
  isDualPane = false,
  onToggleDualPane,
  onOpenBatchRename,
  isHoverPreviewEnabled = true,
  onToggleHoverPreview
}) => {
  const { actualTheme, setTheme } = useTheme();
  const [isEditingPath, setIsEditingPath] = useState(false);
  const [pathInput, setPathInput] = useState(currentPath);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const [userProfile, setUserProfile] = useState<{ name: string; username: string; avatar?: string | null } | null>(null);

  useEffect(() => {
    const api = (window as any).mediaViewerAPI || (window as any).electronAPI || (window as any).api;
    const loadProfile = () => {
      if (api?.userProfile?.load) {
        api.userProfile
          .load()
          .then((p: any) => {
            if (p && (p.name || p.username || p.email)) {
              setUserProfile({
                name: p.name || 'Creator',
                username: p.username || (p.email ? p.email.split('@')[0] : 'creator'),
                avatar: p.avatar || p.avatarBase64 || null
              });
            }
          })
          .catch(() => {});
      }
    };
    loadProfile();
    const poll = setInterval(loadProfile, 4000);
    window.addEventListener('storage', loadProfile);
    window.addEventListener('anything:ecosystem-auth-change', loadProfile);
    window.addEventListener('focus', loadProfile);
    return () => {
      clearInterval(poll);
      window.removeEventListener('storage', loadProfile);
      window.removeEventListener('anything:ecosystem-auth-change', loadProfile);
      window.removeEventListener('focus', loadProfile);
    };
  }, []);

  useEffect(() => {
    setPathInput(currentPath);
  }, [currentPath]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setIsActionMenuOpen(false);
      }
    };
    if (isActionMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isActionMenuOpen]);

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let trimmed = pathInput.trim();
    if (trimmed) {
      if (/^[a-zA-Z]:$/.test(trimmed)) {
        trimmed = trimmed + '\\';
      }
      trimmed = trimmed.replace(/\//g, '\\');
      onNavigateDirectPath(trimmed);
    }
    setIsEditingPath(false);
  };

  const toggleTheme = () => {
    setTheme(actualTheme === 'dark' ? 'light' : 'dark');
  };

  const currentFolderName = breadcrumbs.length > 0 ? breadcrumbs[breadcrumbs.length - 1] : 'Studio Launchpad';

  return (
    <header
      data-tauri-drag-region
      className="flex items-center justify-between px-3 py-2 rounded-2xl afm-capsule select-none transition-colors duration-200 z-30 gap-2"
    >
      {/* ── Left: AFM Brand Emblem + Rail Toggle + Kinetic Nav Cluster ── */}
      <div className="flex items-center gap-2 flex-shrink-0">
        {/* Bespoke AFM Geometric Emblem */}
        <button
          onClick={onGoHome}
          className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] hover:bg-[var(--mac-accent)]/15 border border-[var(--mac-border-subtle)] transition-all group"
          title="Studio Home"
        >
          <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-[var(--mac-accent)] to-indigo-600 flex items-center justify-center text-white font-display font-bold text-[11px] tracking-tighter shadow-sm">
            AF
          </span>
          <span className="hidden lg:inline font-display font-bold text-xs tracking-tight text-[var(--mac-text-primary)]">
            ANYTHING
          </span>
        </button>

        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            className={`p-1.5 rounded-xl border transition-all ${
              isSidebarVisible
                ? 'bg-[var(--mac-accent)]/12 border-[var(--mac-accent)]/30 text-[var(--mac-accent)]'
                : 'border-transparent text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Toggle Navigation Rail (Cmd+Option+S)"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}

        {/* Kinetic Nav Capsule */}
        <div className="inline-flex items-center bg-black/[0.04] dark:bg-white/[0.04] rounded-xl border border-[var(--mac-border-subtle)] p-0.5">
          <button
            onClick={onGoBack}
            disabled={!canGoBack}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-25 text-[var(--mac-text-primary)] transition-colors"
            title="Back (Alt+Left)"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onGoForward}
            disabled={!canGoForward}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-25 text-[var(--mac-text-primary)] transition-colors"
            title="Forward (Alt+Right)"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onGoUp}
            disabled={!canGoUp}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-25 text-[var(--mac-text-primary)] transition-colors"
            title="Parent Folder (Alt+Up)"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRefresh}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[var(--mac-text-secondary)] hover:text-[var(--mac-accent)] transition-colors"
            title="Refresh (F5)"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── Center: Active Space Pill + Quick Jump Lens ── */}
      <div className="flex-1 max-w-xl mx-1 flex items-center justify-center gap-2 min-w-0">
        {isEditingPath ? (
          <form
            onSubmit={handlePathSubmit}
            className="flex items-center w-full gap-1.5 bg-black/[0.05] dark:bg-white/[0.06] border border-[var(--mac-accent)] rounded-xl px-3 h-8"
          >
            <input
              type="text"
              value={pathInput}
              onChange={e => setPathInput(e.target.value)}
              autoFocus
              className="w-full bg-transparent text-xs text-[var(--mac-text-primary)] outline-none font-mono"
              placeholder="Enter folder path..."
            />
            <button type="submit" className="text-emerald-500 hover:text-emerald-400 p-0.5" title="Navigate">
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPathInput(currentPath);
                setIsEditingPath(false);
              }}
              className="text-gray-400 hover:text-[var(--mac-text-primary)] p-0.5"
              title="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <div
            onClick={() => setIsEditingPath(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/[0.035] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] border border-[var(--mac-border-subtle)] cursor-pointer group transition-all min-w-0 max-w-[260px]"
            title="Click to edit folder path directly"
          >
            {currentPath ? (
              <MacFolderIcon size={16} className="flex-shrink-0" />
            ) : (
              <Home className="w-3.5 h-3.5 text-[var(--mac-accent)] flex-shrink-0" />
            )}
            <span className="text-xs font-display font-semibold text-[var(--mac-text-primary)] truncate">
              {currentFolderName}
            </span>
            <Edit2 className="w-3 h-3 text-[var(--mac-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
          </div>
        )}

        {onOpenJumpPalette && (
          <button
            onClick={onOpenJumpPalette}
            className="flex items-center gap-1.5 px-2.5 h-8 rounded-xl bg-black/[0.035] dark:bg-white/[0.04] hover:bg-[var(--mac-accent)]/12 border border-[var(--mac-border-subtle)] hover:border-[var(--mac-accent)]/40 text-xs text-[var(--mac-text-secondary)] hover:text-[var(--mac-text-primary)] transition-all font-medium flex-shrink-0"
            title="Fuzzy Jump Palette (Ctrl+P)"
          >
            <Search className="w-3.5 h-3.5 text-[var(--mac-accent)]" />
            <span className="hidden xl:inline text-[11px]">Jump</span>
            <span className="text-[9.5px] font-mono opacity-65 bg-black/5 dark:bg-white/10 px-1.5 py-0.5 rounded-md">
              ⌘P
            </span>
          </button>
        )}
      </div>

      {/* ── Right: View Morph, Dual-Pane, Studio Tools, Search & Inspector ── */}
      <div className="flex items-center gap-1.5 flex-shrink-0">
        {/* Morphing View Switcher */}
        <div className="inline-flex items-center bg-black/[0.04] dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] p-0.5 rounded-xl">
          {[
            { id: 'grid' as ViewMode, icon: LayoutGrid, title: 'Grid (Ctrl+1)' },
            { id: 'table' as ViewMode, icon: List, title: 'Table (Ctrl+2)' },
            { id: 'columns' as ViewMode, icon: Columns, title: 'Columns (Ctrl+3)' },
            { id: 'gallery' as ViewMode, icon: SquareCode, title: 'Gallery (Ctrl+4)' }
          ].map(v => {
            const Icon = v.icon;
            const active = viewMode === v.id;
            return (
              <button
                key={v.id}
                onClick={() => onSetViewMode(v.id)}
                className={`p-1.5 rounded-lg flex items-center justify-center transition-all ${
                  active
                    ? 'bg-[var(--mac-accent)] text-white shadow-sm'
                    : 'text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)]'
                }`}
                title={v.title}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        {/* Dual-Pane Split */}
        {onToggleDualPane && (
          <button
            onClick={onToggleDualPane}
            className={`px-2.5 h-8 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all ${
              isDualPane
                ? 'bg-[var(--mac-accent)]/18 border-[var(--mac-accent)]/50 text-[var(--mac-accent)] shadow-xs'
                : 'border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-[var(--mac-text-secondary)] hover:text-[var(--mac-text-primary)]'
            }`}
            title="Toggle Dual-Pane Split View (Ctrl+Alt+2)"
          >
            <Split className="w-3.5 h-3.5" />
            <span className="hidden md:inline text-[11px]">Split</span>
          </button>
        )}

        {/* Sort Pill */}
        <div className="hidden sm:flex items-center bg-black/[0.04] dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] rounded-xl px-2 h-8 gap-1 text-xs text-[var(--mac-text-secondary)]">
          <ArrowUpDown className="w-3 h-3 text-[var(--mac-text-muted)]" />
          <select
            value={sortField}
            onChange={e => onSetSort(e.target.value as SortField)}
            className="bg-transparent text-xs text-[var(--mac-text-primary)] outline-none cursor-pointer font-medium"
          >
            <option value="name" className="bg-[var(--mac-bg-card)]">Name</option>
            <option value="date" className="bg-[var(--mac-bg-card)]">Date</option>
            <option value="size" className="bg-[var(--mac-bg-card)]">Size</option>
            <option value="ext" className="bg-[var(--mac-bg-card)]">Kind</option>
          </select>
        </div>

        {/* Quick New Folder */}
        {onNewFolder && (
          <button
            onClick={onNewFolder}
            className="p-1.5 h-8 w-8 flex items-center justify-center rounded-xl border border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-emerald-500 hover:bg-emerald-500/15 transition-colors"
            title="New Folder (Ctrl+Shift+N)"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Premiere Project Trigger */}
        {onOpenSequenceMaker && (
          <button
            onClick={onOpenSequenceMaker}
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-indigo-500/35 bg-indigo-500/12 hover:bg-indigo-500/22 text-indigo-300 font-semibold text-xs transition-all"
            title="Generate Premiere Pro Project (F8)"
          >
            <Film className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden xl:inline">Premiere</span>
          </button>
        )}

        {/* Action Menu */}
        <div className="relative" ref={actionMenuRef}>
          <button
            onClick={() => setIsActionMenuOpen(prev => !prev)}
            className={`p-1.5 h-8 w-8 flex items-center justify-center rounded-xl border transition-all ${
              isActionMenuOpen
                ? 'bg-[var(--mac-accent)]/15 border-[var(--mac-accent)]/40 text-[var(--mac-accent)]'
                : 'border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-[var(--mac-text-secondary)] hover:text-[var(--mac-text-primary)]'
            }`}
            title="More Actions"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>

          {isActionMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-[var(--mac-border)] afm-capsule shadow-2xl py-1.5 z-50 text-xs">
              {onNewFolder && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onNewFolder();
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>New Folder</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+Shift+N</span>
                </button>
              )}

              <div className="h-px bg-[var(--mac-border-subtle)] my-1" />

              {onCut && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onCut();
                  }}
                  disabled={selectedCount === 0}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white disabled:opacity-30 disabled:pointer-events-none text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Cut</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+X</span>
                </button>
              )}

              {onCopy && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onCopy();
                  }}
                  disabled={selectedCount === 0}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white disabled:opacity-30 disabled:pointer-events-none text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+C</span>
                </button>
              )}

              {onPaste && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onPaste();
                  }}
                  disabled={clipboardCount === 0}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white disabled:opacity-30 disabled:pointer-events-none text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Clipboard className="w-3.5 h-3.5" />
                    <span>Paste {clipboardCount > 0 ? `(${clipboardCount})` : ''}</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+V</span>
                </button>
              )}

              {onDuplicate && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onDuplicate();
                  }}
                  disabled={selectedCount === 0}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white disabled:opacity-30 disabled:pointer-events-none text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <CopyPlus className="w-3.5 h-3.5" />
                    <span>Duplicate</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+D</span>
                </button>
              )}

              {onRename && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onRename();
                  }}
                  disabled={selectedCount !== 1}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white disabled:opacity-30 disabled:pointer-events-none text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Rename</span>
                  </div>
                  <span className="text-[10px] opacity-60">F2</span>
                </button>
              )}

              {onOpenBatchRename && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onOpenBatchRename();
                  }}
                  disabled={selectedCount <= 1}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-amber-500 hover:text-black text-amber-400 font-semibold disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Batch Rename {selectedCount > 1 ? `(${selectedCount})` : ''}...</span>
                  </div>
                  <span className="text-[10px] opacity-80">Ctrl+R</span>
                </button>
              )}

              {onDelete && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onDelete();
                  }}
                  disabled={selectedCount === 0}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-rose-500 hover:text-white text-rose-500 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Move to Trash</span>
                  </div>
                  <span className="text-[10px] opacity-60">Del</span>
                </button>
              )}

              <div className="h-px bg-[var(--mac-border-subtle)] my-1" />

              {onOpenSequenceMaker && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onOpenSequenceMaker();
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Film className="w-3.5 h-3.5 text-indigo-400" />
                    <span className="font-semibold text-indigo-400">One Tap Sequence Maker...</span>
                  </div>
                </button>
              )}

              {onToggleShowHidden && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onToggleShowHidden();
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{showHidden ? 'Hide Hidden Files' : 'Show Hidden Files'}</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+Shift+.</span>
                </button>
              )}

              <button
                onClick={() => {
                  setIsActionMenuOpen(false);
                  onChooseFolder();
                }}
                className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white text-[var(--mac-text-primary)] transition-colors"
              >
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Folder...</span>
                </div>
              </button>

              {onOpenSettings && (
                <button
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-1.5 hover:bg-[var(--mac-accent)] hover:text-white text-[var(--mac-text-primary)] transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Settings className="w-3.5 h-3.5" />
                    <span>Settings</span>
                  </div>
                  <span className="text-[10px] opacity-60">Ctrl+,</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Filter Search Capsule */}
        <div className="relative w-32 lg:w-44">
          <Search className="w-3.5 h-3.5 text-[var(--mac-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Filter..."
            className="w-full bg-black/[0.04] dark:bg-white/[0.05] border border-[var(--mac-border-subtle)] rounded-xl pl-8 pr-6 h-8 text-xs text-[var(--mac-text-primary)] placeholder-[var(--mac-text-muted)] outline-none focus:border-[var(--mac-accent)] transition-all"
          />
          {search && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[var(--mac-text-primary)] p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Hover Preview Toggle */}
        {onToggleHoverPreview && (
          <button
            onClick={onToggleHoverPreview}
            className={`p-1.5 h-8 w-8 flex items-center justify-center rounded-xl border transition-all ${
              isHoverPreviewEnabled
                ? 'bg-indigo-500/18 text-indigo-300 border-indigo-400/40'
                : 'border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)]'
            }`}
            title={isHoverPreviewEnabled ? 'Hover Preview: Active (Press H to toggle)' : 'Hover Preview: Off (Press H to toggle)'}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Direct Theme Polarity Switch */}
        <button
          onClick={toggleTheme}
          className="p-1.5 h-8 w-8 flex items-center justify-center rounded-xl border border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-[var(--mac-text-secondary)] hover:text-[var(--mac-text-primary)] transition-colors"
          title={actualTheme === 'dark' ? 'Switch to Alabaster Light' : 'Switch to Obsidian Dark'}
        >
          {actualTheme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-500" />}
        </button>

        {/* Inspector Toggle */}
        <button
          onClick={() => (onOpenProperties ? onOpenProperties() : onToggleInspector())}
          className={`p-1.5 h-8 w-8 flex items-center justify-center rounded-xl border transition-all ${
            isInspectorOpen
              ? 'bg-[var(--mac-accent)] text-white border-[var(--mac-accent)] shadow-sm'
              : 'border-[var(--mac-border-subtle)] bg-black/[0.04] dark:bg-white/[0.04] text-[var(--mac-text-secondary)] hover:text-[var(--mac-text-primary)]'
          }`}
          title="Inspector / Properties (Ctrl+I)"
        >
          <Info className="w-3.5 h-3.5" />
        </button>

        {/* User Profile Pill */}
        {userProfile && (
          <div
            className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] select-none shrink-0"
            title={`${userProfile.name} (@${userProfile.username})`}
          >
            <div className="w-6 h-6 rounded-lg overflow-hidden flex items-center justify-center font-bold text-[10px] text-white bg-gradient-to-tr from-[var(--mac-accent)] to-indigo-600 shrink-0">
              {userProfile.avatar ? (
                <img src={userProfile.avatar} alt={userProfile.name} className="w-full h-full object-cover" />
              ) : (
                <span>{userProfile.name.slice(0, 2).toUpperCase()}</span>
              )}
            </div>
          </div>
        )}

        {/* Window Controls: Minimize, Maximize, Close */}
        <div className="flex items-center gap-1 pl-2 ml-1 border-l border-[var(--mac-border-subtle)] shrink-0">
          <button
            onClick={() => mediaService.minimizeWindow()}
            className="p-1.5 h-8 w-8 flex items-center justify-center rounded-xl text-[var(--mac-text-secondary)] hover:bg-black/10 dark:hover:bg-white/10 hover:text-[var(--mac-text-primary)] transition-colors"
            title="Minimize"
            aria-label="Minimize window"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => mediaService.maximizeWindow()}
            className="p-1.5 h-8 w-8 flex items-center justify-center rounded-xl text-[var(--mac-text-secondary)] hover:bg-black/10 dark:hover:bg-white/10 hover:text-[var(--mac-text-primary)] transition-colors"
            title="Maximize / Restore"
            aria-label="Maximize or restore window"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            onClick={() => mediaService.closeWindow()}
            className="p-1.5 h-8 w-8 flex items-center justify-center rounded-xl text-[var(--mac-text-secondary)] hover:bg-red-500 hover:text-white transition-colors"
            title="Close"
            aria-label="Close window"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};

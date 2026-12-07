import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Film, RefreshCw, X, Tag, HardDrive, Folder } from 'lucide-react';
import { FsItem, FilterCategory, ViewMode, SortField, SortOrder } from './types';
import { isPhotoExtension, isVideoExtension, isRawExtension, isAudioExtension } from './utils';
import { mediaService, thumbnailService } from './services';
import { useMediaNavigation } from './hooks';
import {
  ExplorerSidebar,
  APPLE_TAGS,
  ExplorerToolbar,
  ExplorerGrid,
  ExplorerTable,
  ExplorerColumns,
  ExplorerGallery,
  ExplorerInspector,
  QuickLookModal,
  ExplorerStatusBar,
  ExplorerPathBar,
  ExplorerTabBar,
  DualPaneSplitView,
  TabData
} from './components/explorer';
import { ExplorerContextMenu, ContextMenuState } from './components/explorer/ExplorerContextMenu';
import { FullscreenViewer } from './components/viewer';
import { MacStandaloneMediaPlayer } from './components/viewer/MacStandaloneMediaPlayer';
import { DefaultAppsModal, SettingsModal, PropertiesModal, FuzzyJumpPalette, BatchRenameModal } from './components/modals';
import { HoverMediaPreview } from './components/common/HoverMediaPreview';
import type { DualSyncConfig } from './components/afm/DualSyncPanel';

const PremierePreflightModal = React.lazy(() =>
  import('./components/afm/PremierePreflightModal').then(m => ({ default: m.PremierePreflightModal }))
);
const DualSyncPanel = React.lazy(() =>
  import('./components/afm/DualSyncPanel').then(m => ({ default: m.DualSyncPanel }))
);

export function MainFileManagerApp() {
  const {
    drives,
    drivesWithSpace,
    quickAccess,
    currentPath,
    items,
    loading,
    navigate,
    refresh,
    goBack,
    goForward,
    goUp,
    canGoBack,
    canGoForward,
    canGoUp,
    breadcrumbs
  } = useMediaNavigation();

  // Multi-Tab State
  const [tabs, setTabs] = useState<TabData[]>([
    { id: 'tab-1', title: 'Home', path: '' }
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [dualSyncConfig, setDualSyncConfig] = useState<DualSyncConfig | null>(null);

  // Filter & View State
  const [search, setSearch] = useState('');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedItemState, setSelectedItemState] = useState<FsItem | null>(null);
  const [filterCategory, setFilterCategory] = useState<FilterCategory>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [density, setDensity] = useState<'compact' | 'normal' | 'broad'>('normal');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [isInspectorOpen, setIsInspectorOpen] = useState(() => {
    try {
      return localStorage.getItem('afm:isInspectorOpen') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleInspector = useCallback(() => {
    setIsInspectorOpen(prev => {
      const next = !prev;
      try { localStorage.setItem('afm:isInspectorOpen', String(next)); } catch {}
      return next;
    });
  }, []);

  const handleCloseInspector = useCallback(() => {
    setIsInspectorOpen(false);
    try { localStorage.setItem('afm:isInspectorOpen', 'false'); } catch {}
  }, []);
  const [isQuickLookOpen, setIsQuickLookOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<FsItem | null>(null);
  const [isDefaultAppsModalOpen, setIsDefaultAppsModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isPropertiesOpen, setIsPropertiesOpen] = useState(false);
  const [isPreflightOpen, setIsPreflightOpen] = useState(false);
  const [preflightTarget, setPreflightTarget] = useState<{ folderPath: string; folderName: string; clipCount?: number; duration?: number } | null>(null);
  const [isJumpPaletteOpen, setIsJumpPaletteOpen] = useState(false);
  const [isBatchRenameOpen, setIsBatchRenameOpen] = useState(false);
  const [deepSearchResults, setDeepSearchResults] = useState<FsItem[] | null>(null);
  const [isDeepSearching, setIsDeepSearching] = useState(false);

  useEffect(() => {
    setDeepSearchResults(null);
    setIsDeepSearching(false);
  }, [currentPath, search]);
  const [smartFilter, setSmartFilter] = useState<string | null>(null);

  // TotalFinder / ForkLift Dual-Pane Mode State
  const [isDualPane, setIsDualPane] = useState(false);
  const [rightPath, setRightPath] = useState<string>('');
  const [rightItems, setRightItems] = useState<FsItem[]>([]);
  const [rightLoading, setRightLoading] = useState(false);
  const [activePane, setActivePane] = useState<'left' | 'right'>('left');
  const [rightSelectedPath, setRightSelectedPath] = useState<string | null>(null);
  const [rightSelectedPaths, setRightSelectedPaths] = useState<Set<string>>(new Set());

  // Pro Hover Preview Popover State
  const [isHoverPreviewEnabled, setIsHoverPreviewEnabled] = useState(() => {
    try {
      return localStorage.getItem('afm:hoverPreview') !== 'false';
    } catch {
      return true;
    }
  });
  const [hoverItem, setHoverItem] = useState<FsItem | null>(null);
  const [hoverAnchorRect, setHoverAnchorRect] = useState<DOMRect | null>(null);
  const hoverLeaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoverPopoverHoveredRef = useRef(false);

  const handleHoverStart = useCallback((item: FsItem, rect: DOMRect) => {
    if (!isHoverPreviewEnabled) return;
    if (hoverLeaveTimerRef.current) {
      clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    setHoverItem(item);
    setHoverAnchorRect(rect);
  }, [isHoverPreviewEnabled]);

  const handleHoverEnd = useCallback(() => {
    if (hoverLeaveTimerRef.current) clearTimeout(hoverLeaveTimerRef.current);
    hoverLeaveTimerRef.current = setTimeout(() => {
      if (!isHoverPopoverHoveredRef.current) {
        setHoverItem(null);
        setHoverAnchorRect(null);
      }
    }, 180);
  }, []);

  const [hoverToast, setHoverToast] = useState<'on' | 'off' | null>(null);
  const hoverToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleToggleHoverPreview = useCallback(() => {
    setIsHoverPreviewEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem('afm:hoverPreview', String(next));
      } catch {}
      if (!next) {
        setHoverItem(null);
        setHoverAnchorRect(null);
      }
      if (hoverToastTimerRef.current) clearTimeout(hoverToastTimerRef.current);
      setHoverToast(next ? 'on' : 'off');
      hoverToastTimerRef.current = setTimeout(() => setHoverToast(null), 1500);
      return next;
    });
  }, []);

  // Dismiss hover popover on scroll, keydown, or click
  useEffect(() => {
    const dismissHover = () => {
      setHoverItem(null);
      setHoverAnchorRect(null);
    };
    window.addEventListener('scroll', dismissHover, true);
    window.addEventListener('keydown', dismissHover);
    return () => {
      window.removeEventListener('scroll', dismissHover, true);
      window.removeEventListener('keydown', dismissHover);
    };
  }, []);

  const handleOpenSequenceMaker = useCallback((target?: FsItem | null) => {
    const folder = target && target.isDir ? target : (currentPath ? {
      name: currentPath.split(/[\\/]/).filter(Boolean).pop() || currentPath,
      fullPath: currentPath,
      isDir: true,
      size: 0,
      mtime: Date.now(),
      ext: ''
    } : null);

    if (folder) {
      const isTargetCurrentFolder = currentPath && folder.fullPath.toLowerCase() === currentPath.toLowerCase();
      setPreflightTarget({
        folderPath: folder.fullPath,
        folderName: folder.name,
        clipCount: isTargetCurrentFolder ? items.filter(i => isVideoExtension(i.ext)).length : undefined,
        duration: 0
      });
      setIsPreflightOpen(true);
    }
  }, [currentPath, items]);

  const [propertiesItem, setPropertiesItem] = useState<FsItem | null>(null);

  // Pro CRUD & Multi-Selection State
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [lastSelectedPath, setLastSelectedPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{ paths: string[]; operation: 'copy' | 'move' } | null>(null);
  const [colorTags, setColorTags] = useState<Record<string, string>>({});
  const [selectedTagColor, setSelectedTagColor] = useState<string | null>(null);
  const [tagItems, setTagItems] = useState<FsItem[]>([]);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    isOpen: false,
    x: 0,
    y: 0,
    item: null
  });

  const [showHidden, setShowHidden] = useState<boolean>(() => {
    return localStorage.getItem('media-viewer-show-hidden') === 'true';
  });

  const handleToggleShowHidden = useCallback(() => {
    setShowHidden(prev => {
      const next = !prev;
      localStorage.setItem('media-viewer-show-hidden', String(next));
      return next;
    });
  }, []);

  // Resizable sidebar and inspector widths
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [isSidebarVisible, setIsSidebarVisible] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState(320);

  // Synchronize active tab path with navigation
  useEffect(() => {
    if (currentPath) {
      setTabs(prev =>
        prev.map(tab => {
          if (tab.id === activeTabId) {
            const folderName = currentPath.split(/[\\/]/).filter(Boolean).pop() || currentPath;
            return { ...tab, path: currentPath, title: folderName };
          }
          return tab;
        })
      );
    }
  }, [currentPath, activeTabId]);

  // Dual-Pane initialization & directory loader
  useEffect(() => {
    if (isDualPane && !rightPath) {
      if (drives.length > 1) {
        setRightPath(drives[1]);
      } else if (quickAccess.length > 1) {
        setRightPath(quickAccess[1].path);
      } else {
        setRightPath(currentPath);
      }
    }
  }, [isDualPane, rightPath, drives, quickAccess, currentPath]);

  const refreshRightPane = useCallback(async () => {
    if (!rightPath) return;
    setRightLoading(true);
    try {
      const fetched = await mediaService.listDir(rightPath);
      setRightItems(fetched || []);
    } catch {
      setRightItems([]);
    } finally {
      setRightLoading(false);
    }
  }, [rightPath]);

  useEffect(() => {
    if (isDualPane && rightPath) {
      refreshRightPane();
    }
  }, [isDualPane, rightPath, refreshRightPane]);

  // Load color tags
  useEffect(() => {
    mediaService.getFileTags().then(tags => {
      if (tags) setColorTags(tags);
    });
  }, [currentPath]);

  // Fetch all items matching selected tag color across system (macOS Finder Smart Tag view)
  useEffect(() => {
    if (!selectedTagColor) {
      setTagItems([]);
      return;
    }
    const targetLower = selectedTagColor.toLowerCase();
    const matchingPaths = Object.entries(colorTags)
      .filter(([_, color]) => color && color.toLowerCase() === targetLower)
      .map(([fp]) => fp);

    if (matchingPaths.length === 0) {
      setTagItems([]);
      return;
    }

    mediaService.getItemsByPaths(matchingPaths).then(fetched => {
      setTagItems(fetched || []);
    });
  }, [selectedTagColor, colorTags]);

  // Filter items by category & search term
  const filteredItems = useMemo(() => {
    let list: FsItem[] = [];

    if (selectedTagColor) {
      const targetLower = selectedTagColor.toLowerCase();
      const normalizePath = (p: string) => p.replace(/[\/\\]+/g, '\\').toLowerCase().replace(/\\$/, '');
      const matchingPaths = new Set(
        Object.entries(colorTags)
          .filter(([_, color]) => color && color.toLowerCase() === targetLower)
          .map(([p]) => normalizePath(p))
      );

      // In macOS Finder Smart Tag view: show ONLY files and folders that have this tag
      const localMatches = items.filter(i => matchingPaths.has(normalizePath(i.fullPath)));
      const systemMatches = tagItems.filter(i => matchingPaths.has(normalizePath(i.fullPath)));
      const combined = [...localMatches];
      for (const sm of systemMatches) {
        if (!combined.some(c => normalizePath(c.fullPath) === normalizePath(sm.fullPath))) {
          combined.push(sm);
        }
      }
      list = combined;
    } else {
      list = items;
    }

    if (!showHidden) {
      list = list.filter(i => !i.isHidden);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(i => i.name.toLowerCase().includes(q));
    }
    if (filterCategory === 'photo') {
      list = list.filter(i => i.isDir || isPhotoExtension(i.ext));
    } else if (filterCategory === 'video') {
      list = list.filter(i => i.isDir || isVideoExtension(i.ext));
    } else if (filterCategory === 'timelapse') {
      list = list.filter(i => {
        if (i.isDir) return true;
        if (!isVideoExtension(i.ext)) return false;
        const cached = thumbnailService.getCached(i.fullPath);
        return cached ? cached.duration <= 60 : true;
      });
    }

    // macOS Smart Searches filter criteria
    if (smartFilter === 'hfr') {
      list = list.filter(i => {
        if (i.isDir) return true;
        if (!isVideoExtension(i.ext)) return false;
        const cached = thumbnailService.getCached(i.fullPath);
        return cached ? cached.duration <= 90 : true;
      });
    } else if (smartFilter === 'raw') {
      list = list.filter(i => i.isDir || isRawExtension(i.ext));
    } else if (smartFilter === 'recent') {
      const cutoff = Date.now() - 48 * 3600 * 1000;
      list = list.filter(i => i.isDir || i.mtime >= cutoff);
    } else if (smartFilter === 'large') {
      const minSize = 2 * 1024 * 1024 * 1024;
      list = list.filter(i => i.isDir || i.size >= minSize);
    }

    // Sort items (folders always on top)
    return [...list].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortField === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortField === 'date') {
        cmp = a.mtime - b.mtime;
      } else if (sortField === 'size') {
        cmp = a.size - b.size;
      } else if (sortField === 'ext') {
        cmp = a.ext.localeCompare(b.ext);
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [items, tagItems, selectedTagColor, colorTags, search, filterCategory, smartFilter, sortField, sortOrder, showHidden]);

  // Selected items list (for Batch Rename & multi-selection operations)
  const selectedItemsList = useMemo(() => {
    return filteredItems.filter(i => selectedPaths.has(i.fullPath));
  }, [filteredItems, selectedPaths]);

  // Selected item object (reliable across folders, slashes, and columns)
  const selectedItem = useMemo(() => {
    if (!selectedPath) return null;
    const norm = selectedPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '');
    if (selectedItemState) {
      const stateNorm = selectedItemState.fullPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '');
      if (stateNorm === norm) {
        return selectedItemState;
      }
    }
    return items.find(i => i.fullPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') === norm) || null;
  }, [items, selectedPath, selectedItemState]);

  // Total size of selected items
  const selectedSize = useMemo(() => {
    return filteredItems
      .filter(i => selectedPaths.has(i.fullPath))
      .reduce((sum, item) => sum + (item.size || 0), 0);
  }, [filteredItems, selectedPaths]);

  // Set of paths that are currently cut (for dimming)
  const cutPaths = useMemo(() => {
    if (clipboard && clipboard.operation === 'move') {
      return new Set(clipboard.paths);
    }
    return new Set<string>();
  }, [clipboard]);

  // Tab Handlers
  const handleSelectTab = useCallback((tabId: string) => {
    setActiveTabId(tabId);
    const targetTab = tabs.find(t => t.id === tabId);
    if (targetTab && targetTab.path && targetTab.path !== currentPath) {
      navigate(targetTab.path);
    }
    if (targetTab?.viewMode) {
      setViewMode(targetTab.viewMode);
    }
  }, [tabs, currentPath, navigate]);

  const handleNewTab = useCallback(() => {
    const newId = `tab-${Date.now()}`;
    const newTab: TabData = {
      id: newId,
      title: currentPath ? currentPath.split(/[\\/]/).filter(Boolean).pop() || 'Folder' : 'Home',
      path: currentPath || '',
      viewMode
    };
    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newId);
  }, [currentPath, viewMode]);

  const handleCloseTab = useCallback((tabId: string) => {
    if (tabs.length <= 1) return;
    const index = tabs.findIndex(t => t.id === tabId);
    const remaining = tabs.filter(t => t.id !== tabId);
    setTabs(remaining);

    if (activeTabId === tabId) {
      const nextTab = remaining[Math.max(0, index - 1)];
      setActiveTabId(nextTab.id);
      if (nextTab.path) navigate(nextTab.path);
    }
  }, [tabs, activeTabId, navigate]);

  // Multi-Selection Logic
  const handleSelectItem = useCallback((item: FsItem, e?: React.MouseEvent) => {
    setSelectedPath(item.fullPath);
    setSelectedItemState(item);

    if (e && (e.ctrlKey || e.metaKey)) {
      // Toggle selection
      setSelectedPaths(prev => {
        const next = new Set(prev);
        if (next.has(item.fullPath)) {
          next.delete(item.fullPath);
        } else {
          next.add(item.fullPath);
        }
        return next;
      });
      setLastSelectedPath(item.fullPath);
    } else if (e && e.shiftKey && lastSelectedPath) {
      // Shift range selection
      const idx1 = filteredItems.findIndex(i => i.fullPath === lastSelectedPath);
      const idx2 = filteredItems.findIndex(i => i.fullPath === item.fullPath);
      if (idx1 !== -1 && idx2 !== -1) {
        const [start, end] = idx1 < idx2 ? [idx1, idx2] : [idx2, idx1];
        const rangePaths = new Set(selectedPaths);
        for (let i = start; i <= end; i++) {
          rangePaths.add(filteredItems[i].fullPath);
        }
        setSelectedPaths(rangePaths);
      } else {
        setSelectedPaths(new Set([item.fullPath]));
        setLastSelectedPath(item.fullPath);
      }
    } else {
      // Single selection
      setSelectedPaths(new Set([item.fullPath]));
      setLastSelectedPath(item.fullPath);
    }
  }, [filteredItems, lastSelectedPath, selectedPaths]);


  const handleSelectMultiple = useCallback((paths: string[]) => {
    setSelectedPaths(new Set(paths));
    if (paths.length > 0) {
      const lastPath = paths[paths.length - 1];
      setSelectedPath(lastPath);
      const found = items.find(i => i.fullPath === lastPath);
      if (found) setSelectedItemState(found);
    }
  }, [items]);
  const handleClearSelection = useCallback(() => {
    setSelectedPaths(new Set());
    setSelectedPath(null);
    setSelectedItemState(null);
    setLastSelectedPath(null);
  }, []);

  const handleQuickLook = useCallback(async (item: FsItem) => {
    setSelectedPath(item.fullPath);
    setSelectedItemState(item);
    // 1. Attempt native QL-Win QuickLook (https://github.com/QL-Win/QuickLook.git)
    const res = await mediaService.quickLook(item.fullPath);
    if (!res.ok) {
      // 2. Fall back to built-in AFM Quick Look modal
      setIsQuickLookOpen(true);
    }
  }, []);

  const handleOpenProperties = useCallback((item?: FsItem | null) => {
    const target = item || selectedItem || (currentPath ? {
      name: currentPath.split(/[\\/]/).filter(Boolean).pop() || currentPath,
      isDir: true,
      size: 0,
      mtime: Date.now(),
      ext: '',
      fullPath: currentPath
    } as FsItem : null);

    if (target) {
      setPropertiesItem(target);
      setIsPropertiesOpen(true);
    }
  }, [selectedItem, currentPath]);

  // CRUD Operations
  const handleCreateFolder = useCallback(async () => {
    if (!currentPath) return;
    const res = await mediaService.createFolder(currentPath);
    if (res.ok && res.path) {
      await refresh();
      setSelectedPaths(new Set([res.path]));
      setSelectedPath(res.path);
      setRenamingPath(res.path);
    }
  }, [currentPath, refresh]);

  const handleCommitRename = useCallback(async (item: FsItem, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === item.name) {
      setRenamingPath(null);
      return;
    }
    const res = await mediaService.renameItem(item.fullPath, trimmed);
    if (res.ok && res.newPath) {
      await refresh();
      setSelectedPaths(new Set([res.newPath]));
      setSelectedPath(res.newPath);
      setRenamingPath(null);
    } else if (res.error) {
      alert(`Rename failed: ${res.error}`);
      setRenamingPath(null);
    }
  }, [refresh]);

  const handleCancelRename = useCallback(() => {
    setRenamingPath(null);
  }, []);

  const handleStartRename = useCallback(() => {
    if (selectedPaths.size === 1) {
      setRenamingPath(Array.from(selectedPaths)[0]);
    } else if (selectedPath) {
      setRenamingPath(selectedPath);
    }
  }, [selectedPaths, selectedPath]);

  const handleCopySelected = useCallback((singleItem?: FsItem) => {
    const targets = singleItem ? [singleItem.fullPath] : Array.from(selectedPaths);
    if (targets.length === 0 && selectedPath) targets.push(selectedPath);
    if (targets.length > 0) {
      setClipboard({ paths: targets, operation: 'copy' });
      mediaService.setOsClipboardFiles(targets, false).catch(() => {});
    }
  }, [selectedPaths, selectedPath]);

  const handleCutSelected = useCallback((singleItem?: FsItem) => {
    const targets = singleItem ? [singleItem.fullPath] : Array.from(selectedPaths);
    if (targets.length === 0 && selectedPath) targets.push(selectedPath);
    if (targets.length > 0) {
      setClipboard({ paths: targets, operation: 'move' });
      mediaService.setOsClipboardFiles(targets, true).catch(() => {});
    }
  }, [selectedPaths, selectedPath]);

  const handlePaste = useCallback(async () => {
    if (!currentPath) return;
    let sourcePaths = clipboard?.paths || [];
    let operation: 'copy' | 'move' = clipboard?.operation || 'copy';
    if (sourcePaths.length === 0) {
      const osClip = await mediaService.getOsClipboardFiles();
      if (osClip.paths.length > 0) {
        sourcePaths = osClip.paths;
        operation = osClip.operation;
      }
    }
    if (sourcePaths.length === 0) return;

    let conflictMode: 'rename' | 'overwrite' | 'skip' = 'rename';
    const conflicts = await mediaService.checkPasteConflicts(currentPath, sourcePaths);
    if (conflicts.length > 0) {
      const overwrite = window.confirm(
        `${conflicts.length} item(s) already exist (${conflicts.slice(0, 3).join(', ')}).\n\nClick OK to Overwrite existing files, or Cancel to Keep Both (auto-rename).`
      );
      conflictMode = overwrite ? 'overwrite' : 'rename';
    }

    const res = await mediaService.clipboardPasteWithOptions(currentPath, sourcePaths, operation, conflictMode);
    if (res.ok) {
      if (operation === 'move') {
        setClipboard(null);
      }
      await refresh();
    } else if (res.errors && res.errors.length > 0) {
      alert(`Paste failed: ${res.errors.join(', ')}`);
    }
  }, [clipboard, currentPath, refresh]);

  const handleDropItemsToDir = useCallback(async (targetDir: string, paths: string[], op: 'copy' | 'move') => {
    if (!targetDir || !paths || paths.length === 0) return;
    const res = await mediaService.clipboardPaste(targetDir, paths, op);
    if (res.ok) {
      await refresh();
      if (isDualPane) await refreshRightPane();
    } else if (res.errors && res.errors.length > 0) {
      alert(`Transfer failed: ${res.errors.join(', ')}`);
    }
  }, [refresh, isDualPane, refreshRightPane]);

  // Dual-Pane Transfer Operations (F5 / F6 / Toolbar)
  const handleCopyLeftToRight = useCallback(async () => {
    if (!rightPath || selectedPaths.size === 0) return;
    const paths = Array.from(selectedPaths);
    const res = await mediaService.clipboardPaste(rightPath, paths, 'copy');
    if (res.ok) await refreshRightPane();
  }, [rightPath, selectedPaths, refreshRightPane]);

  const handleMoveLeftToRight = useCallback(async () => {
    if (!rightPath || selectedPaths.size === 0) return;
    const paths = Array.from(selectedPaths);
    const res = await mediaService.clipboardPaste(rightPath, paths, 'move');
    if (res.ok) {
      await refresh();
      await refreshRightPane();
    }
  }, [rightPath, selectedPaths, refresh, refreshRightPane]);

  const handleCopyRightToLeft = useCallback(async () => {
    if (!currentPath || rightSelectedPaths.size === 0) return;
    const paths = Array.from(rightSelectedPaths);
    const res = await mediaService.clipboardPaste(currentPath, paths, 'copy');
    if (res.ok) await refresh();
  }, [currentPath, rightSelectedPaths, refresh]);

  const handleMoveRightToLeft = useCallback(async () => {
    if (!currentPath || rightSelectedPaths.size === 0) return;
    const paths = Array.from(rightSelectedPaths);
    const res = await mediaService.clipboardPaste(currentPath, paths, 'move');
    if (res.ok) {
      await refresh();
      await refreshRightPane();
    }
  }, [currentPath, rightSelectedPaths, refresh, refreshRightPane]);

  const handleSwapPanes = useCallback(() => {
    const temp = currentPath;
    navigate(rightPath);
    setRightPath(temp);
  }, [currentPath, rightPath, navigate]);

  const handleMirrorPath = useCallback(() => {
    if (activePane === 'left') {
      setRightPath(currentPath);
    } else {
      navigate(rightPath);
    }
  }, [activePane, currentPath, rightPath, navigate]);

  const handleDuplicateSelected = useCallback(async (singleItem?: FsItem) => {
    const targets = singleItem ? [singleItem.fullPath] : Array.from(selectedPaths);
    if (targets.length === 0 && selectedPath) targets.push(selectedPath);
    if (targets.length === 0) return;

    for (const p of targets) {
      await mediaService.duplicateItem(p);
    }
    await refresh();
  }, [selectedPaths, selectedPath, refresh]);

  const handleDeleteSelected = useCallback(async (singleItem?: FsItem, permanent = false) => {
    const targets = singleItem ? [singleItem.fullPath] : Array.from(selectedPaths);
    if (targets.length === 0 && selectedPath) targets.push(selectedPath);
    if (targets.length === 0) return;

    if (permanent) {
      const ok = window.confirm(`Permanently delete ${targets.length} item(s)? This action cannot be undone.`);
      if (!ok) return;
    }

    const res = await mediaService.deleteItems(targets, permanent);
    if (res.ok) {
      handleClearSelection();
      await refresh();
    } else if (res.errors && res.errors.length > 0) {
      alert(`Delete failed: ${res.errors.join(', ')}`);
    }
  }, [selectedPaths, selectedPath, handleClearSelection, refresh]);

  const handleSetTag = useCallback(async (filePath: string, color: string | null) => {
    const res = await mediaService.setFileTag(filePath, color);
    if (res.ok) {
      setColorTags(prev => {
        const next = { ...prev };
        if (color) next[filePath] = color;
        else delete next[filePath];
        return next;
      });
    }
  }, []);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMouseMove = (ev: MouseEvent) => {
      const newW = Math.max(180, Math.min(450, startW + (ev.clientX - startX)));
      setSidebarWidth(newW);
    };
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const startInspectorResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    const onMouseMove = (ev: MouseEvent) => {
      const newW = Math.max(240, Math.min(600, startW - (ev.clientX - startX)));
      setInspectorWidth(newW);
    };
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  // Handle external open target (CLI arg or Explorer double-click)
  const handleOpenTarget = useCallback(async (target: string) => {
    if (!target) return;
    const clean = target.replace(/^["']|["']$/g, '');

    // 1. First probe disk stats using getItemsByPaths to accurately determine if it's a directory or a file
    try {
      const queried = await mediaService.getItemsByPaths([clean]);
      if (queried && queried.length > 0) {
        const item = queried[0];
        if (item.isDir) {
          // It's a folder! Navigate to it, dismiss any open viewer or quick look modals
          setActiveItem(null);
          setIsQuickLookOpen(false);
          await navigate(clean);
          return;
        } else {
          // It's a file! Navigate to parent directory, select item, open viewer only if media
          const lastSlash = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
          const parentDir = lastSlash !== -1 ? clean.substring(0, lastSlash) : clean;
          if (parentDir && parentDir !== clean) {
            await navigate(parentDir);
          }
          setSelectedPath(clean);
          setSelectedPaths(new Set([clean]));
          setSelectedItemState(item);
          const isMedia = isVideoExtension(item.ext) || isPhotoExtension(item.ext) || isRawExtension(item.ext);
          if (isMedia) {
            setActiveItem(item);
          } else {
            setActiveItem(null);
          }
          return;
        }
      }
    } catch (err) {
      console.warn('[handleOpenTarget] Probe error:', err);
    }

    // 2. Fallback heuristic for paths not yet on disk or remote
    const lastSlash = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
    const baseName = lastSlash !== -1 ? clean.substring(lastSlash + 1) : clean;
    const ext = (baseName.split('.').pop() || '').toLowerCase();
    const isMedia = isVideoExtension(ext) || isPhotoExtension(ext) || isAudioExtension(ext);

    if (isMedia) {
      const parentDir = clean.substring(0, lastSlash) || clean;
      if (parentDir && parentDir !== clean) {
        await navigate(parentDir);
        const itemObj: FsItem = {
          name: baseName,
          isDir: false,
          size: 0,
          mtime: Date.now(),
          ext,
          fullPath: clean
        };
        setSelectedPath(clean);
        setSelectedPaths(new Set([clean]));
        setSelectedItemState(itemObj);
        setActiveItem(itemObj);
      } else {
        navigate(clean);
      }
    } else {
      setActiveItem(null);
      setIsQuickLookOpen(false);
      navigate(clean);
    }
  }, [navigate]);

  const initialFileConsumedRef = useRef(false);

  useEffect(() => {
    if (!initialFileConsumedRef.current) {
      initialFileConsumedRef.current = true;
      mediaService.getInitialFile().then(target => {
        if (target) handleOpenTarget(target);
      });
    }

    const unsubscribe = mediaService.onOpenTarget(target => {
      if (target) handleOpenTarget(target);
    });

    return () => unsubscribe();
  }, [handleOpenTarget]);

  useEffect(() => {
    const api = (window as any).mediaViewerAPI || (window as any).electronAPI;
    if (api?.getInitialDualSync) {
      api.getInitialDualSync().then((cfg: any) => {
        if (cfg && (cfg.videoPath || cfg.photoPath)) {
          setDualSyncConfig(cfg);
        }
      }).catch(() => {});
    }

    if (api?.onOpenDualSync) {
      const unsub = api.onOpenDualSync((cfg: any) => {
        if (cfg) {
          setDualSyncConfig(cfg);
        }
      });
      return () => {
        if (typeof unsub === 'function') unsub();
      };
    }
  }, []);

  // Listen for direct in-app Premiere Pro Generator Overlay triggers (One Tap bypass)
  useEffect(() => {
    const handleOverlayEvent = (e: any) => {
      const detail = e.detail;
      if (detail && detail.folderPath) {
        const fPath = detail.folderPath;
        const fName = detail.folderName || fPath.split(/[\\/]/).filter(Boolean).pop() || 'Folder';
        setPreflightTarget({
          folderPath: fPath,
          folderName: fName,
          clipCount: undefined,
          duration: 0
        });
        setIsPreflightOpen(true);
      } else {
        handleOpenSequenceMaker(selectedItem);
      }
    };

    window.addEventListener('afm:open-premiere-overlay', handleOverlayEvent);
    return () => window.removeEventListener('afm:open-premiere-overlay', handleOverlayEvent);
  }, [selectedItem, handleOpenSequenceMaker]);

  // Listen for external OS drag-and-drop into the AFM window
  useEffect(() => {
    const unsub = mediaService.onExternalFileDrop(async (droppedPaths) => {
      if (!currentPath || !droppedPaths || droppedPaths.length === 0) return;
      const conflicts = await mediaService.checkPasteConflicts(currentPath, droppedPaths);
      let conflictMode: 'overwrite' | 'rename' = 'rename';
      if (conflicts.length > 0) {
        const overwrite = window.confirm(
          `${conflicts.length} item(s) already exist in this folder (e.g. "${conflicts[0]}").\n\nClick OK to Overwrite, or Cancel to Keep Both (auto-rename).`
        );
        conflictMode = overwrite ? 'overwrite' : 'rename';
      }
      await mediaService.clipboardPasteWithOptions(currentPath, droppedPaths, 'copy', conflictMode);
      refresh();
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [currentPath, refresh]);

  const handleItemOpen = useCallback((item: FsItem) => {
    if (item.isDir) {
      navigate(item.fullPath);
    } else if (isVideoExtension(item.ext) || isPhotoExtension(item.ext) || isRawExtension(item.ext)) {
      mediaService.openSeparatePlayer(item.fullPath);
    } else {
      mediaService.openExternal(item.fullPath);
    }
  }, [navigate]);

  // Global Keyboard Shortcuts (Native Mac Finder / Win Explorer)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      // Esc cancels rename or clears selection
      if (e.key === 'Escape') {
        if (renamingPath) {
          handleCancelRename();
          return;
        }
        if (isJumpPaletteOpen) {
          setIsJumpPaletteOpen(false);
          return;
        }
      }

      // If user is editing filename inline, do not intercept hotkeys
      if (isInput) return;

      // When Jump Palette is open, let it capture input
      if (isJumpPaletteOpen) return;

      // When Quick Look is open, delegate hotkeys to QuickLookModal and allow Space/Escape to dismiss
      if (isQuickLookOpen) {
        if (e.code === 'Space' || e.key === 'Escape') {
          e.preventDefault();
          setIsQuickLookOpen(false);
        }
        return;
      }

      // Spacebar -> QL-Win QuickLook (https://github.com/QL-Win/QuickLook.git) or AFM Quick Look
      if (e.code === 'Space') {
        e.preventDefault();
        const targetItem = selectedItem || (filteredItems.length > 0 ? filteredItems[0] : null);
        if (targetItem) {
          if (!selectedItem) {
            handleSelectItem(targetItem);
          }
          handleQuickLook(targetItem);
        }
      }

      // Ctrl / Cmd shortcuts
      if (e.ctrlKey || e.metaKey) {
        // Tab shortcuts
        if (e.key.toLowerCase() === 't') {
          e.preventDefault();
          handleNewTab();
          return;
        }
        if (e.key.toLowerCase() === 'w') {
          e.preventDefault();
          handleCloseTab(activeTabId);
          return;
        }

        // New folder (Ctrl+Shift+N)
        if (e.shiftKey && e.key.toLowerCase() === 'n') {
          e.preventDefault();
          handleCreateFolder();
          return;
        }

        // View mode hotkeys (Ctrl+1 to 4)
        if (e.key === '1') {
          e.preventDefault();
          setViewMode('grid');
        } else if (e.key === '2') {
          e.preventDefault();
          setViewMode('table');
        } else if (e.key === '3') {
          e.preventDefault();
          setViewMode('columns');
        } else if (e.key === '4') {
          e.preventDefault();
          setViewMode('gallery');
        } else if (e.key.toLowerCase() === 'i') {
          e.preventDefault();
          setIsInspectorOpen(prev => !prev);
        } else if (e.key === ',') {
          e.preventDefault();
          setIsSettingsModalOpen(true);
        } else if (e.key.toLowerCase() === 'c') {
          // Copy
          e.preventDefault();
          handleCopySelected();
        } else if (e.key.toLowerCase() === 'x') {
          // Cut
          e.preventDefault();
          handleCutSelected();
        } else if (e.key.toLowerCase() === 'v') {
          // Paste
          e.preventDefault();
          handlePaste();
        } else if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
          // Undo last file operation
          e.preventDefault();
          mediaService.undoLastFileOp().then(res => {
            if (res?.ok) refresh();
          });
        } else if (e.key.toLowerCase() === 'd') {
          // Duplicate
          e.preventDefault();
          handleDuplicateSelected();
        } else if (e.key.toLowerCase() === 'a') {
          // Select All
          e.preventDefault();
          setSelectedPaths(new Set(filteredItems.map(i => i.fullPath)));
        } else if (e.key.toLowerCase() === 'r') {
          // Cmd+R: Batch rename (when multiple selected) or Refresh
          e.preventDefault();
          if (selectedPaths.size > 1) {
            setIsBatchRenameOpen(true);
          } else {
            refresh();
          }
        } else if (e.altKey && e.key === '2') {
          // Cmd+Option+2 / Ctrl+Alt+2: Toggle Dual-Pane
          e.preventDefault();
          setIsDualPane(p => !p);
        } else if (e.key.toLowerCase() === 'p' || (e.shiftKey && e.key.toLowerCase() === 'g')) {
          // macOS Quick Jump Palette (Cmd+P) / Go to Folder (Cmd+Shift+G)
          e.preventDefault();
          setIsJumpPaletteOpen(true);
        } else if (e.key === 'ArrowUp') {
          // macOS Cmd+Up: Navigate to parent folder
          e.preventDefault();
          goUp();
        } else if (e.key === 'ArrowDown') {
          // macOS Cmd+Down: Open selected item/folder
          e.preventDefault();
          if (selectedItem) {
            handleItemOpen(selectedItem);
          }
        }
      }

      // F2 -> Inline Rename (single) or Batch Rename (multiple)
      if (e.key === 'F2') {
        e.preventDefault();
        if (selectedPaths.size > 1) {
          setIsBatchRenameOpen(true);
        } else {
          handleStartRename();
        }
      }

      // Delete -> Move to Recycle Bin (Delete) or Permanent (Shift+Delete)
      if (e.key === 'Delete') {
        e.preventDefault();
        handleDeleteSelected(undefined, e.shiftKey);
      }

      // Cmd/Ctrl+Shift+. -> Toggle Show Hidden Files
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '.' || e.key === '>')) {
        e.preventDefault();
        handleToggleShowHidden();
      }

      // Alt+Enter -> Open Full Properties Dialog
      if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        handleOpenProperties(selectedItem);
      }

      // F8 -> Open Premiere Pro Project Generator directly inside AFM as an overlay
      if (e.key === 'F8') {
        e.preventDefault();
        handleOpenSequenceMaker(selectedItem);
        return;
      }

      // Alt+Up -> Parent folder
      if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        goUp();
      }

      // Arrow keys navigation across items in current folder (when Quick Look is closed)
      if (!isQuickLookOpen && !activeItem && filteredItems.length > 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          const normSel = selectedPath ? selectedPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') : '';
          const curIdx = normSel ? filteredItems.findIndex(i => i.fullPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') === normSel) : -1;
          const nextIdx = (curIdx === -1 || curIdx >= filteredItems.length - 1) ? 0 : curIdx + 1;
          handleSelectItem(filteredItems[nextIdx]);
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const normSel = selectedPath ? selectedPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') : '';
          const curIdx = normSel ? filteredItems.findIndex(i => i.fullPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') === normSel) : -1;
          const prevIdx = curIdx <= 0 ? filteredItems.length - 1 : curIdx - 1;
          handleSelectItem(filteredItems[prevIdx]);
          return;
        }
      }

      // H or Alt+H toggles Hover Preview on/off
      if (
        !isInput &&
        !renamingPath &&
        (e.key === 'h' || e.key === 'H') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        handleToggleHoverPreview();
        return;
      }

      // Tab key navigation across files in folder
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !isQuickLookOpen && filteredItems.length > 0) {
        e.preventDefault();
        const normSel = selectedPath ? selectedPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') : '';
        const curIdx = normSel ? filteredItems.findIndex(i => i.fullPath.replace(/[\/\\]+/g, '/').toLowerCase().replace(/\/$/, '') === normSel) : -1;
        let nextIdx = 0;
        if (e.shiftKey) {
          nextIdx = curIdx > 0 ? curIdx - 1 : filteredItems.length - 1;
        } else {
          nextIdx = curIdx >= 0 && curIdx < filteredItems.length - 1 ? curIdx + 1 : 0;
        }
        handleSelectItem(filteredItems[nextIdx]);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    selectedItem,
    selectedPath,
    selectedPaths,
    filteredItems,
    isQuickLookOpen,
    activeItem,
    handleSelectItem,
    renamingPath,
    activeTabId,
    goUp,
    handleNewTab,
    handleCloseTab,
    handleCreateFolder,
    handleStartRename,
    handleCancelRename,
    handleCopySelected,
    handleCutSelected,
    handlePaste,
    handleDuplicateSelected,
    handleDeleteSelected,
    handleToggleShowHidden,
    handleOpenProperties,
    isJumpPaletteOpen,
    handleItemOpen,
    handleToggleHoverPreview
  ]);

  const handleChooseFolder = async () => {
    const folder = await mediaService.selectFolder();
    if (folder) navigate(folder);
  };

  const handleOpenSeparately = (item: FsItem) => {
    mediaService.openSeparatePlayer(item.fullPath);
  };

  const handleContextMenu = (e: React.MouseEvent, item: FsItem | null) => {
    e.preventDefault();
    if (item && !selectedPaths.has(item.fullPath)) {
      setSelectedPaths(new Set([item.fullPath]));
      setSelectedPath(item.fullPath);
      setSelectedItemState(item);
    }
    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      item
    });
  };

  const handleSortToggle = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const subfolders = useMemo(() => items.filter(i => i.isDir), [items]);

  if (dualSyncConfig) {
    return (
      <React.Suspense fallback={<div className="h-screen flex items-center justify-center text-sm text-[var(--mac-text-muted)]">Loading Dual Sync...</div>}>
        <DualSyncPanel
          config={dualSyncConfig}
          onClose={() => setDualSyncConfig(null)}
          onPreviewItem={(item) => setActiveItem(item)}
        />
      </React.Suspense>
    );
  }

  return (
    <div className="flex flex-col h-screen afm-canvas select-none overflow-hidden transition-colors duration-300 p-2.5 gap-2.5">
      {/* ── Top Floating Space Switcher (when 2+ spaces open) ── */}
      {tabs.length > 1 && (
        <ExplorerTabBar
          tabs={tabs}
          activeTabId={activeTabId}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onNewTab={handleNewTab}
        />
      )}

      {/* Top Windows Explorer + Mac Finder Hybrid Command Toolbar */}
      <ExplorerToolbar
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canGoUp={canGoUp}
        onGoBack={goBack}
        onGoForward={goForward}
        onGoUp={goUp}
        onRefresh={refresh}
        onGoHome={() => (quickAccess.length > 0 ? navigate(quickAccess[0].path) : drives.length > 0 && navigate(drives[0]))}
        currentPath={currentPath}
        breadcrumbs={breadcrumbs}
        onNavigateBreadcrumb={navigate}
        onNavigateDirectPath={navigate}
        search={search}
        onSearchChange={setSearch}
        viewMode={viewMode}
        onSetViewMode={setViewMode}
        sortField={sortField}
        sortOrder={sortOrder}
        onSetSort={handleSortToggle}
        isInspectorOpen={isInspectorOpen}
        onOpenProperties={() => handleOpenProperties(selectedItem)}
        onToggleInspector={handleToggleInspector}
        isSidebarVisible={isSidebarVisible}
        onToggleSidebar={() => setIsSidebarVisible(prev => !prev)}
        onChooseFolder={handleChooseFolder}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onOpenSequenceMaker={() => handleOpenSequenceMaker(selectedItem)}
        onOpenJumpPalette={() => setIsJumpPaletteOpen(true)}
        isDualPane={isDualPane}
        onToggleDualPane={() => setIsDualPane(p => !p)}
        onOpenBatchRename={() => setIsBatchRenameOpen(true)}
        isHoverPreviewEnabled={isHoverPreviewEnabled}
        onToggleHoverPreview={handleToggleHoverPreview}
        showHidden={showHidden}
        onToggleShowHidden={handleToggleShowHidden}
        density={density}
        onSetDensity={setDensity}
        // Pro CRUD Action Bar props
        onNewFolder={handleCreateFolder}
        onCut={() => handleCutSelected()}
        onCopy={() => handleCopySelected()}
        onPaste={handlePaste}
        onRename={handleStartRename}
        onDelete={() => handleDeleteSelected(undefined, false)}
        onDuplicate={() => handleDuplicateSelected()}
        selectedCount={selectedPaths.size}
        clipboardCount={clipboard ? clipboard.paths.length : 0}
        clipboardOp={clipboard?.operation || null}
      />

      {/* Path Bar at Top */}
      {currentPath && (
        <ExplorerPathBar
          currentPath={currentPath}
          onNavigate={navigate}
          onOpenJumpPalette={() => setIsJumpPaletteOpen(true)}
          onRefresh={refresh}
          viewMode={viewMode}
          onSetViewMode={setViewMode}
        />
      )}

      {/* Main Spatial Workspace with Floating Islands */}
      <div className="flex flex-1 min-h-0 relative gap-2">
        {/* Left Spatial Navigation Rail */}
        {isSidebarVisible && (
          <>
            <ExplorerSidebar
              quickAccess={quickAccess}
              drivesWithSpace={drivesWithSpace}
              currentPath={currentPath}
              filterCategory={filterCategory}
              onSetFilterCategory={setFilterCategory}
              onSelectPath={navigate}
              width={sidebarWidth}
              colorTags={colorTags}
              selectedTagColor={selectedTagColor}
              onSelectTagColor={setSelectedTagColor}
              smartFilter={smartFilter}
              onSelectSmartFilter={setSmartFilter}
              onDropItems={handleDropItemsToDir}
            />

            {/* Resizable Divider between Sidebar and Main Content */}
            <div
              onMouseDown={startSidebarResize}
              className="w-1 hover:w-1.5 rounded-full bg-transparent hover:bg-[var(--mac-accent)]/60 active:bg-[var(--mac-accent)] cursor-col-resize z-20 flex-shrink-0 transition-all"
              title="Drag to resize navigation rail"
            />
          </>
        )}

        {/* Content Island — Switchable between Grid, Table, Columns & Gallery */}
        <div
          onContextMenu={e => handleContextMenu(e, null)}
          className="flex-1 overflow-hidden flex flex-col rounded-2xl afm-island min-w-0 transition-colors duration-200"
        >
          {/* Active Tag Filter Indicator Bar (Apple macOS Finder Style) */}
          {selectedTagColor && (
            <div className="flex items-center justify-between px-4 py-2 bg-blue-500/10 dark:bg-blue-500/15 border-b border-blue-500/20 text-xs text-[var(--mac-text-primary)] select-none">
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: selectedTagColor }}
                  className="w-2.5 h-2.5 rounded-full ring-2 ring-white/60 shadow-xs flex-shrink-0"
                />
                <span className="font-semibold">
                  Tag: {APPLE_TAGS.find(t => t.color.toLowerCase() === selectedTagColor.toLowerCase())?.label || 'Selected Tag'}
                </span>
                <span className="text-[var(--mac-text-muted)] font-mono text-[11px]">
                  ({filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'})
                </span>
              </div>
              <button
                onClick={() => setSelectedTagColor(null)}
                className="flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300 hover:bg-black/5 dark:hover:bg-white/10 px-2 py-0.5 rounded-md transition-colors"
                title="Clear Tag Filter"
              >
                <X className="w-3.5 h-3.5" />
                <span>Show All Items</span>
              </button>
            </div>
          )}

          {/* Active Smart Search Filter Banner */}
          {smartFilter && (
            <div className="flex items-center justify-between px-4 py-2 bg-purple-500/10 dark:bg-purple-500/15 border-b border-purple-500/20 text-xs text-[var(--mac-text-primary)] select-none">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500 ring-2 ring-purple-300 shadow-xs flex-shrink-0" />
                <span className="font-semibold">
                  Smart Search:{' '}
                  {smartFilter === 'hfr'
                    ? 'High Frame Rate (60+ fps / Slow-Mo)'
                    : smartFilter === 'raw'
                    ? 'RAW Stills (.CR3, .ARW, .DNG, .NEF)'
                    : smartFilter === 'recent'
                    ? 'Recent Shoots (Last 48 Hours)'
                    : 'Large Media Clips (> 2 GB)'}
                </span>
                <span className="text-[var(--mac-text-muted)] font-mono text-[11px]">
                  ({filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'})
                </span>
              </div>
              <button
                onClick={() => setSmartFilter(null)}
                className="flex items-center gap-1 text-[11px] font-semibold text-purple-400 hover:text-purple-300 hover:bg-black/5 dark:hover:bg-white/10 px-2 py-0.5 rounded-md transition-colors"
                title="Clear Smart Search Filter"
              >
                <X className="w-3.5 h-3.5" />
                <span>Show All Items</span>
              </button>
            </div>
          )}

          {!currentPath ? (
            <div className="flex-1 overflow-y-auto p-8 flex flex-col items-center justify-center">
              <div className="w-full max-w-3xl space-y-8">
                {/* This PC Header */}
                <div className="text-center space-y-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--mac-accent)]/12 border border-[var(--mac-accent)]/30 text-[var(--mac-accent)] text-[11px] font-semibold tracking-wide">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--mac-accent)] animate-pulse" />
                    THIS PC
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--mac-text-primary)]">
                    This PC — Devices &amp; Drives
                  </h1>
                  <p className="text-xs sm:text-sm text-[var(--mac-text-secondary)] max-w-md mx-auto">
                    Select a storage volume or pinned space below, or press <span className="font-mono px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 text-[var(--mac-text-primary)]">Ctrl+P</span> to jump anywhere.
                  </p>
                </div>

                {/* Storage Volumes Bento Grid */}
                {drivesWithSpace.length > 0 && (
                  <div>
                    <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--mac-text-muted)] mb-2.5 px-1">
                      Storage Volumes
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                      {drivesWithSpace.map(d => {
                        const freeGb = Math.round(d.free / 1073741824);
                        const totalGb = Math.round(d.total / 1073741824);
                        const barCls =
                          d.usedPercent > 90
                            ? 'bg-gradient-to-r from-orange-500 via-red-500 to-rose-600'
                            : d.usedPercent > 75
                            ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-red-500'
                            : 'bg-[var(--mac-accent)]';
                        return (
                          <button
                            key={d.drive}
                            onClick={() => navigate(d.drive)}
                            className="group text-left p-4 rounded-2xl mac-card border border-[var(--mac-border)] hover:border-[var(--mac-accent)]/60 hover:-translate-y-0.5 transition-all"
                          >
                            <div className="flex items-center justify-between mb-3">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-xl bg-[var(--mac-accent)]/12 border border-[var(--mac-accent)]/25 flex items-center justify-center text-[var(--mac-accent)]">
                                  <HardDrive className="w-4 h-4" />
                                </div>
                                <span className="font-display font-bold text-base text-[var(--mac-text-primary)] group-hover:text-[var(--mac-accent)] transition-colors">
                                  {d.drive.replace(/\\/g, '')}
                                </span>
                              </div>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--mac-accent)]/12 text-[var(--mac-accent)] font-semibold">
                                {Math.round(d.usedPercent)}% used
                              </span>
                            </div>
                            {d.total > 0 && (
                              <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden mb-2">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${barCls}`}
                                  style={{ width: `${d.usedPercent}%` }}
                                />
                              </div>
                            )}
                            <div className="text-[11px] font-mono text-[var(--mac-text-muted)]">
                              {d.total > 0 ? `${freeGb} GB free of ${totalGb} GB` : 'Local Volume'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pinned Spaces Grid */}
                {quickAccess.length > 0 && (
                  <div>
                    <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[var(--mac-text-muted)] mb-2.5 px-1">
                      Pinned Spaces
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {quickAccess.map(q => (
                        <button
                          key={q.path}
                          onClick={() => navigate(q.path)}
                          className="group flex items-center gap-3 px-3.5 py-2.5 rounded-xl mac-card border border-[var(--mac-border)] hover:border-[var(--mac-accent)]/50 hover:-translate-y-0.5 text-left transition-all"
                        >
                          <Folder className="w-4 h-4 text-[var(--mac-accent)] shrink-0" />
                          <span className="text-xs font-semibold text-[var(--mac-text-primary)] group-hover:text-[var(--mac-accent)] truncate">
                            {q.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : isDualPane ? (
            <DualPaneSplitView
              leftPath={currentPath}
              leftItems={filteredItems}
              leftLoading={loading}
              leftSelectedPath={selectedPath}
              leftSelectedPaths={selectedPaths}
              onSelectLeftItem={handleSelectItem}
              onOpenLeftItem={handleItemOpen}
              onNavigateLeft={navigate}
              rightPath={rightPath}
              rightItems={rightItems}
              rightLoading={rightLoading}
              rightSelectedPath={rightSelectedPath}
              rightSelectedPaths={rightSelectedPaths}
              onSelectRightItem={(item) => {
                setRightSelectedPath(item.fullPath);
                setRightSelectedPaths(new Set([item.fullPath]));
              }}
              onOpenRightItem={handleItemOpen}
              onNavigateRight={setRightPath}
              activePane={activePane}
              onSetActivePane={setActivePane}
              onCopyLeftToRight={handleCopyLeftToRight}
              onMoveLeftToRight={handleMoveLeftToRight}
              onCopyRightToLeft={handleCopyRightToLeft}
              onMoveRightToLeft={handleMoveRightToLeft}
              onMirrorPath={handleMirrorPath}
              onSwapPanes={handleSwapPanes}
              onDropItems={handleDropItemsToDir}
              viewMode={viewMode}
              density={density}
              colorTags={colorTags}
              isHoverPreviewEnabled={isHoverPreviewEnabled}
              onContextMenu={handleContextMenu}
              onHoverStart={handleHoverStart}
              onHoverEnd={handleHoverEnd}
            />
          ) : loading ? (
            <div className="flex items-center justify-center h-full text-gray-500 text-sm">
              <RefreshCw className="w-5 h-5 animate-spin mr-2" /> Loading assets...
            </div>
          ) : filteredItems.length === 0 && !deepSearchResults ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-500 gap-3">
              <p className="text-sm">
                {selectedTagColor
                  ? 'No files or folders tagged with this color'
                  : search.trim()
                  ? `No matches for "${search.trim()}" in this folder`
                  : 'No media files in this folder'}
              </p>
              {search.trim() && currentPath && (
                <button
                  disabled={isDeepSearching}
                  onClick={async () => {
                    setIsDeepSearching(true);
                    const found = await mediaService.deepSearchDir(currentPath, search.trim(), 200);
                    setDeepSearchResults(found);
                    setIsDeepSearching(false);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[var(--mac-accent)]/15 hover:bg-[var(--mac-accent)]/25 text-[var(--mac-accent)] border border-[var(--mac-accent)]/35 text-xs font-semibold transition-colors"
                >
                  {isDeepSearching ? 'Scanning subfolders...' : 'Scan Subfolders Deeply'}
                </button>
              )}
              {selectedTagColor && (
                <button
                  onClick={() => setSelectedTagColor(null)}
                  className="text-xs text-[var(--mac-accent)] hover:underline font-medium"
                >
                  Clear tag filter and show all items
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="flex-1 overflow-hidden flex flex-col">
              {deepSearchResults && (
                <div className="mx-4 mt-4 mb-1 px-3 py-1.5 rounded-xl bg-[var(--mac-accent)]/10 border border-[var(--mac-accent)]/25 flex items-center justify-between text-xs">
                  <span className="text-[var(--mac-text-primary)] font-medium">
                    Deep Search: {deepSearchResults.length} matches across subfolders
                  </span>
                  <button
                    onClick={() => setDeepSearchResults(null)}
                    className="text-[var(--mac-accent)] hover:underline font-semibold"
                  >
                    Clear Deep Search
                  </button>
                </div>
              )}
              <ExplorerGrid
                items={deepSearchResults ?? filteredItems}
                selectedPath={selectedPath}
                selectedPaths={selectedPaths}
                cutPaths={cutPaths}
                renamingPath={renamingPath}
                colorTags={colorTags}
                density={density}
                onSelectItem={handleSelectItem}
                onOpenItem={handleItemOpen}
                onContextMenu={handleContextMenu}
                onCommitRename={handleCommitRename}
                onCancelRename={handleCancelRename}
                onClearSelection={handleClearSelection}
                onSelectMultiple={handleSelectMultiple}
                onDropItems={handleDropItemsToDir}
                onSpringOpenFolder={navigate}
                isHoverPreviewEnabled={isHoverPreviewEnabled}
                onHoverStart={handleHoverStart}
                onHoverEnd={handleHoverEnd}
              />
            </div>
          ) : viewMode === 'table' ? (
            <div className="flex-1 overflow-hidden p-4">
              <ExplorerTable
                items={filteredItems}
                selectedPath={selectedPath}
                selectedPaths={selectedPaths}
                sortField={sortField}
                sortOrder={sortOrder}
                onSetSort={handleSortToggle}
                onClearSelection={handleClearSelection}
                onSelectMultiple={handleSelectMultiple}
                cutPaths={cutPaths}
                renamingPath={renamingPath}
                colorTags={colorTags}
                isHoverPreviewEnabled={isHoverPreviewEnabled}
                onSelectItem={handleSelectItem}
                onOpenItem={handleItemOpen}
                onQuickLook={handleQuickLook}
                onContextMenu={handleContextMenu}
                onCommitRename={handleCommitRename}
                onCancelRename={handleCancelRename}
                onDropItems={handleDropItemsToDir}
                onSpringOpenFolder={navigate}
                onHoverStart={handleHoverStart}
                onHoverEnd={handleHoverEnd}
              />
            </div>
          ) : viewMode === 'columns' ? (
            <div className="flex-1 overflow-hidden">
              <ExplorerColumns
                currentPath={currentPath}
                initialItems={filteredItems}
                selectedPaths={selectedPaths}
                cutPaths={cutPaths}
                colorTags={colorTags}
                selectedTagColor={selectedTagColor}
                isInspectorOpen={isInspectorOpen}
                onSelectItem={handleSelectItem}
                onOpenItem={handleItemOpen}
                onQuickLook={handleQuickLook}
                onContextMenu={handleContextMenu}
                onClearSelection={handleClearSelection}
                onSelectMultiple={handleSelectMultiple}
                onDropItems={handleDropItemsToDir}
                onSpringOpenFolder={navigate}
                onHoverStart={handleHoverStart}
                onHoverEnd={handleHoverEnd}
              />
            </div>
          ) : (
            <div className="flex-1 overflow-hidden">
              <ExplorerGallery
                items={filteredItems}
                selectedItem={selectedItem}
                onSelectItem={handleSelectItem}
                onOpenViewer={handleOpenSeparately}
                onContextMenu={handleContextMenu}
              />
            </div>
          )}
        </div>

        {/* Resizable Divider between Main Content and Inspector */}
        {isInspectorOpen && (
          <div
            onMouseDown={startInspectorResize}
            className="w-1 hover:w-1.5 rounded-full bg-transparent hover:bg-[var(--mac-accent)]/60 active:bg-[var(--mac-accent)] cursor-col-resize z-20 flex-shrink-0 transition-all"
            title="Drag to resize inspector panel"
          />
        )}

        {/* Collapsible Right Inspector / Details Pane */}
        {isInspectorOpen && (
          <ExplorerInspector
            item={selectedItem}
            currentPath={currentPath}
            width={inspectorWidth}
            onClose={handleCloseInspector}
            onOpenViewer={handleOpenSeparately}
            onQuickLook={handleQuickLook}
          />
        )}
      </div>

      {/* Windows / macOS Explorer Right-Click Context Menu */}
      <ExplorerContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(prev => ({ ...prev, isOpen: false }))}
        onOpen={handleItemOpen}
        onOpenSeparately={handleOpenSeparately}
        onQuickLook={handleQuickLook}
        onShowInExplorer={p => mediaService.openInExplorer(p)}
        onCopyPath={p => navigator.clipboard.writeText(p)}
        onInspect={item => {
          handleSelectItem(item);
          handleOpenProperties(item);
        }}
        onOpenProperties={handleOpenProperties}
        onRefresh={refresh}
        onNewFolder={handleCreateFolder}
        onToggleHidden={handleToggleShowHidden}
        showHidden={showHidden}
        currentFolderItem={currentPath ? {
          name: currentPath.split(/[\\/]/).filter(Boolean).pop() || currentPath,
          isDir: true,
          size: 0,
          mtime: Date.now(),
          ext: '',
          fullPath: currentPath
        } : null}
        onCut={item => handleCutSelected(item)}
        onCopy={item => handleCopySelected(item)}
        onPaste={handlePaste}
        onDuplicate={item => handleDuplicateSelected(item)}
        onRename={item => setRenamingPath(item.fullPath)}
        onDelete={(item, permanent) => handleDeleteSelected(item, permanent)}
        onSetColorTag={handleSetTag}
        currentColorTag={contextMenu.item ? colorTags[contextMenu.item.fullPath] : null}
        canPaste={Boolean(clipboard && clipboard.paths.length > 0)}
        onOpenSequenceMaker={handleOpenSequenceMaker}
        onOpenBatchRename={() => setIsBatchRenameOpen(true)}
        selectedCount={selectedPaths.size}
      />


      {/* One Tap Sequence Maker & Preflight Modal */}
      {preflightTarget && (
        <React.Suspense fallback={null}>
          <PremierePreflightModal
            isOpen={isPreflightOpen}
            onClose={() => setIsPreflightOpen(false)}
            folderPath={preflightTarget.folderPath}
            folderName={preflightTarget.folderName}
            videoClipCount={preflightTarget.clipCount}
            cumulativeDuration={preflightTarget.duration}
            onSuccess={() => {
              refresh();
            }}
          />
        </React.Suspense>
      )}
      {/* Full File / Folder Properties Modal */}
      <PropertiesModal
        item={propertiesItem}
        isOpen={isPropertiesOpen}
        onClose={() => setIsPropertiesOpen(false)}
        onOpenPlayer={handleOpenSeparately}
      />

      {/* macOS Quick Look Spacebar Modal */}
      <QuickLookModal
        item={selectedItem}
        items={filteredItems}
        isOpen={isQuickLookOpen}
        onClose={() => setIsQuickLookOpen(false)}
        onOpenViewer={handleOpenSeparately}
        onNavigate={handleSelectItem}
      />

      {/* Fullscreen HD Media Inspection Modal */}
      {activeItem && (
        <FullscreenViewer
          item={activeItem}
          items={filteredItems}
          onClose={() => setActiveItem(null)}
          onNavigate={target => {
            handleSelectItem(target);
            setActiveItem(target);
          }}
        />
      )}

      {/* Windows Default Apps Setup Modal */}
      <DefaultAppsModal
        isOpen={isDefaultAppsModalOpen}
        onClose={() => setIsDefaultAppsModalOpen(false)}
      />

      {/* macOS Preferences / Settings Modal */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        defaultViewMode={viewMode}
        onSetDefaultViewMode={setViewMode}
        onOpenDefaultAppsModal={() => setIsDefaultAppsModalOpen(true)}
        showHidden={showHidden}
        onToggleShowHidden={handleToggleShowHidden}
        isHoverPreviewEnabled={isHoverPreviewEnabled}
        onToggleHoverPreview={handleToggleHoverPreview}
      />

      {/* macOS Spotlight / Fuzzy Quick Jump Palette (Cmd+P / Ctrl+P / Cmd+Shift+G) */}
      <FuzzyJumpPalette
        isOpen={isJumpPaletteOpen}
        onClose={() => setIsJumpPaletteOpen(false)}
        currentPath={currentPath}
        currentItems={filteredItems}
        quickAccess={quickAccess}
        drivesWithSpace={drivesWithSpace}
        onNavigate={navigate}
        onOpenItem={handleItemOpen}
      />

      {/* Batch Renaming Modal (macOS Finder & NLE Style) */}
      <BatchRenameModal
        isOpen={isBatchRenameOpen}
        onClose={() => setIsBatchRenameOpen(false)}
        items={selectedItemsList}
        onSuccess={() => {
          refresh();
          if (isDualPane) refreshRightPane();
        }}
      />

      {/* Floating macOS Hover Media Preview Popover */}
      <HoverMediaPreview
        item={hoverItem}
        anchorRect={hoverAnchorRect}
        isOpen={Boolean(isHoverPreviewEnabled && hoverItem && hoverAnchorRect && !isQuickLookOpen && !activeItem && !isPropertiesOpen)}
        onClose={() => {
          setHoverItem(null);
          setHoverAnchorRect(null);
        }}
        onOpenQuickLook={handleQuickLook}
        onOpenItem={handleItemOpen}
        onMouseEnterPopover={() => {
          isHoverPopoverHoveredRef.current = true;
          if (hoverLeaveTimerRef.current) {
            clearTimeout(hoverLeaveTimerRef.current);
            hoverLeaveTimerRef.current = null;
          }
        }}
        onMouseLeavePopover={() => {
          isHoverPopoverHoveredRef.current = false;
          handleHoverEnd();
        }}
      />

      {hoverToast && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full afm-capsule text-xs font-semibold text-[var(--mac-text-primary)] flex items-center gap-2 pointer-events-none shadow-xl">
          <span
            className={`w-2 h-2 rounded-full ${
              hoverToast === 'on' ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-rose-400'
            }`}
          />
          <span>Hover Preview {hoverToast === 'on' ? 'ON' : 'OFF'}</span>
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 text-[var(--mac-text-muted)]">
            H
          </kbd>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const queryParams = new URLSearchParams(window.location.search);
  const isPlayerWindow = queryParams.get('player') === '1';
  const playerFile = queryParams.get('file');

  if (isPlayerWindow && playerFile) {
    return <MacStandaloneMediaPlayer filePath={playerFile} />;
  }

  return <MainFileManagerApp />;
}

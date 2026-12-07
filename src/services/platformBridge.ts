import type { FsItem, MediaViewerAPI } from '../types/media';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface ExtendedPlatformAPI extends MediaViewerAPI {
  prproj?: {
    getTemplateStatus: () => Promise<any>;
    scanSubfolders: (params: any) => Promise<any>;
    scan: (params: any) => Promise<any>;
    generate: (params: any) => Promise<any>;
    generateRelinkManifest: (params: any) => Promise<any>;
    onProgress: (cb: (data: any) => void) => () => void;
    onSetParentFolder: (cb: (payload: any) => void) => () => void;
    removeListeners: () => void;
  };
  dialog?: {
    openFolder: (opts?: any) => Promise<any>;
    openFile: (opts?: any) => Promise<any>;
  };
  shell?: {
    openFolder: (p: string) => Promise<any>;
    openExternal: (url: string) => Promise<any>;
  };
  getInitialDualSync?: () => Promise<any>;
  clearInitialDualSync?: () => Promise<any>;
  onOpenDualSync?: (cb: (config: any) => void) => () => void;
  listDirStream?: (dirPath: string, onChunk: (items: FsItem[]) => void) => Promise<number>;
  watchDir?: (dirPath: string) => Promise<void>;
  onFsChanged?: (cb: (dirPath: string) => void) => () => void;
  searchFuzzyIndex?: (query: string, limit?: number) => Promise<Array<{ path: string; name: string; isDir: boolean; visitCount: number; lastSeenAt: number }>>;
  requestThumbnailsBatch?: (paths: string[]) => Promise<void>;
  onThumbReady?: (cb: (payload: { filePath: string; thumbPath: string }) => void) => () => void;
  readDocPreview?: (filePath: string) => Promise<{ ok: boolean; content?: string; lineCount?: number; isTruncated?: boolean; totalBytes?: number; error?: string }>;
  deepSearchDir?: (dirPath: string, query: string, maxResults?: number) => Promise<FsItem[]>;
  listArchiveContents?: (archivePath: string) => Promise<{ ok: boolean; entries: string[]; totalCount: number; error?: string }>;
  extractArchive?: (archivePath: string, destDir?: string) => Promise<{ ok: boolean; destDir?: string; error?: string }>;
  openInTerminal?: (dirPath: string) => Promise<boolean>;
  setOsClipboardFiles?: (paths: string[], isCut: boolean) => Promise<boolean>;
  getOsClipboardFiles?: () => Promise<{ paths: string[]; operation: 'copy' | 'move' }>;
  checkPasteConflicts?: (targetDir: string, sourcePaths: string[]) => Promise<string[]>;
  clipboardPasteWithOptions?: (
    targetDir: string,
    sourcePaths: string[],
    operation: 'copy' | 'move',
    conflictMode?: 'rename' | 'overwrite' | 'skip'
  ) => Promise<{ ok: boolean; pastedCount: number; errors?: string[] }>;
  onPasteProgress?: (cb: (prog: { current: number; total: number; fileName: string; percent: number }) => void) => () => void;
  undoLastFileOp?: () => Promise<{ ok: boolean; opType?: string; error?: string }>;
  openWithDialog?: (filePath: string) => Promise<boolean>;
  openRecycleBin?: () => Promise<boolean>;
  emptyRecycleBin?: () => Promise<boolean>;
  getFolderStatsRecursive?: (folderPath: string) => Promise<{ ok: boolean; totalBytes: number; fileCount: number; folderCount: number }>;
  onExternalFileDrop?: (cb: (paths: string[]) => void) => () => void;
}

let cachedTauriApi: ExtendedPlatformAPI | null = null;

export async function createTauriPlatformApi(): Promise<ExtendedPlatformAPI> {
  if (cachedTauriApi) return cachedTauriApi;

  const { invoke, Channel } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');
  const { getCurrentWindow } = await import('@tauri-apps/api/window');

  const prprojProgressListeners = new Set<(data: any) => void>();

  const createSyncListener = <T,>(eventName: string, cb: (payload: T) => void): (() => void) => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    listen<T>(eventName, (event) => {
      if (!cancelled) cb(event.payload);
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  };

  // Forward backend prproj:progress events to registered listeners
  listen<any>('prproj:progress', (event) => {
    prprojProgressListeners.forEach((cb) => {
      try {
        cb(event.payload);
      } catch {}
    });
  }).catch(() => {});

  const api: ExtendedPlatformAPI = {
    listDir: async (dirPath: string): Promise<FsItem[]> => {
      const items: FsItem[] = [];
      const onChunk = new Channel<FsItem[]>();
      onChunk.onmessage = (chunk) => {
        if (Array.isArray(chunk)) {
          items.push(...chunk);
        }
      };
      await invoke('list_dir_stream', { dirPath, onChunk });
      return items;
    },
    listDirStream: async (dirPath: string, onChunkCb: (items: FsItem[]) => void): Promise<number> => {
      const onChunk = new Channel<FsItem[]>();
      onChunk.onmessage = (chunk) => {
        if (Array.isArray(chunk) && chunk.length > 0) {
          onChunkCb(chunk);
        }
      };
      return invoke<number>('list_dir_stream', { dirPath, onChunk });
    },
    watchDir: (dirPath: string) => invoke('watch_dir', { dirPath }),
    onFsChanged: (cb: (dirPath: string) => void) => createSyncListener<string>('fs:changed', cb),
    searchFuzzyIndex: (query: string, limit?: number) => invoke('search_fuzzy_index', { query, limit }),
    requestThumbnailsBatch: (paths: string[]) => invoke('request_thumbnails_batch', { paths }),
    onThumbReady: (cb: (payload: { filePath: string; thumbPath: string }) => void) =>
      createSyncListener<{ filePath: string; thumbPath: string }>('thumb:ready', cb),
    getDrives: () => invoke('get_drives'),
    getDrivesWithSpace: () => invoke('get_drives_with_space'),
    getQuickAccess: () => invoke('get_quick_access'),
    readImageBase64: (filePath: string) => invoke('read_image_base64', { filePath }),
    readTextFile: (filePath: string, maxBytes?: number) => invoke('read_text_file', { filePath, maxBytes }),
    readDocPreview: (filePath: string) => invoke('read_doc_preview', { filePath }),
    deepSearchDir: (dirPath: string, query: string, maxResults?: number) =>
      invoke('deep_search_dir', { dirPath, query, maxResults }),
    listArchiveContents: (archivePath: string) => invoke('list_archive_contents', { archivePath }),
    extractArchive: (archivePath: string, destDir?: string) => invoke('extract_archive', { archivePath, destDir }),
    openInTerminal: (dirPath: string) => invoke('open_in_terminal', { dirPath }),
    setOsClipboardFiles: (paths: string[], isCut: boolean) => invoke('set_os_clipboard_files', { paths, isCut }),
    getOsClipboardFiles: () => invoke('get_os_clipboard_files'),
    checkPasteConflicts: (targetDir: string, sourcePaths: string[]) =>
      invoke('check_paste_conflicts', { targetDir, sourcePaths }),
    clipboardPasteWithOptions: (
      targetDir: string,
      sourcePaths: string[],
      operation: 'copy' | 'move',
      conflictMode?: 'rename' | 'overwrite' | 'skip'
    ) => invoke('clipboard_paste_with_options', { targetDir, sourcePaths, operation, conflictMode }),
    onPasteProgress: (cb: (prog: { current: number; total: number; fileName: string; percent: number }) => void) =>
      createSyncListener<{ current: number; total: number; fileName: string; percent: number }>('fs:pasteProgress', cb),
    undoLastFileOp: () => invoke('undo_last_file_op'),
    openWithDialog: (filePath: string) => invoke('open_with_dialog', { filePath }),
    openRecycleBin: () => invoke('open_recycle_bin'),
    emptyRecycleBin: () => invoke('empty_recycle_bin'),
    getFolderStatsRecursive: (folderPath: string) => invoke('get_folder_stats_recursive', { folderPath }),
    onExternalFileDrop: (cb: (paths: string[]) => void) => {
      let unlisten: (() => void) | null = null;
      let cancelled = false;
      getCurrentWindow()
        .onDragDropEvent((event) => {
          if (!cancelled && event.payload.type === 'drop' && Array.isArray(event.payload.paths)) {
            cb(event.payload.paths);
          }
        })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => {});
      return () => {
        cancelled = true;
        if (unlisten) unlisten();
      };
    },
    selectFolder: () => invoke('select_folder'),
    saveSnapshot: (dataUrl: string, defaultName: string) => invoke('save_snapshot', { dataUrl, defaultName }),
    openInExplorer: (filePath: string) => invoke('open_in_explorer', { filePath }),
    openExternal: (filePath: string) => invoke('open_external', { filePath }),
    getInitialFile: () => invoke('get_initial_file'),
    getVideoMetadata: (filePath: string) => invoke('get_video_metadata', { filePath }),
    getVideoDuration: (filePath: string) => invoke('get_video_duration', { filePath }),
    toLocalResourceUrl: (filePath: string) => {
      const normalized = filePath.replace(/\\/g, '/').replace(/^\//, '');
      return `http://local-resource.localhost/${encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
    },
    onOpenTarget: (cb: (targetPath: string) => void) => createSyncListener<string>('media:openTarget', cb),
    registerDefaultViewer: (categories: ('videos' | 'photos')[]) => invoke('register_default_viewer', { categories }),
    checkDefaultStatus: () => invoke('check_default_status'),
    unregisterDefaultViewer: () => invoke('unregister_default_viewer'),
    openWindowsDefaultAppsSettings: () => invoke('open_windows_default_apps_settings'),
    parsePsd: (filePath: string) => invoke('parse_psd', { filePath }),
    parsePrproj: (filePath: string) => invoke('parse_prproj', { filePath }),
    minimizeWindow: () => {
      getCurrentWindow().minimize().catch(() => {});
    },
    maximizeWindow: () => {
      getCurrentWindow().toggleMaximize().catch(() => {});
    },
    closeWindow: () => {
      getCurrentWindow().close().catch(() => {});
    },
    analyzeAfmFolder: (folderPath: string) => invoke('analyze_afm_folder', { folderPath }),
    setAfmStage: (folderPath: string, stage: string) => invoke('set_afm_stage', { folderPath, stage }),
    generatePremiereProject: (payload: any) => invoke('generate_premiere_project', { payload }),
    getSubfoldersPreflight: (folderPath: string) => invoke('get_subfolders_preflight', { folderPath }),
    openOneTap: (targetPath?: string) => invoke('open_one_tap', { targetPath }),
    sendToTitleAdder: (folderPath: string) => invoke('send_to_title_adder', { folderPath }),
    openSeparatePlayer: (filePath: string) => invoke('open_separate_player', { filePath }),
    getTaskTrackerStats: (dateSession: string, safarName?: string) =>
      invoke('get_task_tracker_stats', { dateSession, safarName }),
    verifyBackupSync: (folderPath: string, targetBackupDir: string) =>
      invoke('verify_backup_sync', { folderPath, targetBackupDir }),
    separatePhotosAndVideos: (sourceDir: string, destDir?: string, mode?: 'copy' | 'move') =>
      invoke('separate_photos_and_videos', { sourceDir, destDir, mode }),
    dispatchAmbientEvent: (payload: { title: string; message: string; sound?: boolean }) =>
      invoke('dispatch_ambient_event', { payload }),
    getDiskHealth: (drivePath: string) => invoke('get_disk_health', { drivePath }),
    createFolder: (parentDir: string, customName?: string) => invoke('create_folder', { parentDir, customName }),
    createFile: (parentDir: string, fileName?: string, defaultContent?: string) =>
      invoke('create_file', { parentDir, fileName, defaultContent }),
    renameItem: (oldPath: string, newName: string) => invoke('rename_item', { oldPath, newName }),
    batchRename: (items: { oldPath: string; newName: string }[]) => invoke('batch_rename', { items }),
    undoBatchRename: (historyId?: string) => invoke('undo_batch_rename', { historyId }),
    getSiblingMediaFiles: (filePath: string) => invoke('get_sibling_media_files', { filePath }),
    quickLook: (filePath: string) => invoke('quick_look', { filePath }),
    isQuickLookAvailable: () => invoke('is_quick_look_available'),
    deleteItems: (filePaths: string[], permanent?: boolean) => invoke('delete_items', { filePaths, permanent }),
    clipboardPaste: (targetDir: string, sourcePaths: string[], operation: 'copy' | 'move') =>
      invoke('clipboard_paste', { targetDir, sourcePaths, operation }),
    duplicateItem: (sourcePath: string) => invoke('duplicate_item', { sourcePath }),
    getItemsByPaths: (filePaths: string[]) => invoke('get_items_by_paths', { filePaths }),
    getFileTags: () => invoke('get_file_tags'),
    setFileTag: (filePath: string, tagColor: string | null) => invoke('set_file_tag', { filePath, tagColor }),
    userProfile: {
      load: () => invoke('load_user_profile'),
    },
    getEcosystemUser: () => invoke('load_user_profile'),
    getInitialDualSync: () => invoke('get_initial_dual_sync'),
    clearInitialDualSync: () => invoke('clear_initial_dual_sync'),
    onOpenDualSync: (cb: (config: any) => void) => createSyncListener<any>('afm:openDualSync', cb),
    prproj: {
      getTemplateStatus: () => invoke('prproj_get_template_status'),
      scanSubfolders: (params: any) => invoke('prproj_scan_subfolders', { params }),
      scan: (params: any) => invoke('prproj_scan', { params }),
      generate: async (params: any) => {
        const onProgress = new Channel<any>();
        onProgress.onmessage = (data) => {
          prprojProgressListeners.forEach((cb) => {
            try {
              cb(data);
            } catch {}
          });
        };
        return invoke('prproj_generate', { params, onProgress });
      },
      generateRelinkManifest: (params: any) => invoke('prproj_generate_relink_manifest', { params }),
      onProgress: (cb: (data: any) => void) => {
        prprojProgressListeners.add(cb);
        return () => {
          prprojProgressListeners.delete(cb);
        };
      },
      onSetParentFolder: (cb: (payload: any) => void) => createSyncListener<any>('prproj:set-parent-folder', cb),
      removeListeners: () => {
        prprojProgressListeners.clear();
      },
    },
    dialog: {
      openFolder: (opts?: any) => invoke('dialog_open_folder', { opts }),
      openFile: (opts?: any) => invoke('dialog_open_file', { opts }),
    },
    shell: {
      openFolder: (p: string) => invoke('open_in_explorer', { filePath: p }),
      openExternal: (url: string) => invoke('open_external', { filePath: url }),
    },
  };

  cachedTauriApi = api;
  return api;
}

export async function getPlatformApi(): Promise<ExtendedPlatformAPI> {
  if (!isTauri()) {
    return ((window as any).mediaViewerAPI || (window as any).electronAPI || (window as any).api) as ExtendedPlatformAPI;
  }
  return createTauriPlatformApi();
}

export function getPlatformApiSync(): ExtendedPlatformAPI | undefined {
  if (isTauri() && cachedTauriApi) return cachedTauriApi;
  return ((window as any).mediaViewerAPI || (window as any).electronAPI || (window as any).api) as
    | ExtendedPlatformAPI
    | undefined;
}

export async function initPlatformBridge(): Promise<void> {
  if (!isTauri()) return;
  const api = await createTauriPlatformApi();
  (window as any).mediaViewerAPI = api;
  (window as any).electronAPI = api;
  (window as any).api = api;
}

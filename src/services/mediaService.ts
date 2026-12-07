import { FsItem, MediaViewerAPI } from '../types';
import { getPlatformApiSync } from './platformBridge';

const getApi = (): MediaViewerAPI | undefined => getPlatformApiSync();

export const mediaService = {
  async listDir(dirPath: string): Promise<FsItem[]> {
    const api = getApi();
    if (!api?.listDir) return [];
    return api.listDir(dirPath);
  },

  async listDirStream(dirPath: string, onChunk: (items: FsItem[]) => void): Promise<number> {
    const api = getApi() as any;
    if (api?.listDirStream) {
      return api.listDirStream(dirPath, onChunk);
    }
    if (api?.listDir) {
      const items = await api.listDir(dirPath);
      if (items?.length) onChunk(items);
      return items?.length || 0;
    }
    return 0;
  },

  async watchDir(dirPath: string): Promise<void> {
    const api = getApi() as any;
    if (api?.watchDir) {
      await api.watchDir(dirPath);
    }
  },

  onFsChanged(cb: (dirPath: string) => void): () => void {
    const api = getApi() as any;
    if (!api?.onFsChanged) return () => {};
    return api.onFsChanged(cb);
  },

  async searchFuzzyIndex(query: string, limit = 25): Promise<Array<{ path: string; name: string; isDir: boolean; visitCount: number; lastSeenAt: number }>> {
    const api = getApi() as any;
    if (!api?.searchFuzzyIndex) return [];
    return api.searchFuzzyIndex(query, limit);
  },

  async requestThumbnailsBatch(paths: string[]): Promise<void> {
    const api = getApi() as any;
    if (api?.requestThumbnailsBatch && paths.length > 0) {
      await api.requestThumbnailsBatch(paths);
    }
  },

  onThumbReady(cb: (payload: { filePath: string; thumbPath: string }) => void): () => void {
    const api = getApi() as any;
    if (!api?.onThumbReady) return () => {};
    return api.onThumbReady(cb);
  },

  async getDrives(): Promise<string[]> {
    const api = getApi();
    if (!api?.getDrives) return [];
    return api.getDrives();
  },

  async getDrivesWithSpace(): Promise<import('../types').DriveInfo[]> {
    const api = getApi();
    if (!api?.getDrivesWithSpace) return [];
    return api.getDrivesWithSpace();
  },

  async getQuickAccess(): Promise<import('../types').QuickAccessItem[]> {
    const api = getApi();
    if (!api?.getQuickAccess) return [];
    return api.getQuickAccess();
  },

  async readImageBase64(filePath: string): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
    const api = getApi();
    if (!api?.readImageBase64) return { ok: false, error: 'API unavailable' };
    return api.readImageBase64(filePath);
  },

  async readTextFile(filePath: string, maxBytes?: number): Promise<{ ok: boolean; content?: string; lineCount?: number; isTruncated?: boolean; totalBytes?: number; error?: string }> {
    const api = getApi();
    if (!api?.readTextFile) return { ok: false, error: 'API unavailable' };
    return api.readTextFile(filePath, maxBytes);
  },

  async readDocPreview(filePath: string): Promise<{ ok: boolean; content?: string; lineCount?: number; isTruncated?: boolean; totalBytes?: number; error?: string }> {
    const api = getApi() as any;
    if (!api?.readDocPreview) return { ok: false, error: 'API unavailable' };
    return api.readDocPreview(filePath);
  },

  async deepSearchDir(dirPath: string, query: string, maxResults = 200): Promise<FsItem[]> {
    const api = getApi() as any;
    if (!api?.deepSearchDir) return [];
    return api.deepSearchDir(dirPath, query, maxResults);
  },

  async listArchiveContents(archivePath: string): Promise<{ ok: boolean; entries: string[]; totalCount: number; error?: string }> {
    const api = getApi() as any;
    if (!api?.listArchiveContents) return { ok: false, entries: [], totalCount: 0, error: 'API unavailable' };
    return api.listArchiveContents(archivePath);
  },

  async extractArchive(archivePath: string, destDir?: string): Promise<{ ok: boolean; destDir?: string; error?: string }> {
    const api = getApi() as any;
    if (!api?.extractArchive) return { ok: false, error: 'API unavailable' };
    return api.extractArchive(archivePath, destDir);
  },

  async openInTerminal(dirPath: string): Promise<boolean> {
    const api = getApi() as any;
    if (!api?.openInTerminal) return false;
    return api.openInTerminal(dirPath);
  },

  async setOsClipboardFiles(paths: string[], isCut: boolean): Promise<boolean> {
    const api = getApi() as any;
    if (!api?.setOsClipboardFiles) return false;
    return api.setOsClipboardFiles(paths, isCut);
  },

  async getOsClipboardFiles(): Promise<{ paths: string[]; operation: 'copy' | 'move' }> {
    const api = getApi() as any;
    if (!api?.getOsClipboardFiles) return { paths: [], operation: 'copy' };
    return api.getOsClipboardFiles();
  },

  async checkPasteConflicts(targetDir: string, sourcePaths: string[]): Promise<string[]> {
    const api = getApi() as any;
    if (!api?.checkPasteConflicts) return [];
    return api.checkPasteConflicts(targetDir, sourcePaths);
  },

  async clipboardPasteWithOptions(
    targetDir: string,
    sourcePaths: string[],
    operation: 'copy' | 'move',
    conflictMode: 'rename' | 'overwrite' | 'skip' = 'rename'
  ): Promise<{ ok: boolean; pastedCount: number; errors?: string[] }> {
    const api = getApi() as any;
    if (api?.clipboardPasteWithOptions) {
      return api.clipboardPasteWithOptions(targetDir, sourcePaths, operation, conflictMode);
    }
    if (api?.clipboardPaste) {
      return api.clipboardPaste(targetDir, sourcePaths, operation);
    }
    return { ok: false, pastedCount: 0, errors: ['API unavailable'] };
  },

  onPasteProgress(cb: (prog: { current: number; total: number; fileName: string; percent: number }) => void): () => void {
    const api = getApi() as any;
    if (!api?.onPasteProgress) return () => {};
    return api.onPasteProgress(cb);
  },

  async undoLastFileOp(): Promise<{ ok: boolean; opType?: string; error?: string }> {
    const api = getApi() as any;
    if (!api?.undoLastFileOp) return { ok: false, error: 'API unavailable' };
    return api.undoLastFileOp();
  },

  async openWithDialog(filePath: string): Promise<boolean> {
    const api = getApi() as any;
    if (!api?.openWithDialog) return false;
    return api.openWithDialog(filePath);
  },

  async openRecycleBin(): Promise<boolean> {
    const api = getApi() as any;
    if (!api?.openRecycleBin) return false;
    return api.openRecycleBin();
  },

  async emptyRecycleBin(): Promise<boolean> {
    const api = getApi() as any;
    if (!api?.emptyRecycleBin) return false;
    return api.emptyRecycleBin();
  },

  async getFolderStatsRecursive(folderPath: string): Promise<{ ok: boolean; totalBytes: number; fileCount: number; folderCount: number }> {
    const api = getApi() as any;
    if (!api?.getFolderStatsRecursive) return { ok: false, totalBytes: 0, fileCount: 0, folderCount: 0 };
    return api.getFolderStatsRecursive(folderPath);
  },

  onExternalFileDrop(cb: (paths: string[]) => void): () => void {
    const api = getApi() as any;
    if (!api?.onExternalFileDrop) return () => {};
    return api.onExternalFileDrop(cb);
  },

  async selectFolder(): Promise<string | null> {
    const api = getApi();
    if (!api?.selectFolder) return null;
    return api.selectFolder();
  },

  async saveSnapshot(dataUrl: string, defaultName: string): Promise<{ ok: boolean; filePath?: string; error?: string }> {
    const api = getApi();
    if (!api?.saveSnapshot) return { ok: false, error: 'API unavailable' };
    return api.saveSnapshot(dataUrl, defaultName);
  },

  async openInExplorer(filePath: string): Promise<boolean> {
    const api = getApi();
    if (!api?.openInExplorer) return false;
    return api.openInExplorer(filePath);
  },

  async createFolder(parentDir: string, customName?: string): Promise<{ ok: boolean; path?: string; name?: string; error?: string }> {
    const api = getApi();
    if (!api?.createFolder) return { ok: false, error: 'API unavailable' };
    return api.createFolder(parentDir, customName);
  },

  async createFile(parentDir: string, fileName?: string, defaultContent = ''): Promise<{ ok: boolean; path?: string; name?: string; error?: string }> {
    const api = getApi();
    if (!api?.createFile) return { ok: false, error: 'API unavailable' };
    return api.createFile(parentDir, fileName, defaultContent);
  },

  async renameItem(oldPath: string, newName: string): Promise<{ ok: boolean; newPath?: string; name?: string; error?: string }> {
    const api = getApi();
    if (!api?.renameItem) return { ok: false, error: 'API unavailable' };
    return api.renameItem(oldPath, newName);
  },

  async batchRename(items: { oldPath: string; newName: string }[]): Promise<{ ok: boolean; renamedCount?: number; historyId?: string; error?: string }> {
    const api = getApi();
    if (!api?.batchRename) return { ok: false, error: 'API unavailable' };
    return api.batchRename(items);
  },

  async undoBatchRename(historyId?: string): Promise<{ ok: boolean; revertedCount?: number; error?: string }> {
    const api = getApi();
    if (!api?.undoBatchRename) return { ok: false, error: 'API unavailable' };
    return api.undoBatchRename(historyId);
  },

  async getSiblingMediaFiles(filePath: string): Promise<{ ok: boolean; items: FsItem[]; error?: string }> {
    const api = getApi();
    if (!api?.getSiblingMediaFiles) return { ok: false, items: [], error: 'API unavailable' };
    return api.getSiblingMediaFiles(filePath);
  },

  async deleteItems(filePaths: string[], permanent = false): Promise<{ ok: boolean; deletedCount: number; errors?: string[] }> {
    const api = getApi();
    if (!api?.deleteItems) return { ok: false, deletedCount: 0, errors: ['API unavailable'] };
    return api.deleteItems(filePaths, permanent);
  },

  async clipboardPaste(targetDir: string, sourcePaths: string[], operation: 'copy' | 'move'): Promise<{ ok: boolean; pastedCount: number; errors?: string[] }> {
    const api = getApi();
    if (!api?.clipboardPaste) return { ok: false, pastedCount: 0, errors: ['API unavailable'] };
    return api.clipboardPaste(targetDir, sourcePaths, operation);
  },

  async duplicateItem(sourcePath: string): Promise<{ ok: boolean; newPath?: string; name?: string; error?: string }> {
    const api = getApi();
    if (!api?.duplicateItem) return { ok: false, error: 'API unavailable' };
    return api.duplicateItem(sourcePath);
  },

  async getFileTags(): Promise<Record<string, string>> {
    const api = getApi();
    if (!api?.getFileTags) return {};
    return api.getFileTags();
  },

  async getItemsByPaths(filePaths: string[]): Promise<FsItem[]> {
    const api = getApi();
    if (!api?.getItemsByPaths) return [];
    return api.getItemsByPaths(filePaths);
  },

  async setFileTag(filePath: string, tagColor: string | null): Promise<{ ok: boolean; error?: string }> {
    const api = getApi();
    if (!api?.setFileTag) return { ok: false, error: 'API unavailable' };
    return api.setFileTag(filePath, tagColor);
  },

  async openExternal(filePath: string): Promise<boolean> {
    const api = getApi();
    if (!api?.openExternal) return false;
    return api.openExternal(filePath);
  },

  async getInitialFile(): Promise<string | null> {
    const api = getApi();
    if (!api?.getInitialFile) return null;
    return api.getInitialFile();
  },

  async getVideoMetadata(filePath: string): Promise<{ ok: boolean; duration: number; thumb: string; error?: string }> {
    const api = getApi();
    if (!api?.getVideoMetadata) return { ok: false, duration: 0, thumb: '', error: 'API unavailable' };
    return api.getVideoMetadata(filePath);
  },

  toLocalResourceUrl(filePath: string): string {
    const api = getApi();
    if (api?.toLocalResourceUrl) {
      return api.toLocalResourceUrl(filePath);
    }
    const f = filePath.replace(/\\/g, '/');
    const encoded = encodeURI(f).replace(/#/g, '%23').replace(/\?/g, '%3F');
    return `local-resource:///${encoded.replace(/^\//, '')}`;
  },

  minimizeWindow(): void {
    getApi()?.minimizeWindow?.();
  },

  maximizeWindow(): void {
    getApi()?.maximizeWindow?.();
  },

  closeWindow(): void {
    getApi()?.closeWindow?.();
  },

  onOpenTarget(cb: (targetPath: string) => void): () => void {
    const api = getApi();
    if (!api?.onOpenTarget) return () => {};
    return api.onOpenTarget(cb);
  },

  async registerDefaultViewer(categories: ('videos' | 'photos')[]): Promise<{ ok: boolean; registeredCount?: number; total?: number; error?: string }> {
    const api = getApi();
    if (!api?.registerDefaultViewer) return { ok: false, error: 'API not available' };
    return api.registerDefaultViewer(categories);
  },

  async checkDefaultStatus(): Promise<{ isVideoDefault: boolean; isPhotoDefault: boolean }> {
    const api = getApi();
    if (!api?.checkDefaultStatus) return { isVideoDefault: false, isPhotoDefault: false };
    return api.checkDefaultStatus();
  },

  async unregisterDefaultViewer(): Promise<{ ok: boolean; error?: string }> {
    const api = getApi();
    if (!api?.unregisterDefaultViewer) return { ok: false, error: 'API not available' };
    return api.unregisterDefaultViewer();
  },

  async openWindowsDefaultAppsSettings(): Promise<boolean> {
    const api = getApi();
    if (!api?.openWindowsDefaultAppsSettings) return false;
    return api.openWindowsDefaultAppsSettings();
  },

  async analyzeAfmFolder(folderPath: string): Promise<any> {
    const api = getApi();
    if (!api?.analyzeAfmFolder) return null;
    return api.analyzeAfmFolder(folderPath);
  },

  async setAfmStage(folderPath: string, stage: string): Promise<boolean> {
    const api = getApi();
    if (!api?.setAfmStage) return false;
    return api.setAfmStage(folderPath, stage);
  },

  async generatePremiereProject(payload: {
    folderPath: string;
    projectName: string;
    resolution: '1080p' | '4k';
    fps: number;
    openAfterCreate: boolean;
  }): Promise<{ ok: boolean; prprojPath?: string; xmlPath?: string; error?: string }> {
    const api = getApi();
    if (!api?.generatePremiereProject) return { ok: false, error: 'API not available' };
    return api.generatePremiereProject(payload);
  },

  async sendToTitleAdder(folderPath: string): Promise<{ ok: boolean; error?: string }> {
    const api = getApi();
    if (!api?.sendToTitleAdder) return { ok: false, error: 'Title Adder API not available' };
    return api.sendToTitleAdder(folderPath);
  },

  async openSeparatePlayer(filePath: string): Promise<{ ok: boolean; error?: string }> {
    const api = getApi();
    if (!api?.openSeparatePlayer) return { ok: false, error: 'API not available' };
    return api.openSeparatePlayer(filePath);
  },

  async quickLook(filePath: string): Promise<{ ok: boolean; method?: string; error?: string }> {
    const api = getApi();
    if (!api?.quickLook) return { ok: false, error: 'QuickLook API not available' };
    return api.quickLook(filePath);
  },

  async isQuickLookAvailable(): Promise<boolean> {
    const api = getApi();
    if (!api?.isQuickLookAvailable) return false;
    return api.isQuickLookAvailable();
  },

  async getVideoDuration(filePath: string): Promise<number> {
    const api = getApi();
    if (!api?.getVideoDuration) return 0;
    return api.getVideoDuration(filePath);
  }
};

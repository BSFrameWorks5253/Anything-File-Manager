import { useState, useCallback, useEffect, useRef } from 'react';
import { FsItem, QuickAccessItem, DriveInfo } from '../types';
import { mediaService } from '../services';

export function useMediaNavigation() {
  const [drives, setDrives] = useState<string[]>([]);
  const [drivesWithSpace, setDrivesWithSpace] = useState<DriveInfo[]>([]);
  const [quickAccess, setQuickAccess] = useState<QuickAccessItem[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [items, setItems] = useState<FsItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  // Cancellation sequence token to prevent race conditions & flickering
  const navSeqRef = useRef(0);
  const currentPathRef = useRef('');
  currentPathRef.current = currentPath;

  const loadPath = useCallback(async (p: string) => {
    if (!p) return;
    const reqSeq = ++navSeqRef.current;
    setLoading(true);
    let firstChunk = true;
    try {
      await mediaService.listDirStream(p, (chunk) => {
        if (reqSeq !== navSeqRef.current) return;
        if (firstChunk) {
          firstChunk = false;
          setItems(chunk);
          setCurrentPath(p);
          setLoading(false);
        } else {
          setItems(prev => [...prev, ...chunk]);
        }
      });
      if (reqSeq === navSeqRef.current && firstChunk) {
        setItems([]);
        setCurrentPath(p);
      }
      mediaService.watchDir(p).catch(() => {});
    } catch (err) {
      if (reqSeq === navSeqRef.current) {
        console.error('[useMediaNavigation] loadPath error:', err);
        setItems([]);
      }
    } finally {
      if (reqSeq === navSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const navigate = useCallback(async (dirPath: string) => {
    if (!dirPath) {
      ++navSeqRef.current;
      setItems([]);
      setCurrentPath('');
      setLoading(false);
      return;
    }
    setHistory(prev => {
      const next = [...prev.slice(0, historyIdx + 1), dirPath];
      setHistoryIdx(next.length - 1);
      return next;
    });
    await loadPath(dirPath);
  }, [historyIdx, loadPath]);

  const goBack = useCallback(() => {
    if (historyIdx > 0) {
      const prev = history[historyIdx - 1];
      setHistoryIdx(h => h - 1);
      loadPath(prev);
    }
  }, [history, historyIdx, loadPath]);

  const goForward = useCallback(() => {
    if (historyIdx < history.length - 1) {
      const next = history[historyIdx + 1];
      setHistoryIdx(h => h + 1);
      loadPath(next);
    }
  }, [history, historyIdx, loadPath]);

  const goUp = useCallback(() => {
    if (!currentPath) return;
    const clean = currentPath.replace(/\\/g, '/').replace(/\/$/, '');
    const lastSlash = clean.lastIndexOf('/');
    if (lastSlash > 0) {
      const parent = clean.substring(0, lastSlash);
      navigate(parent.endsWith(':') ? parent + '\\' : parent);
    } else if (clean.includes(':')) {
      navigate(clean.substring(0, clean.indexOf(':') + 1) + '\\');
    }
  }, [currentPath, navigate]);

  const refresh = useCallback(() => {
    if (currentPath) loadPath(currentPath);
  }, [currentPath, loadPath]);

  useEffect(() => {
    let isMounted = true;

    // 1. Fetch drives & storage space
    mediaService.getDrivesWithSpace().then(dInfo => {
      if (isMounted) {
        setDrivesWithSpace(dInfo);
        setDrives(dInfo.map(d => d.drive));
      }
    });

    // 2. Fetch Quick Access & initial path safely without overriding CLI/external targets
    (async () => {
      try {
        const initialFile = await mediaService.getInitialFile();
        const qa = await mediaService.getQuickAccess();
        if (!isMounted) return;
        setQuickAccess(qa);

        // If an initial file/folder target was already provided, do not navigate to default folder!
        if (initialFile || currentPathRef.current) {
          return;
        }

        const defaultFolder = qa.find(q => q.icon === 'videos' || q.icon === 'pictures' || q.icon === 'desktop') || qa[0];
        if (defaultFolder && !currentPathRef.current) {
          navigate(defaultFolder.path);
        } else if (!currentPathRef.current) {
          const d = await mediaService.getDrives();
          if (isMounted && d.length > 0 && !currentPathRef.current) {
            navigate(d[0]);
          }
        }
      } catch (err) {
        console.warn('[useMediaNavigation] initial load error:', err);
      }
    })();

    const unsubWatch = mediaService.onFsChanged((changedDir) => {
      if (isMounted && currentPathRef.current && changedDir.toLowerCase() === currentPathRef.current.toLowerCase()) {
        loadPath(currentPathRef.current);
      }
    });

    return () => {
      isMounted = false;
      unsubWatch();
    };
  }, []);

  return {
    drives,
    drivesWithSpace,
    quickAccess,
    currentPath,
    setCurrentPath,
    items,
    setItems,
    loading,
    navigate,
    loadPath,
    refresh,
    goBack,
    goForward,
    goUp,
    canGoBack: historyIdx > 0,
    canGoForward: historyIdx < history.length - 1,
    canGoUp: Boolean(currentPath && currentPath.length > 3),
    breadcrumbs: currentPath.replace(/\\/g, '/').split('/').filter(Boolean)
  };
}

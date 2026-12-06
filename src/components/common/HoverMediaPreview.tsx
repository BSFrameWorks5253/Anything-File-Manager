import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Film,
  Image as ImageIcon,
  Volume2,
  VolumeX,
  Maximize2,
  HardDrive,
  Calendar,
  Play,
  Pause,
  X,
  FileCode,
  Table,
  FileText,
  Terminal,
  Archive,
  Folder,
  Layers
} from 'lucide-react';
import { FsItem } from '../../types';
import {
  isVideoExtension,
  isPhotoExtension,
  isRawExtension,
  isAudioExtension,
  isCodeOrTextExtension,
  isArchiveExtension,
  formatBytes,
  formatTimelapse
} from '../../utils';
import { mediaService, thumbnailService } from '../../services';
import { MacFolderIcon, MacDocumentIcon } from './MacIcons';
import { parseXmemlSequence, XmemlSequenceInfo, XmemlClip } from '../../utils/xmemlParser';

interface HoverMediaPreviewProps {
  item: FsItem | null;
  anchorRect: DOMRect | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenQuickLook: (item: FsItem) => void;
  onOpenItem: (item: FsItem) => void;
  onMouseEnterPopover?: () => void;
  onMouseLeavePopover?: () => void;
}

interface FormatContribution {
  ext: string;
  count: number;
  bytes: number;
  pct: number;
  color: string;
}

interface FolderStats {
  totalItems: number;
  folderCount: number;
  videoCount: number;
  photoCount: number;
  otherFileCount: number;
  totalSize: number;
  formats: FormatContribution[];
}

const FORMAT_COLORS = [
  '#06b6d4', // cyan
  '#6366f1', // indigo
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6'  // violet
];

function computeFolderStats(children: FsItem[]): FolderStats {
  let folderCount = 0;
  let videoCount = 0;
  let photoCount = 0;
  let otherFileCount = 0;
  let totalSize = 0;

  const formatMap = new Map<string, { count: number; bytes: number }>();

  for (const child of children) {
    if (child.isDir) {
      folderCount++;
      continue;
    }

    const size = child.size || 0;
    totalSize += size;

    const ext = (child.ext || '').toLowerCase();
    if (isVideoExtension(ext)) {
      videoCount++;
    } else if (isPhotoExtension(ext)) {
      photoCount++;
    } else {
      otherFileCount++;
    }

    const label = ext ? ext.toUpperCase() : 'NO EXT';
    const existing = formatMap.get(label);
    if (existing) {
      existing.count += 1;
      existing.bytes += size;
    } else {
      formatMap.set(label, { count: 1, bytes: size });
    }
  }

  const sorted = Array.from(formatMap.entries())
    .map(([ext, data], idx) => ({
      ext,
      count: data.count,
      bytes: data.bytes,
      pct: totalSize > 0 ? (data.bytes / totalSize) * 100 : 0,
      color: FORMAT_COLORS[idx % FORMAT_COLORS.length]
    }))
    .sort((a, b) => b.bytes - a.bytes || b.count - a.count)
    .map((entry, idx) => ({
      ...entry,
      color: FORMAT_COLORS[idx % FORMAT_COLORS.length]
    }));

  return {
    totalItems: children.length,
    folderCount,
    videoCount,
    photoCount,
    otherFileCount,
    totalSize,
    formats: sorted
  };
}

export const HoverMediaPreview: React.FC<HoverMediaPreviewProps> = ({
  item,
  anchorRect,
  isOpen,
  onClose,
  onOpenQuickLook,
  onOpenItem,
  onMouseEnterPopover,
  onMouseLeavePopover
}) => {
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [videoCurrentTime, setVideoCurrentTime] = useState<number>(0);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number } | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [rawThumb, setRawThumb] = useState<string | null>(null);
  const [videoThumb, setVideoThumb] = useState<string | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [archiveEntries, setArchiveEntries] = useState<{ entries: string[]; totalCount: number } | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [extractStatus, setExtractStatus] = useState<string | null>(null);
  const [sheetPreview, setSheetPreview] = useState<{ sheetName: string; rows: string[][] } | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [folderItems, setFolderItems] = useState<FsItem[] | null>(null);
  const [folderLoading, setFolderLoading] = useState(false);
  const [xmemlSeq, setXmemlSeq] = useState<XmemlSequenceInfo | null>(null);
  const [activeSeqClip, setActiveSeqClip] = useState<XmemlClip | null>(null);
  const [seqClipError, setSeqClipError] = useState(false);
  const [seqClipThumb, setSeqClipThumb] = useState<string | null>(null);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const ext = (item?.ext || '').toLowerCase();
  const isVideo = item ? isVideoExtension(ext) : false;
  const isRaw = item ? isRawExtension(ext) : false;
  const isPhoto = item ? isPhotoExtension(ext) && !isRaw : false;
  const isAudio = item ? isAudioExtension(ext) : false;
  const isCodeOrText = item
    ? !item.isDir &&
      (isCodeOrTextExtension(ext) ||
        ['txt', 'md', 'json', 'log', 'env', 'yml', 'yaml', 'xml', 'sql', 'bat', 'cmd', 'ps1', 'sh', 'ini', 'toml', 'cfg', 'srt', 'vtt', 'ass', 'rtf'].includes(ext))
    : false;
  const isCsv = !item?.isDir && (ext === 'csv' || ext === 'tsv');
  const isSpreadsheet = !item?.isDir && ['xlsx', 'xls', 'ods'].includes(ext);
  const isPdf = !item?.isDir && ext === 'pdf';
  const isWordDoc = !item?.isDir && ['doc', 'docx'].includes(ext);
  const isApp = !item?.isDir && ['exe', 'msi', 'lnk'].includes(ext);
  const isArchive = item ? !item.isDir && isArchiveExtension(ext) : false;
  const isFallbackReadable = Boolean(
    item &&
      !item.isDir &&
      !isVideo &&
      !isRaw &&
      !isPhoto &&
      !isAudio &&
      !isCodeOrText &&
      !isCsv &&
      !isSpreadsheet &&
      !isPdf &&
      !isWordDoc &&
      !isApp &&
      !isArchive &&
      item.size > 0 &&
      item.size < 512 * 1024
  );

  useEffect(() => {
    if (!item) return;
    let active = true;

    if (isRaw) {
      mediaService.readImageBase64(item.fullPath).then(res => {
        if (active && res.ok && res.dataUrl) {
          setRawThumb(res.dataUrl);
        }
      });
    } else {
      setRawThumb(null);
    }

    if (isVideo) {
      setVideoError(false);
      const cached = thumbnailService.getCached(item.fullPath);
      if (cached?.thumb) {
        setVideoThumb(cached.thumb);
      } else {
        thumbnailService.extractVideoThumbnail(item.fullPath).then(res => {
          if (active && res?.thumb) setVideoThumb(res.thumb);
        });
      }
    } else {
      setVideoThumb(null);
    }

    if (isWordDoc) {
      setTextLoading(true);
      setTextContent(null);
      mediaService
        .readDocPreview(item.fullPath)
        .then(res => {
          if (!active) return;
          setTextContent(res.ok && res.content ? res.content : null);
          setTextLoading(false);
        })
        .catch(() => {
          if (active) {
            setTextContent(null);
            setTextLoading(false);
          }
        });
    } else if (isCodeOrText || isCsv || isFallbackReadable) {
      setTextLoading(true);
      setTextContent(null);
      setXmemlSeq(null);
      setActiveSeqClip(null);
      setSeqClipError(false);
      const maxRead = ext === 'xml' || ext === 'fcpxml' ? 2 * 1024 * 1024 : 6144;
      mediaService
        .readTextFile(item.fullPath, maxRead)
        .then(res => {
          if (!active) return;
          if (res.ok && typeof res.content === 'string') {
            if (ext === 'xml' || ext === 'fcpxml') {
              const parsedSeq = parseXmemlSequence(res.content);
              if (parsedSeq) {
                setXmemlSeq(parsedSeq);
                const firstVideoClip =
                  parsedSeq.tracks
                    .filter(t => t.type === 'video')
                    .flatMap(t => t.clips)
                    .find(c => Boolean(c.localPath)) || null;
                setActiveSeqClip(firstVideoClip);
                setTextLoading(false);
                return;
              }
            }
            // Skip binary files that happen to have unknown extensions
            if (isFallbackReadable && res.content.includes('\u0000')) {
              setTextContent(null);
            } else {
              setTextContent(res.content);
            }
          } else {
            setTextContent(null);
          }
          setTextLoading(false);
        })
        .catch(() => {
          if (active) {
            setTextContent(null);
            setXmemlSeq(null);
            setTextLoading(false);
          }
        });
    } else {
      setTextContent(null);
      setXmemlSeq(null);
      setActiveSeqClip(null);
      setTextLoading(false);
    }

    if (isSpreadsheet) {
      setSheetLoading(true);
      setSheetPreview(null);
      const url = mediaService.toLocalResourceUrl(item.fullPath);
      Promise.all([import('xlsx'), fetch(url).then(r => r.arrayBuffer())])
        .then(([XLSX, buf]) => {
          if (!active) return;
          const wb = XLSX.read(buf, { type: 'array' });
          const firstSheet = wb.SheetNames[0];
          if (firstSheet) {
            const ws = wb.Sheets[firstSheet];
            const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
            const rows = rawRows
              .slice(0, 7)
              .map(r => (Array.isArray(r) ? r.slice(0, 5).map(c => (c == null ? '' : String(c))) : []));
            setSheetPreview({ sheetName: firstSheet, rows });
          }
          setSheetLoading(false);
        })
        .catch(() => {
          if (active) {
            setSheetPreview(null);
            setSheetLoading(false);
          }
        });
    } else {
      setSheetPreview(null);
      setSheetLoading(false);
    }

    if (item.isDir) {
      setFolderLoading(true);
      setFolderItems(null);
      mediaService
        .listDir(item.fullPath)
        .then(res => {
          if (!active) return;
          setFolderItems(res || []);
          setFolderLoading(false);
        })
        .catch(() => {
          if (active) {
            setFolderItems(null);
            setFolderLoading(false);
          }
        });
    } else {
      setFolderItems(null);
      setFolderLoading(false);
    }

    let createdPdfUrl: string | null = null;
    if (isPdf) {
      setPdfLoading(true);
      setPdfBlobUrl(null);
      const url = mediaService.toLocalResourceUrl(item.fullPath);
      fetch(url)
        .then(r => r.blob())
        .then(blob => {
          if (!active) return;
          const typedBlob = new Blob([blob], { type: 'application/pdf' });
          createdPdfUrl = URL.createObjectURL(typedBlob);
          setPdfBlobUrl(createdPdfUrl);
          setPdfLoading(false);
        })
        .catch(() => {
          if (active) {
            setPdfBlobUrl(null);
            setPdfLoading(false);
          }
        });
    } else {
      setPdfBlobUrl(null);
      setPdfLoading(false);
    }

    if (isArchive) {
      setArchiveLoading(true);
      setArchiveEntries(null);
      setExtractStatus(null);
      mediaService
        .listArchiveContents(item.fullPath)
        .then(res => {
          if (!active) return;
          setArchiveEntries(res.ok ? { entries: res.entries, totalCount: res.totalCount } : null);
          setArchiveLoading(false);
        })
        .catch(() => {
          if (active) {
            setArchiveEntries(null);
            setArchiveLoading(false);
          }
        });
    } else {
      setArchiveEntries(null);
      setArchiveLoading(false);
      setExtractStatus(null);
    }

    return () => {
      active = false;
      if (createdPdfUrl) {
        URL.revokeObjectURL(createdPdfUrl);
      }
    };
  }, [item?.fullPath, isRaw, isVideo, isCodeOrText, isCsv, isSpreadsheet, isPdf, isWordDoc, isArchive, isFallbackReadable, item?.isDir]);

  // Reset audio & video state on item change
  useEffect(() => {
    setVideoCurrentTime(0);
    setVideoDimensions(null);
    setImageDimensions(null);
    setIsPlayingAudio(false);
    setAudioProgress(0);
    setVideoError(false);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  }, [item?.fullPath]);

  // Extract FFmpeg frame thumbnail for the active XMEML sequence clip (covers 10-bit/XAVC/ProRes codecs)
  useEffect(() => {
    setSeqClipThumb(null);
    if (!activeSeqClip) return;

    const candidates: string[] = [];
    if (activeSeqClip.localPath) candidates.push(activeSeqClip.localPath);
    if (item?.fullPath && activeSeqClip.fileName) {
      const sep = item.fullPath.includes('\\') ? '\\' : '/';
      const dir = item.fullPath.slice(0, Math.max(item.fullPath.lastIndexOf('\\'), item.fullPath.lastIndexOf('/')));
      if (dir) candidates.push(`${dir}${sep}${activeSeqClip.fileName}`);
    }

    if (candidates.length === 0) return;

    for (const p of candidates) {
      const cached = thumbnailService.getCached(p);
      if (cached?.thumb) {
        setSeqClipThumb(cached.thumb);
        return;
      }
    }

    let cancelled = false;
    (async () => {
      for (const p of candidates) {
        try {
          const res = await thumbnailService.extractVideoThumbnail(p);
          if (!cancelled && res?.thumb) {
            setSeqClipThumb(res.thumb);
            return;
          }
        } catch {}
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSeqClip?.localPath, activeSeqClip?.fileName, item?.fullPath]);

  const folderStats = useMemo(() => {
    if (!item?.isDir || !folderItems) return null;
    return computeFolderStats(folderItems);
  }, [item?.isDir, folderItems]);

  if (!isOpen || !item || !anchorRect) {
    return null;
  }

  const mediaUrl = mediaService.toLocalResourceUrl(item.fullPath);

  const popoverWidth = xmemlSeq ? 430 : isPdf || isSpreadsheet || isCodeOrText || isWordDoc || isCsv || item.isDir ? 350 : 330;
  const popoverHeight = xmemlSeq
    ? 440
    : isVideo || isPhoto || isRaw || isCodeOrText || isWordDoc || isCsv || isPdf || isSpreadsheet || item.isDir
    ? 360
    : textContent
    ? 330
    : 210;
  const margin = 12;

  let left = anchorRect.right + margin;
  if (left + popoverWidth > window.innerWidth - 10) {
    left = anchorRect.left - popoverWidth - margin;
  }
  if (left < 10) left = 10;
  if (left + popoverWidth > window.innerWidth - 10) {
    left = window.innerWidth - popoverWidth - 10;
  }

  let top = anchorRect.top + anchorRect.height / 2 - popoverHeight / 2;
  if (top < 16) top = 16;
  if (top + popoverHeight > window.innerHeight - 16) {
    top = window.innerHeight - popoverHeight - 16;
  }

  const handleVideoScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    video.currentTime = ratio * video.duration;
    setVideoCurrentTime(video.currentTime);
  };

  const toggleAudioPlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
    } else {
      audio.play().catch(() => {});
      setIsPlayingAudio(true);
    }
  };

  const showTextContent = Boolean((isCodeOrText || isWordDoc || (isFallbackReadable && textContent)) && !isCsv);

  return (
    <div
      ref={popoverRef}
      onMouseEnter={onMouseEnterPopover}
      onMouseLeave={onMouseLeavePopover}
      style={{
        top: `${top}px`,
        left: `${left}px`,
        width: `${popoverWidth}px`
      }}
      className="fixed z-50 pointer-events-auto afm-capsule rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[var(--mac-text-primary)] select-none transition-all duration-150"
    >
      {/* Header bar */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--mac-border)] bg-black/5 dark:bg-white/[0.04]">
        <div className="flex items-center gap-2 min-w-0 pr-2">
          {isVideo ? (
            <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          ) : isPhoto || isRaw ? (
            <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : isAudio ? (
            <Volume2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          ) : item.isDir ? (
            <MacFolderIcon size={15} />
          ) : (
            <MacDocumentIcon size={15} ext={item.ext} />
          )}
          <span className="text-xs font-semibold truncate" title={item.name}>
            {item.name}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-mono font-bold uppercase bg-black/10 dark:bg-white/10 text-[var(--mac-text-secondary)] border border-[var(--mac-border-subtle)]">
            {item.isDir ? 'FOLDER' : item.ext || 'FILE'}
          </span>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-[var(--mac-text-muted)] hover:text-[var(--mac-text-primary)] hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            title="Close Preview"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Main Preview Body */}
      <div className="relative w-full bg-black/10 dark:bg-black/45 flex items-center justify-center overflow-hidden">
        {isVideo ? (
          <div className="relative w-full h-48 bg-black flex items-center justify-center group/video">
            {videoError ? (
              <div className="relative w-full h-full flex flex-col items-center justify-center bg-black/90 p-4 text-center">
                {videoThumb ? (
                  <img src={videoThumb} alt={item.name} className="max-w-full max-h-36 object-contain rounded filter brightness-75 mb-2" />
                ) : (
                  <Film className="w-12 h-12 text-indigo-400/50 mb-2" />
                )}
                <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/30">
                  Hardware-Accelerated Codec ({item.ext.toUpperCase()})
                </span>
                <span className="text-[10px] text-gray-400 mt-1">Press Space for Full Quick Look</span>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  src={mediaUrl}
                  autoPlay
                  muted={isMuted}
                  loop
                  playsInline
                  preload="auto"
                  onError={() => setVideoError(true)}
                  onLoadedMetadata={e => {
                    const target = e.currentTarget;
                    setVideoDuration(target.duration || 0);
                    setVideoDimensions({
                      width: target.videoWidth,
                      height: target.videoHeight
                    });
                    target.play().catch(() => {});
                  }}
                  onTimeUpdate={e => {
                    setVideoCurrentTime(e.currentTarget.currentTime);
                  }}
                  className="w-full h-full object-contain"
                />

                <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                  {videoDimensions && (
                    <span className="bg-black/75 backdrop-blur-md px-1.5 py-0.5 rounded text-[10px] font-mono text-neutral-200 border border-white/15">
                      {videoDimensions.width}×{videoDimensions.height}{' '}
                      {videoDimensions.width >= 3840 ? '4K' : videoDimensions.width >= 1920 ? '1080p' : ''}
                    </span>
                  )}
                  <button
                    onClick={() => setIsMuted(m => !m)}
                    className="pointer-events-auto p-1.5 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md text-white border border-white/20 transition-all hover:scale-105"
                    title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                  >
                    {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
                  </button>
                </div>

                <div
                  onClick={handleVideoScrub}
                  onMouseMove={handleVideoScrub}
                  className="absolute bottom-0 left-0 right-0 h-4 group-hover/video:h-5 bg-gradient-to-t from-black/80 to-transparent flex items-end cursor-ew-resize transition-all"
                >
                  <div className="w-full h-1.5 group-hover/video:h-2 bg-white/20 relative">
                    <div
                      style={{
                        width: videoDuration > 0 ? `${(videoCurrentTime / videoDuration) * 100}%` : '0%'
                      }}
                      className="h-full bg-gradient-to-r from-[var(--mac-accent)] to-indigo-500 relative"
                    >
                      <div className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 bg-white rounded-full shadow-md transform scale-0 group-hover/video:scale-100 transition-transform" />
                    </div>
                  </div>
                </div>

                {videoDuration > 0 && (
                  <div className="absolute bottom-3 left-2 pointer-events-none bg-black/80 backdrop-blur-md px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold text-amber-300 border border-amber-500/30">
                    {formatTimelapse(videoCurrentTime)} / {formatTimelapse(videoDuration)}
                  </div>
                )}
              </>
            )}
          </div>
        ) : isPhoto || isRaw ? (
          <div className="relative w-full h-48 bg-black/30 flex items-center justify-center p-2">
            <img
              src={rawThumb || mediaUrl}
              alt={item.name}
              onLoad={e => {
                const target = e.currentTarget;
                setImageDimensions({
                  width: target.naturalWidth,
                  height: target.naturalHeight
                });
              }}
              className="max-w-full max-h-full object-contain rounded-lg shadow"
            />
            {imageDimensions && (
              <span className="absolute bottom-3 right-3 bg-black/80 backdrop-blur-md px-1.5 py-0.5 rounded text-[10px] font-mono text-neutral-200 border border-white/20">
                {imageDimensions.width}×{imageDimensions.height}
              </span>
            )}
            {isRaw && (
              <span className="absolute top-3 left-3 bg-rose-600/90 text-white px-1.5 py-0.5 rounded text-[9.5px] font-black tracking-wider uppercase border border-white/20">
                RAW
              </span>
            )}
          </div>
        ) : isAudio ? (
          <div className="w-full p-4 flex flex-col items-center justify-center gap-3 bg-cyan-950/20">
            <audio
              ref={audioRef}
              src={mediaUrl}
              onTimeUpdate={e => {
                const target = e.currentTarget;
                if (target.duration) {
                  setAudioProgress((target.currentTime / target.duration) * 100);
                  setVideoCurrentTime(target.currentTime);
                  setVideoDuration(target.duration);
                }
              }}
              onEnded={() => setIsPlayingAudio(false)}
            />
            <div className="flex items-center justify-center gap-1 h-12 w-full px-4">
              {[40, 70, 25, 90, 50, 85, 30, 60, 100, 45, 80, 35, 95, 65, 30, 75, 55, 90, 40].map((h, i) => (
                <div
                  key={i}
                  style={{
                    height: isPlayingAudio ? `${Math.max(15, h * Math.sin(i + Date.now() / 150))}%` : `${h * 0.4}%`
                  }}
                  className={`w-1.5 rounded-full transition-all duration-100 ${
                    isPlayingAudio ? 'bg-gradient-to-t from-[var(--mac-accent)] to-indigo-400' : 'bg-neutral-600'
                  }`}
                />
              ))}
            </div>

            <div className="w-full flex items-center justify-between gap-3">
              <button
                onClick={toggleAudioPlay}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--mac-accent)] hover:brightness-110 text-white font-semibold text-xs shadow-md transition-all"
              >
                {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                <span>{isPlayingAudio ? 'Pause' : 'Audition'}</span>
              </button>
              {videoDuration > 0 && (
                <span className="font-mono text-xs text-[var(--mac-accent)]">
                  {formatTimelapse(videoCurrentTime)} / {formatTimelapse(videoDuration)}
                </span>
              )}
            </div>
            {audioProgress > 0 && (
              <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                <div className="h-full bg-[var(--mac-accent)]" style={{ width: `${audioProgress}%` }} />
              </div>
            )}
          </div>
        ) : isPdf ? (
          /* Live PDF Document Content Preview */
          <div className="w-full h-60 bg-[#12151f] flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 bg-white/5 border-b border-white/10 flex items-center justify-between text-[10px] text-neutral-300">
              <span className="flex items-center gap-1.5 text-rose-400 font-semibold">
                <FileText className="w-3.5 h-3.5" />
                <span>PDF Content Preview</span>
              </span>
              <span className="font-mono text-[9.5px] text-neutral-400">{formatBytes(item.size)}</span>
            </div>
            {pdfLoading ? (
              <div className="flex-1 flex items-center justify-center text-xs text-neutral-400">Loading PDF preview...</div>
            ) : (
              <iframe
                src={`${pdfBlobUrl || mediaUrl}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
                title={item.name}
                className="w-full flex-1 border-0 bg-white"
              />
            )}
          </div>
        ) : isSpreadsheet ? (
          /* Live Excel / ODS Spreadsheet Content Preview */
          <div className="w-full h-56 bg-[#0a0c14] flex flex-col font-mono text-[10px] overflow-hidden">
            <div className="px-3 py-1.5 bg-white/5 border-b border-white/5 flex items-center justify-between text-gray-400">
              <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                <Table className="w-3.5 h-3.5" />
                <span>{sheetPreview ? `Sheet: ${sheetPreview.sheetName}` : 'Spreadsheet Preview'}</span>
              </span>
              <span className="uppercase text-[9px] text-gray-500">{item.ext}</span>
            </div>
            <div className="p-2 overflow-hidden flex-1">
              {sheetLoading ? (
                <div className="flex items-center justify-center h-full text-gray-500 text-xs">Loading workbook...</div>
              ) : sheetPreview && sheetPreview.rows.length > 0 ? (
                <table className="w-full border-collapse">
                  <tbody>
                    {sheetPreview.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={rIdx === 0 ? 'bg-white/10 font-bold text-emerald-300' : 'border-b border-white/5 text-gray-300'}
                      >
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-1.5 py-0.5 truncate max-w-[75px]">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="flex items-center justify-center h-full text-gray-500 text-xs">Empty or unreadable sheet</div>
              )}
            </div>
          </div>
        ) : xmemlSeq ? (
          /* Premiere Pro / XMEML Sequence Full Preview */
          <div className="w-full flex flex-col bg-[#080b12] text-[var(--mac-text-primary)]">
            {/* 1. Live Program Monitor for Active/Hovered Sequence Clip */}
            <div className="relative w-full h-36 bg-black flex items-center justify-center overflow-hidden border-b border-white/10">
              {activeSeqClip?.localPath && !seqClipError ? (
                <video
                  key={activeSeqClip.localPath}
                  src={mediaService.toLocalResourceUrl(activeSeqClip.localPath)}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  poster={seqClipThumb || undefined}
                  onError={() => setSeqClipError(true)}
                  className="w-full h-full object-contain"
                />
              ) : seqClipThumb ? (
                <img
                  src={seqClipThumb}
                  alt={activeSeqClip?.fileName || xmemlSeq.sequenceName}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-center px-4">
                  <Film className="w-8 h-8 text-indigo-400/70 mb-1" />
                  <span className="text-[11px] font-semibold text-neutral-300 truncate max-w-[320px]">
                    {activeSeqClip ? activeSeqClip.fileName : xmemlSeq.sequenceName}
                  </span>
                  <span className="text-[9.5px] font-mono text-neutral-500">
                    {activeSeqClip?.localPath ? 'Extracting clip frame...' : 'Sequence Timeline Overview'}
                  </span>
                </div>
              )}

              {/* Top Overlay Badges */}
              <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                <span className="px-2 py-0.5 rounded-md bg-indigo-600/85 backdrop-blur-md text-white text-[9.5px] font-bold tracking-wider uppercase border border-white/20">
                  PREMIERE SEQUENCE
                </span>
                <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md text-cyan-300 font-mono text-[10px] border border-white/15">
                  {xmemlSeq.width}×{xmemlSeq.height} · {xmemlSeq.fps}fps
                </span>
              </div>

              {/* Active Clip Caption */}
              {activeSeqClip && (
                <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between pointer-events-none">
                  <span className="px-2 py-0.5 rounded bg-black/80 backdrop-blur-md text-[10px] font-mono text-white truncate max-w-[260px] border border-white/10">
                    <span className="text-[var(--mac-accent)] font-bold mr-1.5">{activeSeqClip.trackLabel}</span>
                    {activeSeqClip.name}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/80 backdrop-blur-md text-[10px] font-mono text-amber-300 border border-amber-500/30">
                    {formatTimelapse(activeSeqClip.durationFrames / (xmemlSeq.fps || 25))}
                  </span>
                </div>
              )}
            </div>

            {/* 2. Sequence Stats Strip */}
            <div className="px-3 py-2 bg-white/[0.03] border-b border-white/10 flex items-center justify-between text-[10.5px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <Film className="w-3.5 h-3.5 text-[var(--mac-accent)] shrink-0" />
                <span className="font-display font-bold text-white truncate max-w-[190px]" title={xmemlSeq.sequenceName}>
                  {xmemlSeq.sequenceName}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] text-neutral-300 shrink-0">
                <span className="text-amber-300 font-semibold">{formatTimelapse(xmemlSeq.durationSeconds)}</span>
                <span className="text-neutral-500">·</span>
                <span>{xmemlSeq.videoTrackCount}V / {xmemlSeq.audioTrackCount}A</span>
                <span className="text-neutral-500">·</span>
                <span className="text-cyan-300">{xmemlSeq.totalClipCount} clips</span>
              </div>
            </div>

            {/* 3. Visual NLE Multi-Track Mini-Timeline */}
            <div className="px-3 py-2 space-y-1 border-b border-white/10 max-h-28 overflow-y-auto bg-black/30">
              {xmemlSeq.tracks.map(track => {
                const total = Math.max(1, xmemlSeq.durationFrames);
                return (
                  <div key={track.label} className="flex items-center gap-2">
                    <span
                      className={`w-6 text-[9.5px] font-mono font-bold text-right shrink-0 ${
                        track.type === 'video' ? 'text-cyan-400' : 'text-emerald-400'
                      }`}
                    >
                      {track.label}
                    </span>
                    <div className="relative flex-1 h-4 rounded bg-white/[0.05] border border-white/10 overflow-hidden">
                      {track.clips.map(clip => {
                        const leftPct = Math.min(100, (clip.startFrame / total) * 100);
                        const widthPct = Math.max(1.5, Math.min(100 - leftPct, (clip.durationFrames / total) * 100));
                        const isActiveClip = activeSeqClip?.id === clip.id;
                        return (
                          <div
                            key={clip.id}
                            onMouseEnter={() => {
                              setSeqClipError(false);
                              setActiveSeqClip(clip);
                            }}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            title={`${clip.name} (${formatTimelapse(clip.startFrame / (xmemlSeq.fps || 25))} → ${formatTimelapse(clip.endFrame / (xmemlSeq.fps || 25))})`}
                            className={`absolute top-0.5 bottom-0.5 rounded-sm cursor-pointer transition-all border ${
                              track.type === 'video'
                                ? isActiveClip
                                  ? 'bg-cyan-400 border-white shadow-[0_0_8px_rgba(34,211,238,0.8)] z-10'
                                  : 'bg-cyan-500/70 hover:bg-cyan-400 border-cyan-300/40'
                                : isActiveClip
                                ? 'bg-emerald-400 border-white z-10'
                                : 'bg-emerald-500/65 hover:bg-emerald-400 border-emerald-300/40'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 4. Imported Media Assets Pool */}
            <div className="px-3 py-2 flex flex-col gap-1 max-h-28 overflow-y-auto">
              <div className="text-[9.5px] font-bold uppercase tracking-wider text-neutral-400 flex items-center justify-between">
                <span>Imported Media ({xmemlSeq.assets.length})</span>
                <span className="font-mono text-[9px] text-neutral-500">Hover clip or track to preview</span>
              </div>
              {xmemlSeq.assets.map((asset, idx) => (
                <div
                  key={`${asset.fileName}-${idx}`}
                  onMouseEnter={() => {
                    if (asset.localPath) {
                      setSeqClipError(false);
                      setActiveSeqClip({
                        id: `asset-${idx}`,
                        name: asset.fileName,
                        trackLabel: asset.type === 'video' ? 'V' : 'A',
                        trackType: asset.type,
                        trackIndex: 1,
                        startFrame: 0,
                        endFrame: asset.totalFrames,
                        durationFrames: asset.totalFrames,
                        localPath: asset.localPath,
                        fileName: asset.fileName
                      });
                    }
                  }}
                  className="flex items-center justify-between px-2 py-1 rounded-md hover:bg-white/10 text-[10.5px] cursor-pointer transition-colors"
                  title={asset.localPath || asset.fileName}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {asset.type === 'video' ? (
                      <Film className="w-3 h-3 text-cyan-400 shrink-0" />
                    ) : (
                      <Volume2 className="w-3 h-3 text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate text-neutral-200">{asset.fileName}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[9.5px] text-neutral-400 shrink-0 ml-2">
                    <span>×{asset.usageCount}</span>
                    <span className="text-amber-300">{formatTimelapse(asset.totalFrames / (xmemlSeq.fps || 25))}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : showTextContent ? (
          /* Live Text / Code / Document Content Preview */
          <div className="w-full h-56 bg-[#0a0c14] flex flex-col font-mono text-[11px] overflow-hidden select-text">
            <div className="px-3 py-1.5 bg-white/5 border-b border-white/5 flex items-center justify-between text-[10px] text-gray-400">
              <span className="flex items-center gap-1.5 text-cyan-300 font-semibold">
                <FileCode className="w-3.5 h-3.5" />
                <span>Document Content</span>
              </span>
              <span>{textContent ? `${textContent.split('\n').length} lines` : textLoading ? 'Reading...' : ''}</span>
            </div>
            <div className="p-2.5 overflow-y-auto flex-1 leading-relaxed text-gray-300 font-mono text-[10.5px]">
              {textContent ? (
                textContent.split('\n').slice(0, 14).map((line, idx) => (
                  <div key={idx} className="flex gap-2.5 truncate">
                    <span className="text-gray-600 select-none w-5 text-right shrink-0">{idx + 1}</span>
                    <span className="truncate text-gray-200">{line || ' '}</span>
                  </div>
                ))
              ) : (
                <div className="flex items-center justify-center h-full text-gray-500 text-xs">
                  {textLoading ? 'Loading file content...' : 'Unable to preview content'}
                </div>
              )}
            </div>
          </div>
        ) : isCsv ? (
          <div className="w-full h-56 bg-[#0a0c14] flex flex-col font-mono text-[10px] overflow-hidden">
            <div className="px-3 py-1.5 bg-white/5 border-b border-white/5 flex items-center justify-between text-gray-400">
              <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                <Table className="w-3.5 h-3.5" />
                <span>Table Data Preview</span>
              </span>
              <span className="uppercase text-[9px] text-gray-500">{item.ext}</span>
            </div>
            <div className="p-2 overflow-hidden flex-1">
              {textContent ? (
                <table className="w-full border-collapse">
                  <tbody>
                    {textContent.split(/\r?\n/).slice(0, 7).map((line, rIdx) => (
                      <tr key={rIdx} className={rIdx === 0 ? 'bg-white/10 font-bold text-cyan-300' : 'border-b border-white/5 text-gray-300'}>
                        {line.split(item.ext.toLowerCase() === 'tsv' ? '\t' : ',').slice(0, 4).map((cell, cIdx) => (
                          <td key={cIdx} className="px-1.5 py-0.5 truncate max-w-[80px]">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="flex items-center justify-center h-full text-gray-500 text-xs">Loading table...</div>
              )}
            </div>
          </div>
        ) : isApp ? (
          <div className="w-full p-4 bg-[#0d101a] flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center mb-2">
              <Terminal className="w-6 h-6 text-sky-400" />
            </div>
            <span className="text-xs font-bold text-white truncate max-w-[240px]">{item.name}</span>
            <span className="text-[10px] text-sky-300 font-mono uppercase mt-0.5">{item.ext} Executable</span>
            <span className="text-[10px] text-gray-400 font-mono mt-1">{formatBytes(item.size)}</span>
          </div>
        ) : isArchive ? (
          <div className="w-full h-56 bg-[#0d101a] flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 bg-white/5 border-b border-white/10 flex items-center justify-between text-[10px] text-neutral-300">
              <span className="flex items-center gap-1.5 text-amber-400 font-semibold">
                <Archive className="w-3.5 h-3.5" />
                <span>
                  {archiveEntries ? `${archiveEntries.totalCount} items in archive` : `${item.ext.toUpperCase()} Archive`}
                </span>
              </span>
              <button
                onClick={async e => {
                  e.stopPropagation();
                  setExtractStatus('Extracting...');
                  const res = await mediaService.extractArchive(item.fullPath);
                  setExtractStatus(res.ok ? 'Extracted!' : res.error || 'Failed');
                }}
                className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-400/30 text-[10px] font-semibold transition-colors"
              >
                {extractStatus || 'Extract Here'}
              </button>
            </div>
            <div className="p-2.5 overflow-y-auto flex-1 font-mono text-[10.5px] text-neutral-300 space-y-1">
              {archiveLoading ? (
                <div className="flex items-center justify-center h-full text-gray-500 text-xs">Reading archive...</div>
              ) : archiveEntries && archiveEntries.entries.length > 0 ? (
                archiveEntries.entries.slice(0, 30).map((entry, idx) => (
                  <div key={idx} className="truncate text-neutral-300 hover:text-white" title={entry}>
                    {entry}
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-gray-400 text-xs">
                  <span>{item.name}</span>
                  <span className="text-[10px] text-gray-500 mt-1">{formatBytes(item.size)}</span>
                </div>
              )}
            </div>
          </div>
        ) : item.isDir ? (
          /* Folder Telemetry Summary + Format Size Contribution (No inside-folder list) */
          <div className="w-full p-3.5 flex flex-col gap-3">
            {folderLoading ? (
              <div className="py-8 text-center text-xs text-[var(--mac-text-muted)] font-mono">
                Analyzing folder telemetry...
              </div>
            ) : folderStats ? (
              <>
                {/* Top Count & Size Summary */}
                <div className="grid grid-cols-4 gap-1.5">
                  <div className="p-2 rounded-xl bg-black/15 dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] flex flex-col">
                    <span className="text-[9.5px] uppercase tracking-wider text-[var(--mac-text-muted)] font-bold flex items-center gap-1">
                      <Layers className="w-2.5 h-2.5 text-[var(--mac-accent)]" />
                      Total
                    </span>
                    <span className="text-sm font-display font-bold text-[var(--mac-text-primary)] mt-0.5">
                      {folderStats.totalItems}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/15 dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] flex flex-col">
                    <span className="text-[9.5px] uppercase tracking-wider text-[var(--mac-text-muted)] font-bold flex items-center gap-1">
                      <Folder className="w-2.5 h-2.5 text-cyan-400" />
                      Folders
                    </span>
                    <span className="text-sm font-display font-bold text-[var(--mac-text-primary)] mt-0.5">
                      {folderStats.folderCount}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/15 dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] flex flex-col">
                    <span className="text-[9.5px] uppercase tracking-wider text-[var(--mac-text-muted)] font-bold flex items-center gap-1">
                      <Film className="w-2.5 h-2.5 text-indigo-400" />
                      Videos
                    </span>
                    <span className="text-sm font-display font-bold text-[var(--mac-text-primary)] mt-0.5">
                      {folderStats.videoCount}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/15 dark:bg-white/[0.04] border border-[var(--mac-border-subtle)] flex flex-col">
                    <span className="text-[9.5px] uppercase tracking-wider text-[var(--mac-text-muted)] font-bold flex items-center gap-1">
                      <ImageIcon className="w-2.5 h-2.5 text-emerald-400" />
                      Photos
                    </span>
                    <span className="text-sm font-display font-bold text-[var(--mac-text-primary)] mt-0.5">
                      {folderStats.photoCount}
                    </span>
                  </div>
                </div>

                {/* Total Size & Other Files Pill */}
                <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-[var(--mac-accent)]/10 border border-[var(--mac-accent)]/25">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-3.5 h-3.5 text-[var(--mac-accent)]" />
                    <span className="text-[11px] font-semibold text-[var(--mac-text-secondary)]">Total File Size</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {folderStats.otherFileCount > 0 && (
                      <span className="text-[10px] font-mono text-[var(--mac-text-muted)]">
                        +{folderStats.otherFileCount} other
                      </span>
                    )}
                    <span className="text-xs font-mono font-bold text-[var(--mac-accent)]">
                      {formatBytes(folderStats.totalSize)}
                    </span>
                  </div>
                </div>

                {/* Format Contribution Breakdown */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--mac-text-muted)] px-0.5">
                    <span>Format Contribution</span>
                    <span>Size · Share</span>
                  </div>
                  {folderStats.formats.length === 0 ? (
                    <div className="text-[11px] text-[var(--mac-text-muted)] italic px-1 py-2 text-center">
                      No files in this directory level
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                      {folderStats.formats.slice(0, 5).map(fmt => (
                        <div key={fmt.ext} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                style={{ backgroundColor: fmt.color }}
                                className="w-2 h-2 rounded-full shrink-0"
                              />
                              <span className="font-mono font-bold text-[var(--mac-text-primary)]">{fmt.ext}</span>
                              <span className="text-[10px] text-[var(--mac-text-muted)]">
                                ({fmt.count} {fmt.count === 1 ? 'file' : 'files'})
                              </span>
                            </div>
                            <span className="font-mono text-[10.5px] text-[var(--mac-text-secondary)] shrink-0">
                              {formatBytes(fmt.bytes)} · {Math.round(fmt.pct)}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-black/15 dark:bg-white/10 overflow-hidden">
                            <div
                              style={{ width: `${Math.max(2, fmt.pct)}%`, backgroundColor: fmt.color }}
                              className="h-full rounded-full transition-all duration-300"
                            />
                          </div>
                        </div>
                      ))}
                      {folderStats.formats.length > 5 && (
                        <div className="text-[10px] font-mono text-[var(--mac-text-muted)] pt-0.5 text-right">
                          +{folderStats.formats.length - 5} more format{folderStats.formats.length - 5 > 1 ? 's' : ''}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <div className="w-full p-4 flex items-center gap-3">
            <MacDocumentIcon size={40} ext={item.ext} />
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-semibold truncate">{item.name}</span>
              <span className="text-[11px] text-[var(--mac-text-muted)]">{formatBytes(item.size)}</span>
            </div>
          </div>
        )}
      </div>

      {/* Metadata Overview Strip */}
      <div className="px-3 py-2 bg-black/[0.03] dark:bg-white/[0.02] border-t border-[var(--mac-border-subtle)] flex items-center justify-between text-[11px] text-[var(--mac-text-secondary)]">
        <div className="flex items-center gap-1.5 font-mono">
          <HardDrive className="w-3 h-3 text-[var(--mac-text-muted)]" />
          <span>{item.isDir && folderStats ? formatBytes(folderStats.totalSize) : formatBytes(item.size)}</span>
        </div>
        <div className="flex items-center gap-1.5 font-mono">
          <Calendar className="w-3 h-3 text-[var(--mac-text-muted)]" />
          <span>{new Date(item.mtime).toLocaleDateString()}</span>
        </div>
      </div>

      {/* Footer Quick Action Bar */}
      <div className="px-3 py-2 bg-black/5 dark:bg-white/[0.04] border-t border-[var(--mac-border)] flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              onOpenQuickLook(item);
              onClose();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/10 dark:bg-white/10 hover:bg-black/15 dark:hover:bg-white/20 text-[var(--mac-text-primary)] font-medium text-[11px] transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Quick Look</span>
            <kbd className="text-[9px] font-mono bg-black/15 dark:bg-black/40 px-1 py-0.2 rounded border border-[var(--mac-border)] ml-0.5">
              Space
            </kbd>
          </button>

          <button
            onClick={() => {
              onOpenItem(item);
              onClose();
            }}
            className="px-2.5 py-1 rounded-lg bg-[var(--mac-accent)] hover:brightness-110 text-white font-semibold text-[11px] transition-all shadow-xs"
          >
            Open
          </button>
        </div>

        <span className="text-[10px] text-[var(--mac-text-muted)] font-mono">
          Hover Preview
        </span>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { FileCode } from 'lucide-react';
import { FsItem } from '../../types';
import { mediaService } from '../../services';
import { MacDocumentIcon } from './MacIcons';

const OFFICE_EXTS = new Set(['docx', 'doc', 'xlsx', 'xls', 'pptx', 'rtf', 'odt']);
const BINARY_SKIP_EXTS = new Set([
  'exe', 'dll', 'bin', 'iso', 'zip', 'rar', '7z', 'tar', 'gz', 'lnk', 'url',
  'psd', 'psb', 'prproj', 'aep', 'mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a',
]);

export function isPreviewableDocument(ext: string): boolean {
  const clean = (ext || '').toLowerCase();
  if (!clean) return true;
  if (clean === 'pdf' || OFFICE_EXTS.has(clean)) return true;
  return !BINARY_SKIP_EXTS.has(clean);
}

export const DocumentPreviewBox: React.FC<{ item: FsItem; iconSize?: number }> = ({ item, iconSize = 76 }) => {
  const ext = (item.ext || '').toLowerCase();
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setLoading(false);
    setTruncated(false);

    if (item.isDir || ext === 'pdf') return;

    if (OFFICE_EXTS.has(ext)) {
      setLoading(true);
      mediaService
        .readDocPreview(item.fullPath)
        .then(res => {
          if (cancelled) return;
          if (res.ok && typeof res.content === 'string' && res.content.trim().length > 0) {
            setContent(res.content);
            setTruncated(Boolean(res.isTruncated));
          }
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (!BINARY_SKIP_EXTS.has(ext)) {
      setLoading(true);
      mediaService
        .readTextFile(item.fullPath, 16384)
        .then(res => {
          if (cancelled) return;
          if (res.ok && typeof res.content === 'string' && !res.content.includes('\0')) {
            setContent(res.content);
            setTruncated(Boolean(res.isTruncated));
          }
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [item.fullPath, item.isDir, ext]);

  if (ext === 'pdf') {
    return (
      <iframe
        src={mediaService.toLocalResourceUrl(item.fullPath)}
        title={item.name}
        className="w-full h-full bg-white"
      />
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center text-[var(--mac-text-muted)] gap-2">
        <FileCode className="w-8 h-8 opacity-60 animate-pulse" />
        <span className="text-[11px]">Loading document preview...</span>
      </div>
    );
  }

  if (content !== null) {
    return (
      <div className="w-full h-full overflow-auto bg-[#0d1117] text-slate-200 p-3 text-left select-text">
        <pre className="text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words">
          {content || '(Empty file)'}
        </pre>
        {truncated && (
          <div className="mt-2 pt-1.5 border-t border-white/10 text-[10px] text-amber-300 font-sans">
            Preview truncated — press Space for full Quick Look
          </div>
        )}
      </div>
    );
  }

  return <MacDocumentIcon size={iconSize} ext={item.ext} />;
};

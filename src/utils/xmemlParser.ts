export interface XmemlClip {
  id: string;
  name: string;
  trackLabel: string;
  trackType: 'video' | 'audio';
  trackIndex: number;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  localPath: string | null;
  fileName: string;
}

export interface XmemlTrack {
  label: string;
  type: 'video' | 'audio';
  index: number;
  clips: XmemlClip[];
}

export interface XmemlMediaAsset {
  fileName: string;
  localPath: string | null;
  type: 'video' | 'audio';
  usageCount: number;
  totalFrames: number;
}

export interface XmemlSequenceInfo {
  isXmeml: true;
  sequenceName: string;
  fps: number;
  isNtsc: boolean;
  durationFrames: number;
  durationSeconds: number;
  width: number;
  height: number;
  videoTrackCount: number;
  audioTrackCount: number;
  totalClipCount: number;
  tracks: XmemlTrack[];
  assets: XmemlMediaAsset[];
}

function decodePathUrl(pathUrl: string | null | undefined): string | null {
  if (!pathUrl) return null;
  let clean = pathUrl.trim();
  if (!clean) return null;

  // Handle file://localhost/C:/... or file:///C:/...
  clean = clean.replace(/^file:\/\/localhost\//i, '');
  clean = clean.replace(/^file:\/\/\//i, '');
  clean = clean.replace(/^file:\/\//i, '');

  try {
    clean = decodeURIComponent(clean);
  } catch {}

  // Convert forward slashes to Windows backslashes when drive letter is present
  if (/^[a-zA-Z]:\//.test(clean)) {
    clean = clean.replace(/\//g, '\\');
  }
  return clean;
}

function directChildText(parent: Element | null | undefined, tagName: string): string | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.tagName.toLowerCase() === tagName.toLowerCase()) {
      return child.textContent?.trim() ?? null;
    }
  }
  return null;
}

function directChild(parent: Element | null | undefined, tagName: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.tagName.toLowerCase() === tagName.toLowerCase()) {
      return child;
    }
  }
  return null;
}

function directChildren(parent: Element | null | undefined, tagName: string): Element[] {
  if (!parent) return [];
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.tagName.toLowerCase() === tagName.toLowerCase()) {
      out.push(child);
    }
  }
  return out;
}

export function parseXmemlSequence(xmlText: string): XmemlSequenceInfo | null {
  if (!xmlText || (!xmlText.includes('<xmeml') && !xmlText.includes('<sequence'))) {
    return null;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    if (doc.querySelector('parsererror')) return null;

    const seqEl = doc.querySelector('sequence');
    if (!seqEl) return null;

    const sequenceName = directChildText(seqEl, 'name') || 'Untitled Sequence';
    const rateEl = directChild(seqEl, 'rate');
    const rawTimebase = Number(directChildText(rateEl, 'timebase')) || 25;
    const isNtsc = (directChildText(rateEl, 'ntsc') || '').toUpperCase() === 'TRUE';
    const fps = isNtsc ? Number(((rawTimebase * 1000) / 1001).toFixed(3)) : rawTimebase;

    let durationFrames = Number(directChildText(seqEl, 'duration')) || 0;

    const mediaEl = directChild(seqEl, 'media');
    const videoEl = directChild(mediaEl, 'video');
    const audioEl = directChild(mediaEl, 'audio');

    const sampleChars = videoEl?.querySelector('format > samplecharacteristics');
    const width = Number(directChildText(sampleChars, 'width')) || 1920;
    const height = Number(directChildText(sampleChars, 'height')) || 1080;

    // Map <file id="..."> definitions so linked clipitems without inline <pathurl> still resolve
    const fileIdMap = new Map<string, { localPath: string | null; fileName: string }>();
    doc.querySelectorAll('file[id]').forEach(fileEl => {
      const id = fileEl.getAttribute('id');
      if (!id) return;
      const pathUrl = directChildText(fileEl, 'pathurl');
      const name = directChildText(fileEl, 'name');
      const localPath = decodePathUrl(pathUrl);
      const fileName =
        name ||
        (localPath ? localPath.split(/[\\/]/).filter(Boolean).pop() || 'Media Clip' : 'Media Clip');
      if (localPath || name) {
        fileIdMap.set(id, { localPath, fileName });
      }
    });

    const tracks: XmemlTrack[] = [];
    const assetMap = new Map<string, XmemlMediaAsset>();
    let totalClipCount = 0;
    let maxEndFrame = durationFrames;

    const parseTrackGroup = (groupEl: Element | null, type: 'video' | 'audio') => {
      const trackEls = directChildren(groupEl, 'track');
      trackEls.forEach((trackEl, idx) => {
        const trackIndex = idx + 1;
        const trackLabel = `${type === 'video' ? 'V' : 'A'}${trackIndex}`;
        const clipEls = directChildren(trackEl, 'clipitem');
        const clips: XmemlClip[] = [];

        clipEls.forEach((clipEl, cIdx) => {
          const clipName = directChildText(clipEl, 'name') || `Clip ${cIdx + 1}`;
          const startFrame = Math.max(0, Number(directChildText(clipEl, 'start')) || 0);
          const endFrame = Math.max(startFrame, Number(directChildText(clipEl, 'end')) || startFrame);
          const clipDur = Math.max(0, endFrame - startFrame);
          if (endFrame > maxEndFrame) maxEndFrame = endFrame;

          const fileEl = directChild(clipEl, 'file');
          const fileId = fileEl?.getAttribute('id') || '';
          const inlinePathUrl = directChildText(fileEl, 'pathurl');
          const inlineName = directChildText(fileEl, 'name');
          const refInfo = fileId ? fileIdMap.get(fileId) : undefined;

          const localPath = decodePathUrl(inlinePathUrl) || refInfo?.localPath || null;
          const fileName =
            inlineName ||
            refInfo?.fileName ||
            (localPath ? localPath.split(/[\\/]/).filter(Boolean).pop() || clipName : clipName);

          clips.push({
            id: clipEl.getAttribute('id') || `${trackLabel}-${cIdx}`,
            name: clipName,
            trackLabel,
            trackType: type,
            trackIndex,
            startFrame,
            endFrame,
            durationFrames: clipDur,
            localPath,
            fileName
          });

          totalClipCount++;

          const assetKey = `${type}:${localPath || fileName}`;
          const existing = assetMap.get(assetKey);
          if (existing) {
            existing.usageCount += 1;
            existing.totalFrames += clipDur;
          } else {
            assetMap.set(assetKey, {
              fileName,
              localPath,
              type,
              usageCount: 1,
              totalFrames: clipDur
            });
          }
        });

        if (clips.length > 0) {
          tracks.push({ label: trackLabel, type, index: trackIndex, clips });
        }
      });
    };

    parseTrackGroup(videoEl, 'video');
    parseTrackGroup(audioEl, 'audio');

    if (durationFrames <= 0) durationFrames = maxEndFrame;
    const durationSeconds = fps > 0 ? durationFrames / fps : 0;

    return {
      isXmeml: true,
      sequenceName,
      fps,
      isNtsc,
      durationFrames,
      durationSeconds,
      width,
      height,
      videoTrackCount: directChildren(videoEl, 'track').length,
      audioTrackCount: directChildren(audioEl, 'track').length,
      totalClipCount,
      tracks,
      assets: Array.from(assetMap.values())
    };
  } catch {
    return null;
  }
}

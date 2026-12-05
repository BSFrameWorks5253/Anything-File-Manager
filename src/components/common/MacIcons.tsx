import React, { useId } from 'react';

interface MacFolderIconProps {
  className?: string;
  size?: number;
  type?: 'generic' | 'desktop' | 'downloads' | 'pictures' | 'videos' | 'documents' | 'home';
}

/**
 * AFM Precision Glass-Blade Folder Icon
 * Signature architectural chamfered silhouette with layered translucent plates
 */
export const MacFolderIcon: React.FC<MacFolderIconProps> = ({
  className = '',
  size = 64,
  type = 'generic'
}) => {
  const uid = useId().replace(/:/g, '');
  const backId = `afmFolderBack-${uid}`;
  const frontId = `afmFolderFront-${uid}`;
  const edgeId = `afmFolderEdge-${uid}`;

  // Subtle palette shifts by folder semantics while staying cohesive
  const palette =
    type === 'videos'
      ? { backTop: '#0e7490', backBot: '#164e63', frontTop: '#22d3ee', frontMid: '#0891b2', frontBot: '#0e7490', stroke: '#67e8f9' }
      : type === 'pictures'
      ? { backTop: '#4338ca', backBot: '#312e81', frontTop: '#818cf8', frontMid: '#6366f1', frontBot: '#4338ca', stroke: '#c7d2fe' }
      : type === 'downloads'
      ? { backTop: '#047857', backBot: '#064e3b', frontTop: '#34d399', frontMid: '#10b981', frontBot: '#059669', stroke: '#a7f3d0' }
      : { backTop: '#1e293b', backBot: '#0f172a', frontTop: '#22d3ee', frontMid: '#0284c7', frontBot: '#1d4ed8', stroke: '#7dd3fc' };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.28)] transition-transform duration-200 ${className}`}
    >
      <defs>
        <linearGradient id={backId} x1="20" y1="18" x2="100" y2="102" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.backTop} />
          <stop offset="100%" stopColor={palette.backBot} />
        </linearGradient>

        <linearGradient id={frontId} x1="16" y1="36" x2="104" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.frontTop} stopOpacity="0.92" />
          <stop offset="48%" stopColor={palette.frontMid} stopOpacity="0.88" />
          <stop offset="100%" stopColor={palette.frontBot} stopOpacity="0.95" />
        </linearGradient>

        <linearGradient id={edgeId} x1="14" y1="38" x2="106" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.2" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="100%" stopColor={palette.stroke} stopOpacity="0.45" />
        </linearGradient>
      </defs>

      {/* 1. Architectural Back Plate with Angled Precision Tab */}
      <path
        d="M 16 26 C 16 21.5 19.5 18 24 18 H 48 L 58 29 H 98 C 102.5 29 106 32.5 106 37 V 92 C 106 97.5 101.5 102 96 102 H 24 C 19.5 102 16 98.5 16 94 Z"
        fill={`url(#${backId})`}
        stroke={palette.stroke}
        strokeOpacity="0.35"
        strokeWidth="1.2"
      />

      {/* 2. Inner Translucent Data Card Peeking */}
      <path
        d="M 24 31 H 88 L 94 37 V 46 H 24 Z"
        fill="#f8fafc"
        fillOpacity="0.88"
      />
      <rect x="30" y="36" width="26" height="2.4" rx="1.2" fill="#0f172a" fillOpacity="0.35" />

      {/* 3. Front Chamfered Glass-Blade Visor */}
      <path
        d="M 12 44 C 12 39.5 15.5 36 20 36 H 98 L 108 46 V 94 C 108 99.5 103.5 104 98 104 H 20 C 15.5 104 12 100.5 12 96 Z"
        fill={`url(#${frontId})`}
        stroke={palette.stroke}
        strokeOpacity="0.55"
        strokeWidth="1.3"
      />

      {/* Top Specular Edge */}
      <path
        d="M 20 37.5 H 97 L 106 46.5"
        stroke={`url(#${edgeId})`}
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Subtle Corner Accent Notch */}
      <rect x="20" y="90" width="16" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.45" />

      {/* 4. Engraved Geometric Glyphs */}
      {type === 'home' && (
        <g transform="translate(60, 71)" opacity="0.85">
          <path d="M -11 2 L 0 -9 L 11 2 V 12 H 3 V 5 H -3 V 12 H -11 Z" fill="#ffffff" fillOpacity="0.9" />
        </g>
      )}
      {type === 'desktop' && (
        <g transform="translate(60, 70)" opacity="0.85">
          <rect x="-13" y="-9" width="26" height="17" rx="2.5" stroke="#ffffff" strokeWidth="2.2" fill="none" />
          <path d="M -6 12 H 6 M 0 8 V 12" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}
      {type === 'downloads' && (
        <g transform="translate(60, 70)" opacity="0.88">
          <path d="M 0 -10 V 6 M -7 0 L 0 7 L 7 0" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M -10 11 H 10" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}
      {type === 'pictures' && (
        <g transform="translate(60, 70)" opacity="0.88">
          <rect x="-12" y="-9" width="24" height="18" rx="3" stroke="#ffffff" strokeWidth="2" fill="none" />
          <circle cx="-5" cy="-3" r="2.2" fill="#ffffff" />
          <path d="M -10 7 L -2 -1 L 4 5 L 7 2 L 10 7" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      )}
      {type === 'videos' && (
        <g transform="translate(60, 70)" opacity="0.9">
          <circle cx="0" cy="0" r="11" stroke="#ffffff" strokeWidth="2" fill="none" />
          <polygon points="-3,-5 6,0 -3,5" fill="#ffffff" />
        </g>
      )}
      {type === 'documents' && (
        <g transform="translate(60, 70)" opacity="0.88">
          <path d="M -9 -10 H 3 L 9 -4 V 10 H -9 Z" stroke="#ffffff" strokeWidth="2" fill="none" strokeLinejoin="round" />
          <path d="M -5 -2 H 5 M -5 3 H 5 M -5 7 H 1" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
};

interface MacDocumentIconProps {
  ext?: string;
  size?: number;
  className?: string;
}

/**
 * AFM Chamfered Studio File Slab Icon
 */
export const MacDocumentIcon: React.FC<MacDocumentIconProps> = ({
  ext = '',
  size = 64,
  className = ''
}) => {
  const uid = useId().replace(/:/g, '');
  const cleanExt = ext.replace('.', '').toUpperCase();

  let badgeBg = '#334155';
  let badgeText = '#f8fafc';
  let accentBar = '#64748b';

  if (['PDF'].includes(cleanExt)) {
    badgeBg = '#e11d48';
    accentBar = '#fb7185';
  } else if (['PSD', 'AI', 'PRPROJ', 'AEP'].includes(cleanExt)) {
    badgeBg = '#4f46e5';
    accentBar = '#818cf8';
  } else if (['DOC', 'DOCX', 'TXT', 'MD'].includes(cleanExt)) {
    badgeBg = '#0284c7';
    accentBar = '#38bdf8';
  } else if (['XLS', 'XLSX', 'CSV'].includes(cleanExt)) {
    badgeBg = '#059669';
    accentBar = '#34d399';
  } else if (['ZIP', 'RAR', '7Z', 'TAR'].includes(cleanExt)) {
    badgeBg = '#d97706';
    accentBar = '#fbbf24';
  } else if (['MP3', 'WAV', 'FLAC', 'AAC'].includes(cleanExt)) {
    badgeBg = '#7c3aed';
    accentBar = '#a78bfa';
  } else if (['JS', 'TS', 'TSX', 'JSX', 'JSON', 'PY', 'HTML', 'CSS'].includes(cleanExt)) {
    badgeBg = '#0891b2';
    accentBar = '#22d3ee';
  }

  const badgeLabel = cleanExt ? (cleanExt.length > 5 ? cleanExt.slice(0, 5) : cleanExt) : 'FILE';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.22)] ${className}`}
    >
      <defs>
        <linearGradient id={`afmDoc-${uid}`} x1="28" y1="12" x2="96" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="100%" stopColor="#e2e8f0" />
        </linearGradient>
      </defs>

      {/* Chamfered Slab Body */}
      <path
        d="M 28 20 C 28 15.5 31.5 12 36 12 H 74 L 96 34 V 100 C 96 104.5 92.5 108 88 108 H 36 C 31.5 108 28 104.5 28 100 Z"
        fill={`url(#afmDoc-${uid})`}
        stroke="#cbd5e1"
        strokeWidth="1.4"
      />

      {/* Top Accent Strip */}
      <rect x="34" y="20" width="24" height="4" rx="2" fill={accentBar} />

      {/* Corner Fold */}
      <path d="M 74 12 L 96 34 H 78 C 75.8 34 74 32.2 74 30 Z" fill="#cbd5e1" />

      {/* Extension Pill */}
      <rect x="36" y="56" width="48" height="22" rx="6" fill={badgeBg} />
      <text
        x="60"
        y="71"
        fill={badgeText}
        fontSize="10.5"
        fontWeight="800"
        fontFamily="'JetBrains Mono', monospace"
        textAnchor="middle"
        letterSpacing="0.5"
      >
        {badgeLabel}
      </text>

      {/* Minimalist Rule Lines */}
      <rect x="38" y="42" width="30" height="2.5" rx="1.25" fill="#94a3b8" fillOpacity="0.6" />
      <rect x="38" y="87" width="44" height="2" rx="1" fill="#94a3b8" fillOpacity="0.45" />
      <rect x="38" y="93" width="28" height="2" rx="1" fill="#94a3b8" fillOpacity="0.35" />
    </svg>
  );
};

interface MacTrafficLightsProps {
  onClose?: () => void;
  onMinimize?: () => void;
  onMaximize?: () => void;
}

/**
 * Retained for backward compatibility if referenced anywhere
 */
export const MacTrafficLights: React.FC<MacTrafficLightsProps> = () => null;

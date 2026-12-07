import React, { useId, useState } from 'react';

interface AfmLogoProps {
  size?: number;
  isOpen?: boolean;
  className?: string;
  showTitle?: boolean;
}

export const AfmLogo: React.FC<AfmLogoProps> = ({
  size = 28,
  isOpen = true,
  className = '',
  showTitle = false,
}) => {
  const [hovered, setHovered] = useState(false);
  const activeOpen = hovered ? !isOpen : isOpen;
  const uid = useId().replace(/:/g, '');

  const bgId = `afm-bg-${uid}`;
  const backId = `afm-back-${uid}`;
  const frontId = `afm-front-${uid}`;
  const glossId = `afm-gloss-${uid}`;
  const docId = `afm-doc-${uid}`;
  const badgeId = `afm-badge-${uid}`;

  return (
    <div className={`flex items-center gap-2 select-none ${className}`}>
      <div
        className="relative cursor-pointer transition-transform duration-200 hover:scale-105 flex-shrink-0"
        style={{ width: size, height: size }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        title="Anything File Manager"
      >
        <svg
          viewBox="0 0 1024 1024"
          width={size}
          height={size}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="drop-shadow-sm transition-all duration-300"
        >
          <defs>
            <linearGradient id={bgId} x1="160" y1="80" x2="864" y2="944" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1B2A4A" />
              <stop offset="55%" stopColor="#0F172A" />
              <stop offset="100%" stopColor="#090D1A" />
            </linearGradient>

            <linearGradient id={backId} x1="512" y1="180" x2="512" y2="830" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>

            <linearGradient id={frontId} x1="512" y1="360" x2="512" y2="860" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#60A5FA" />
              <stop offset="40%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#1D4ED8" />
            </linearGradient>

            <linearGradient id={glossId} x1="180" y1="380" x2="844" y2="380" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.2" />
            </linearGradient>

            <linearGradient id={docId} x1="240" y1="240" x2="780" y2="620" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#E2E8F0" />
            </linearGradient>

            <linearGradient id={badgeId} x1="512" y1="500" x2="512" y2="740" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1E3A8A" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#172554" stopOpacity="0.96" />
            </linearGradient>
          </defs>

          {/* Rounded Squircle App Backdrop */}
          <rect
            x="48"
            y="48"
            width="928"
            height="928"
            rx="220"
            fill={`url(#${bgId})`}
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="12"
          />

          {/* Folder Back Tab & Plate */}
          <path
            d="M 210 210 H 390 C 420 210 444 226 462 252 L 494 296 H 814 C 846 296 872 322 872 354 V 786 C 872 822 844 850 808 850 H 216 C 180 850 152 822 152 786 V 268 C 152 236 178 210 210 210 Z"
            fill={`url(#${backId})`}
          />

          {/* Peeking Document Sheet (Open State) */}
          {activeOpen && (
            <g>
              <rect
                x="208"
                y="264"
                width="608"
                height="320"
                rx="36"
                fill={`url(#${docId})`}
              />
              <rect x="256" y="316" width="248" height="22" rx="11" fill="#60A5FA" />
              <rect x="256" y="358" width="168" height="18" rx="9" fill="#94A3B8" opacity="0.65" />
            </g>
          )}

          {/* Folder Front Flap */}
          <path
            d={
              activeOpen
                ? 'M 176 410 H 848 C 876 410 896 434 892 462 L 866 792 C 862 826 836 850 802 850 H 222 C 188 850 162 826 158 792 L 132 462 C 128 434 148 410 176 410 Z'
                : 'M 190 364 H 834 C 858 364 876 382 876 406 V 792 C 876 824 850 850 818 850 H 206 C 174 850 148 824 148 792 V 406 C 148 382 166 364 190 364 Z'
            }
            fill={`url(#${frontId})`}
          />

          {/* Top Edge Specular Highlight */}
          <path
            d={activeOpen ? 'M 192 418 H 832' : 'M 204 372 H 820'}
            stroke={`url(#${glossId})`}
            strokeWidth="10"
            strokeLinecap="round"
          />

          {/* Centered Media Play Emblem */}
          <circle
            cx="512"
            cy={activeOpen ? 630 : 608}
            r="116"
            fill={`url(#${badgeId})`}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="10"
          />
          <path
            d={
              activeOpen
                ? 'M 476 574 L 574 630 L 476 686 Z'
                : 'M 476 552 L 574 608 L 476 664 Z'
            }
            fill="#FFFFFF"
            stroke="#FFFFFF"
            strokeWidth="10"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {showTitle && (
        <span className="text-xs font-semibold text-[var(--mac-text-primary)] tracking-tight whitespace-nowrap">
          Anything File Manager
        </span>
      )}
    </div>
  );
};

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
  const uid = useId().replace(/:/g, '');

  const bgId = `afm-b-bg-${uid}`;
  const rib1Id = `afm-b-rib1-${uid}`;
  const rib2Id = `afm-b-rib2-${uid}`;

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
            <linearGradient id={bgId} x1="140" y1="60" x2="884" y2="964" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3B82F6" />
              <stop offset="55%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1E1B4B" />
            </linearGradient>
            <linearGradient id={rib1Id} x1="220" y1="220" x2="720" y2="760" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#DBEAFE" />
            </linearGradient>
            <linearGradient id={rib2Id} x1="340" y1="420" x2="820" y2="820" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#67E8F9" />
              <stop offset="100%" stopColor="#06B6D4" />
            </linearGradient>
          </defs>

          <rect
            x="48"
            y="48"
            width="928"
            height="928"
            rx="224"
            fill={`url(#${bgId})`}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="12"
          />

          {/* Sweeping Folder Tab Wing */}
          <path
            d={
              hovered && isOpen
                ? 'M220 292 C220 232 268 188 328 188 H458 C498 188 534 208 558 240 L620 322 H770 C818 322 854 360 854 408 V482 C700 402 470 422 220 612 V292 Z'
                : 'M220 310 C220 250 268 206 328 206 H458 C498 206 534 226 558 258 L620 340 H770 C818 340 854 378 854 426 V490 C700 410 470 430 220 620 V310 Z'
            }
            fill={`url(#${rib1Id})`}
            fillOpacity="0.95"
          />

          {/* Overlapping Front Cyan Wave */}
          <path
            d="M180 650 C360 460 640 430 854 530 V734 C854 794 806 842 746 842 H288 C228 842 180 794 180 734 V650 Z"
            fill={`url(#${rib2Id})`}
          />

          {/* High-Contrast Play Chevron Core */}
          <path
            d="M466 592 L592 664 L466 736 Z"
            fill="#0F172A"
            fillOpacity="0.88"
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

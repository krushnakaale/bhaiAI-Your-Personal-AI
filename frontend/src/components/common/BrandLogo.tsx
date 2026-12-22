import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `bhaiai-mark-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--dia-accent)" />
          <stop offset="60%" stopColor="var(--dia-accent-secondary)" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="16"
        fill="var(--dia-bg-surface)"
        stroke="var(--dia-border-strong)"
        strokeWidth="2"
      />
      <path
        d="M21 18h13.5c5.8 0 10 3.4 10 8.2 0 3.1-1.7 5.5-4.5 6.7 3.6 1.1 5.8 3.9 5.8 7.8 0 5.3-4.4 8.8-10.7 8.8H21V18Zm6.2 12.1h6.8c2.6 0 4.3-1.3 4.3-3.4s-1.7-3.4-4.3-3.4h-6.8v6.8Zm0 14h7.5c3 0 4.8-1.4 4.8-3.8 0-2.4-1.8-3.8-4.8-3.8h-7.5v7.6Z"
        fill={`url(#${gradId})`}
      />
      <circle cx="48.5" cy="15.5" r="3.5" fill="var(--dia-accent)" />
    </svg>
  );
};

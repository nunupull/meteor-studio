import React, { useId } from 'react';

export const BrandLogo: React.FC<{ size?: number }> = ({ size = 20 }) => {
  const uid = useId().replace(/:/g, '');
  const leftId = `mt_l_${uid}`;
  const rightId = `mt_r_${uid}`;

  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={leftId} x1="22" y1="214" x2="128" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.78} />
          <stop offset="100%" stopColor="currentColor" />
        </linearGradient>
        <linearGradient id={rightId} x1="128" y1="178" x2="234" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B91C1C" />
          <stop offset="45%" stopColor="#E04F2E" />
          <stop offset="100%" stopColor="#FB923C" />
        </linearGradient>
      </defs>
      <path
        d="M 40.4 214 C 28.99 214 23.94 207.28 27.11 196.32 L 70.24 47 C 72.57 38.94 79.14 34 87.54 34 L 101.53 34 C 110.5 34 117.18 39.37 119.11 48.13 L 135.76 123.82 C 137.15 130.13 134.54 135.92 128.89 139.06 L 115.79 146.34 C 107.24 151.09 100.59 148.17 98.3 138.66 L 94.44 122.68 C 90.45 106.14 85.76 106.19 82.09 122.8 L 64.42 203.01 C 62.92 209.82 57.72 214 50.75 214 Z"
        fill={`url(#${leftId})`}
      />
      <path
        d="M 125.44 162.96 C 120.83 159.88 118.99 154.75 120.62 149.46 L 152.1 46.73 C 154.52 38.84 161.06 34 169.31 34 L 181.4 34 C 190.45 34 197.15 39.43 199.02 48.28 L 230.43 197.11 C 232.64 207.58 227.44 214 216.74 214 L 203.68 214 C 196.44 214 191.21 209.63 189.91 202.5 L 177.68 135.25 C 174.16 115.88 168.28 115.48 162.2 134.21 L 153.12 162.22 C 149.94 172 142.76 174.5 134.2 168.8 Z"
        fill={`url(#${rightId})`}
      />
    </svg>
  );
};

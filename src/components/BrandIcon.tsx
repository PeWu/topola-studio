import { useId } from 'react';

interface Props {
  className?: string;
}

/**
 * Topola Studio brand emblem ("Fancy Trio"): combines Topola Viewer's iconic 3-circle
 * color-blending motif (deep green + yellow -> lime green) with the Fancy Tree canopy.
 */
export function BrandIcon({ className = 'h-8 w-8' }: Props) {
  const uid = useId();
  const g1 = `${uid}-c1`;
  const g2 = `${uid}-c2`;
  const g3 = `${uid}-c3`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <radialGradient id={g1} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#15803d" />
          <stop offset="100%" stopColor="#052e16" />
        </radialGradient>
        <radialGradient id={g2} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="100%" stopColor="#fde047" />
        </radialGradient>
        <radialGradient id={g3} cx="38%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#a3e635" />
          <stop offset="100%" stopColor="#22c55e" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="#e0f7fa" />
      <path d="M0 51 H64 V49 C64 57.3 57.3 64 49 64 H15 C6.7 64 0 57.3 0 49 Z" fill="#43a047" />
      <circle cx="22" cy="24" r="14" fill="#81c784" fillOpacity="0.72" />
      <circle cx="42" cy="24" r="14" fill="#66bb6a" fillOpacity="0.72" />
      <circle cx="32" cy="30" r="15" fill="#a5d6a7" fillOpacity="0.65" />
      <path
        d="M32 56 V36 M32 39 L20 22 M32 39 L44 22"
        stroke="#5d2e0c"
        strokeWidth="3.8"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M27 56 Q32 52 37 56"
        stroke="#5d2e0c"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="20" cy="22" r="9.5" fill={`url(#${g1})`} stroke="#052e16" strokeWidth="1.8" />
      <circle cx="44" cy="22" r="9.5" fill={`url(#${g2})`} stroke="#3f6212" strokeWidth="1.8" />
      <circle cx="32" cy="42" r="9.8" fill={`url(#${g3})`} stroke="#14532d" strokeWidth="1.8" />
    </svg>
  );
}

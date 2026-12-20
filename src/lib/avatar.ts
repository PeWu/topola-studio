function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Generates a simple SVG avatar graphic with initials as UTF-8 bytes for bundled sample trees. */
export function makeAvatarSvg(initials: string, bg: string, fg: string): Uint8Array {
  const safeInitials = escapeXml(initials);
  const safeBg = escapeXml(bg);
  const safeFg = escapeXml(fg);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="${safeBg}"/>
  <circle cx="64" cy="48" r="22" fill="${safeFg}" fill-opacity="0.2"/>
  <path d="M26 112 C26 86 102 86 102 112" fill="${safeFg}" fill-opacity="0.2"/>
  <text x="64" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="${safeFg}">${safeInitials}</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

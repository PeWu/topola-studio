/** Generates a simple SVG avatar graphic with initials as UTF-8 bytes for bundled sample trees. */
export function makeAvatarSvg(initials: string, bg: string, fg: string): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="24" fill="${bg}"/>
  <circle cx="64" cy="48" r="22" fill="${fg}" fill-opacity="0.2"/>
  <path d="M26 112 C26 86 102 86 102 112" fill="${fg}" fill-opacity="0.2"/>
  <text x="64" y="72" text-anchor="middle" font-family="system-ui,sans-serif" font-size="38" font-weight="700" fill="${fg}">${initials}</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

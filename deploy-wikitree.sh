#!/bin/bash
set -euo pipefail

if [[ ! -s dist/index.html ]]; then
  echo "Error: dist/index.html is missing or empty. Run pnpm build:wikitree first." >&2
  exit 1
fi
: "${LFTP_PASSWORD:?LFTP_PASSWORD must be set}"

echo Copying files...
# Remove previous backup if present (best-effort so first-time deploys still succeed)
lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF' || true
  rm -r www/topola-studio.old
EOF

lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF'
  set cmd:fail-exit yes
  mkdir -p -f www/topola-studio.new
  mirror -R --delete -p dist/ www/topola-studio.new/
EOF

# Move previous live deployment aside (best-effort so first-time deploys still succeed)
lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF' || true
  mv www/topola-studio www/topola-studio.old
EOF

lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF'
  set cmd:fail-exit yes
  mv www/topola-studio.new www/topola-studio
EOF
echo Done.

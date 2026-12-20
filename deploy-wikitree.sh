#!/bin/bash
set -euo pipefail

if [[ ! -s dist/index.html ]]; then
  echo "Error: dist/index.html is missing or empty. Run pnpm build:wikitree first." >&2
  exit 1
fi
: "${LFTP_PASSWORD:?LFTP_PASSWORD must be set}"

echo Copying files...
# Upload staged build first; if mirror fails, live deployment is untouched.
lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF'
  set cmd:fail-exit yes
  mkdir -p -f www/topola-studio.new
  mirror -R --delete -p dist/ www/topola-studio.new/
EOF

# Perform the backup removal + live directory swap in a single SFTP session to minimize the swap window.
# On first-time deploy when www/topola-studio does not exist yet, promote www/topola-studio.new directly.
lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << 'EOF'
  set cmd:fail-exit no
  rm -r www/topola-studio.old
  set cmd:fail-exit yes
  ls www/topola-studio >/dev/null 2>&1 && mv www/topola-studio www/topola-studio.old || true
  mv www/topola-studio.new www/topola-studio
EOF
echo Done.

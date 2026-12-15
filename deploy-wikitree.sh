#!/bin/bash
set -e

echo Copying files...
lftp --env-password sftp://wiech13@apps-sftp.wikitree.com << EOF
  mkdir -f www/topola-studio.new
  mirror -R -p dist/ www/topola-studio.new/
  rm -r www/topola-studio.old
  mv www/topola-studio www/topola-studio.old
  mv www/topola-studio.new www/topola-studio
EOF
echo Done.

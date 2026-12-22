#!/bin/bash
set -euo pipefail

if [[ ! -s dist/index.html ]]; then
  echo "Error: dist/index.html is missing or empty. Run pnpm build:wikitree first." >&2
  exit 1
fi
: "${LFTP_PASSWORD:?LFTP_PASSWORD must be set}"

remote() {
  lftp --env-password sftp://wiech13@apps-sftp.wikitree.com <<COMMANDS
set cmd:fail-exit yes
cd www
$1
COMMANDS
}

live=topola-studio
backup=$live.old
stage=$live.new
# A failed listing must not be mistaken for a first deployment.
entries=$(remote 'cls -1')
has_dir() { grep -Fxq -e "$1" -e "$1/" <<< "$entries"; }
had_live=false
if has_dir "$live"; then
  had_live=true
elif has_dir "$backup"; then
  remote "mv $backup $live"
  had_live=true
fi

remote "mkdir -p -f $stage
mirror -R --delete -p dist/ $stage/"
remote "cat $stage/index.html" | cmp - dist/index.html

swap="mv $stage $live"
if $had_live; then
  if has_dir "$live" && has_dir "$backup"; then
    # An interrupted verification may have left both versions. Do not discard
    # the last known good release unless the current build matches live.
    remote "cat $live/index.html" | cmp - dist/index.html
    remote "rm -r $backup"
  fi
  swap="mv $live $backup
$swap"
fi
# Keep both renames in one session. A lost reply may mean promotion actually
# succeeded, so inspect the remote state before attempting a restore.
if ! remote "$swap"; then
  entries=$(remote 'cls -1')
  if $had_live && ! has_dir "$live" && has_dir "$backup"; then
    remote "mv $backup $live"
  fi
  exit 1
fi
if ! remote "cat $live/index.html" | cmp - dist/index.html; then
  if $had_live; then
    remote "mv $live $stage
mv $backup $live"
  fi
  exit 1
fi
if $had_live; then remote "rm -r $backup"; fi
echo Done.

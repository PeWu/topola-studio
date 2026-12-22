#!/bin/bash
# Execute the deployment command subset against the test's local www directory.
set -eu
source_dir=$PWD/dist
while read -r command arg rest; do
  case "$command" in
    set) ;;
    cd) cd "$arg" ;;
    cls) ls -1 ;;
    mkdir) mkdir -p "${rest##* }" ;;
    mirror)
      [[ $FAIL != mirror ]]
      cp "$source_dir/index.html" "${rest##* }"
      ;;
    mv)
      [[ $FAIL != "$arg" ]]
      [[ ! -e $rest ]]
      mv "$arg" "$rest"
      ;;
    cat)
      if [[ $FAIL == verify && $arg == topola-studio/index.html ]]; then
        echo broken
      else
        cat "$arg"
      fi
      ;;
    rm) rm -r "$rest" ;;
    *) exit 2 ;;
  esac
done

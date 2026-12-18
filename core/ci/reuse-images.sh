#!/usr/bin/env bash
# Gives the images of a commit that already passed this commit's tag too, so what did not change is not built again.
#   bash core/ci/reuse-images.sh <passed commit> <new commit> <image> ...
# Prints the images that could not be reused, one per line: those have to be built.
set -uo pipefail
from="$1" to="$2"; shift 2
for image in "$@"; do
  if [ -z "$from" ] || ! docker buildx imagetools create -t "$image:$to" "$image:$from" >/dev/null 2>&1; then echo "$image"; fi
done

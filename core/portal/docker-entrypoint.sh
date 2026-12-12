#!/bin/sh
# Clones the standards repository into /repo on first start (a volume keeps it) and updates it on later starts, sets up
# git, then starts the portal.
# PORTAL_REPO_URL: the repository to clone. GITHUB_TOKEN (optional): lets the portal push apps; without it, pushes fail.
set -eu
repo="${PORTAL_REPO_ROOT:-/repo}"
if [ ! -d "$repo/.git" ]; then
  git clone --branch "${PORTAL_REPO_BRANCH:-main}" "${PORTAL_REPO_URL:?set PORTAL_REPO_URL}" "$repo"
fi
git config --global --add safe.directory "$repo"
git config --global user.name "${PORTAL_GIT_NAME:-Standards Portal}"
git config --global user.email "${PORTAL_GIT_EMAIL:-portal@dashapp.cloud}"
if [ -n "${GITHUB_TOKEN:-}" ]; then
  # The token is read from the environment at push time; it is never written to disk.
  git config --global credential.helper '!f() { echo username=x-access-token; echo "password=$GITHUB_TOKEN"; }; f'
fi
# Pick up apps and standards pushed since the last start. A failed update (offline, local commits) is not fatal:
# the portal starts with the copy it has.
git -C "$repo" pull --ff-only --quiet || echo "portal: could not update $repo; using the existing copy" >&2
exec node /app/server/index.ts

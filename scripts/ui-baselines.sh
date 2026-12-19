#!/bin/sh
# Regenerates the Linux screenshot baselines of the `ui` Playwright project (e2e/ui) inside the
# pinned Playwright Docker image, so they match CI pixel for pixel on any host.
#
#   sh scripts/ui-baselines.sh            # update baselines
#   sh scripts/ui-baselines.sh --check    # compare against committed baselines only
#
# The repository is mounted read-only and copied inside the container (without node_modules),
# so the host's install is never touched; only e2e/ui/*-snapshots are written back.
set -eu

PLAYWRIGHT_VERSION=$(node -p "require('./package.json').devDependencies['@playwright/test'].replace(/^[^0-9]*/, '')")
PNPM_VERSION=$(node -p "require('./package.json').packageManager.split('@')[1]")
UPDATE="--update-snapshots=all"
if [ "${1:-}" = "--check" ]; then
  UPDATE=""
fi

# Git Bash on Windows: keep container paths as written and give Docker a Windows host path.
export MSYS_NO_PATHCONV=1
HOST_DIR=$(pwd -W 2>/dev/null || pwd)

docker run --rm \
  -v "${HOST_DIR}":/src:ro \
  -v "${HOST_DIR}/e2e/ui":/out \
  -e CI=1 \
  "mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble" \
  sh -c "set -eu
    mkdir /work && cd /src
    tar --exclude=node_modules --exclude=storybook-static --exclude=dist --exclude=.git \
      --exclude=test-results --exclude=playwright-report -cf - . | tar -xf - -C /work
    cd /work
    npm install -g --silent pnpm@${PNPM_VERSION}
    # Only Storybook and Playwright are needed. The CLI and server require native PTY builds.
    pnpm --filter learn-rig-workspace --filter @learn-rig/ui --filter @learn-rig/contract install --frozen-lockfile
    pnpm --filter @learn-rig/ui build-storybook --quiet
    pnpm exec playwright test --project ui ${UPDATE}
    if [ -n '${UPDATE}' ]; then cp -r e2e/ui/*-snapshots /out/; fi"

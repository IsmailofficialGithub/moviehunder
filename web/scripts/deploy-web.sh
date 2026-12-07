#!/usr/bin/env bash
# Deploy the offstream.co website on the server (runs as the deployer user, piped in over SSH by
# .github/workflows/deploy-web.yml). Builds in a separate folder while the live site keeps serving,
# swaps the build in, reloads PM2, and rolls back if the new build doesn't answer.
set -euo pipefail

APP_DIR=/srv/ismail_data/movie_hunder_web
WEB="$APP_DIR/web"
BUILD="$APP_DIR/.build"
PORT=3030
NAME=moviehunter-web
export NEXT_TELEMETRY_DISABLED=1

cd "$APP_DIR"
git fetch -q origin main
git reset -q --hard origin/main
echo "Deploying $(git log -1 --format='%h %s')"

# Build in a copy so the running site is untouched until the swap.
mkdir -p "$BUILD"
rsync -a --delete --exclude node_modules --exclude .next --exclude .lock.installed "$WEB/" "$BUILD/"
cp "$WEB/.env.production.local" "$BUILD/.env.production.local"
cd "$BUILD"
if ! cmp -s package-lock.json .lock.installed 2>/dev/null; then
  npm ci --no-audit --no-fund --loglevel=error
  cp package-lock.json .lock.installed
fi
npm run build

# Runtime dependencies for the live folder.
cd "$WEB"
if ! cmp -s package-lock.json .lock.installed 2>/dev/null; then
  npm ci --no-audit --no-fund --loglevel=error
  cp package-lock.json .lock.installed
fi

# Swap the build in (keep the previous one for rollback).
if [ -d "$WEB/.next" ]; then
  rm -rf "$WEB/.next.prev"
  mv "$WEB/.next" "$WEB/.next.prev"
fi
cp -a "$BUILD/.next" "$WEB/.next"

if pm2 describe "$NAME" >/dev/null 2>&1; then
  pm2 reload "$NAME" --update-env
else
  pm2 start node_modules/next/dist/bin/next --name "$NAME" --max-memory-restart 1500M -- start -p "$PORT" -H 127.0.0.1
fi
pm2 save >/dev/null

# Health check; roll back on failure.
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/"; then
    echo "Website is up."
    exit 0
  fi
  sleep 2
done

echo "New build did not answer; rolling back." >&2
if [ -d "$WEB/.next.prev" ]; then
  rm -rf "$WEB/.next"
  mv "$WEB/.next.prev" "$WEB/.next"
  pm2 reload "$NAME" --update-env
fi
exit 1

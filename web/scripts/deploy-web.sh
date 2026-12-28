#!/usr/bin/env bash
# Deploy the offstream.co website as a Docker container (runs as the deployer user, piped in over SSH
# by .github/workflows/deploy-web.yml). Builds while the live site keeps serving, then swaps the
# container, and goes back to the previous image (or PM2, the first time) if the new one isn't healthy.
set -euo pipefail

APP_DIR=/srv/ismail_data/movie_hunder_web
WEB="$APP_DIR/web"
STATE_FILE="$APP_DIR/.release" # tag of the image that is live
NAME=moviehunter-web

cd "$APP_DIR"
git fetch -q origin main
git reset -q --hard origin/main
TAG=$(git rev-parse --short=12 HEAD)
PREVIOUS=$(cat "$STATE_FILE" 2>/dev/null || true)
echo "Deploying $(git log -1 --format='%h %s') (previous: ${PREVIOUS:-PM2})"

compose() { RELEASE="$1" docker compose -f "$WEB/docker-compose.prod.yml" "${@:2}"; }
under_pm2() { pm2 describe "$NAME" >/dev/null 2>&1; }

mkdir -p "$WEB/.data"
# Host network: the build asks the API on 127.0.0.1 for the pages it prepares in advance.
docker build -q --network host --secret "id=web_env,src=$WEB/.env.production.local" -t "$NAME:$TAG" "$WEB"

# The first time, PM2 still owns the port.
if under_pm2; then pm2 stop "$NAME" >/dev/null; fi

if compose "$TAG" up -d --wait --wait-timeout 90; then
  echo "$TAG" > "$STATE_FILE"
  if under_pm2; then
    pm2 delete "$NAME" >/dev/null
    pm2 save >/dev/null
  fi
  # Keep this release and the previous one for rollback.
  docker images "$NAME" --format '{{.Repository}}:{{.Tag}}' | grep -vE ":($TAG|${PREVIOUS:-none})$" | xargs -r docker rmi >/dev/null 2>&1 || true
  echo "Website is up."
  exit 0
fi

echo "New container is not healthy; rolling back." >&2
compose "$TAG" logs --tail 40 >&2 || true
if [ -n "$PREVIOUS" ]; then
  compose "$PREVIOUS" up -d
else
  compose "$TAG" down || true
  if under_pm2; then pm2 start "$NAME" >/dev/null; fi
fi
exit 1

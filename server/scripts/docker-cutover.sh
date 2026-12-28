#!/bin/bash
# One-time move of the backend from PM2 to Docker. Run on the server:
#   sudo bash /srv/ismail_data/movie_hunder/server/scripts/docker-cutover.sh
# The site's API is away for about 20-40 seconds. If the containers don't become healthy, PM2 is
# started again and nothing else changes. Only MovieHunter's own PM2 entries are touched.
set -euo pipefail

SERVER_DIR=$(cd "$(dirname "$0")/.." && pwd)
DEPLOY_PATH=$(dirname "$SERVER_DIR")
OWNER=$(stat -c %U "$SERVER_DIR")
ROOT_APPS=(moviehunter-api moviehunter-relay moviehunter-party)
OWNER_APPS=(moviehunter-mb)

[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }
[ ! -f "$DEPLOY_PATH/.release" ] || { echo "Already moved to Docker ($(cat "$DEPLOY_PATH/.release"))."; exit 0; }
TAG=$(cat "$DEPLOY_PATH/.release-ready") || { echo "No images yet: run the Deploy Backend workflow first."; exit 1; }
docker image inspect "moviehunter-server:$TAG" "moviehunter-browser:$TAG" >/dev/null

root_pm2() { HOME=/root /usr/bin/pm2 "$@"; }
owner_pm2() { sudo -iu "$OWNER" pm2 "$@"; }
compose() { RELEASE="$TAG" docker compose -f "$SERVER_DIR/docker-compose.prod.yml" "$@"; }

# Runs on any exit before the move is complete: a failed step, Ctrl+C or a lost connection.
back_to_pm2() {
  trap - EXIT
  trap "" HUP INT TERM
  set +e
  echo "Not healthy. Going back to PM2..."
  compose logs --tail 25 || true
  compose down || true
  root_pm2 start "${ROOT_APPS[@]}" || true
  owner_pm2 start "${OWNER_APPS[@]}" || true
  echo "Back on PM2. Nothing was lost."
  exit 1
}

echo "Updating the database..."
compose run --rm --no-deps -T api npx --no-install prisma migrate deploy

echo "Stopping PM2 apps and starting containers ($TAG)..."
trap back_to_pm2 EXIT
trap "exit 1" HUP INT TERM
root_pm2 stop "${ROOT_APPS[@]}" >/dev/null
owner_pm2 stop "${OWNER_APPS[@]}" >/dev/null
compose up -d --wait --wait-timeout 120 api relay
compose up -d party mb
curl -fsS -o /dev/null -m 15 --retry 4 --retry-all-errors --retry-delay 3 -H "Origin: https://offstream.co" https://api.offstream.co/api
trap - EXIT HUP INT TERM

# Healthy: PM2 must not bring the old copies back after a reboot.
echo "$TAG" > "$DEPLOY_PATH/.release"
chown "$OWNER:" "$DEPLOY_PATH/.release"
rm -f "$DEPLOY_PATH/.release-ready"
root_pm2 delete "${ROOT_APPS[@]}" >/dev/null && root_pm2 save >/dev/null
owner_pm2 delete "${OWNER_APPS[@]}" >/dev/null && owner_pm2 save >/dev/null
compose ps
echo "Backend now runs in Docker."

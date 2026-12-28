#!/bin/bash
# Deploy the backend as Docker containers (docker-compose.prod.yml). Runs on the server, started by
# .github/workflows/deploy-backend.yml. Rolls back to the previous image if the new one isn't healthy.
set -euo pipefail

# Fail loud if DEPLOY_PATH is not set: prevents dangerous rm -rf on unset paths
: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"

BACKUP_BASE="$DEPLOY_PATH/backups"
SERVER_DIR="$DEPLOY_PATH/server"
TRANSFER_DIR="$DEPLOY_PATH/transfer"
STATE_FILE="$DEPLOY_PATH/.release" # tag of the image that is live
GIT_SHA="${GIT_SHA:-$(date +%s)}"
TAG="${GIT_SHA:0:12}"
TS=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="$BACKUP_BASE/release_${TS}_${GIT_SHA}"
SERVICES=(api relay party mb)
PREVIOUS=$(cat "$STATE_FILE" 2>/dev/null || true)

compose() { RELEASE="$1" docker compose -f "$SERVER_DIR/docker-compose.prod.yml" "${@:2}"; }

echo "Deploying backend $TAG (previous: ${PREVIOUS:-none})"
mkdir -p "$BACKUP_DIR/code" "$TRANSFER_DIR"

for f in release.tar.gz .env .dev.vars; do
  [ -f "$TRANSFER_DIR/$f" ] || { echo "ERROR: $TRANSFER_DIR/$f not found"; exit 1; }
done

echo "[1/6] Saving the database, code and settings..."
docker exec moviehunter-postgres pg_dump -U postgres Test_movies | gzip > "$BACKUP_DIR/pre_migration_db.sql.gz"
rsync -a --exclude node_modules --exclude .wrangler "$SERVER_DIR/" "$BACKUP_DIR/code/"

echo "[2/6] Keeping the newest 10 backups..."
find "$BACKUP_BASE" -mindepth 1 -maxdepth 1 -type d -name "release_*" | sort -r | tail -n +11 | while read -r old; do
  rm -rf "$old"
done

restore_code() { rsync -a "$BACKUP_DIR/code/" "$SERVER_DIR/"; }

rollback() {
  echo "ERROR: $1"
  restore_code
  if [ -n "$PREVIOUS" ]; then
    echo "[ROLLBACK] Starting $PREVIOUS again..."
    compose "$PREVIOUS" up -d "${SERVICES[@]}"
  fi
  # Migrations only add things, so the old code keeps working on the new schema.
  echo "[ROLLBACK] Done. Database copy from before this release: $BACKUP_DIR/pre_migration_db.sql.gz"
  exit 1
}

echo "[3/6] Unpacking..."
tar -xzf "$TRANSFER_DIR/release.tar.gz" -C "$SERVER_DIR"
cp "$TRANSFER_DIR/.env" "$TRANSFER_DIR/.dev.vars" "$SERVER_DIR/"

echo "[4/6] Building images (the live site keeps running)..."
docker build -q --target app -t "moviehunter-server:$TAG" "$SERVER_DIR" || { restore_code; exit 1; }
docker build -q --target browser -t "moviehunter-browser:$TAG" "$SERVER_DIR" || { restore_code; exit 1; }

# Before the one-time move, PM2 still owns the ports. Leave it running and stop here.
if [ -z "$PREVIOUS" ]; then
  echo "$TAG" > "$DEPLOY_PATH/.release-ready"
  echo "Images are ready, but the backend still runs under PM2."
  echo "To switch: sudo bash $SERVER_DIR/scripts/docker-cutover.sh"
  exit 0
fi

echo "[5/6] Updating the database..."
compose "$TAG" run --rm --no-deps -T api npx --no-install prisma migrate deploy || rollback "database update failed"

echo "[6/6] Starting containers and waiting until they are healthy..."
compose "$TAG" up -d --wait --wait-timeout 120 api relay || rollback "API or relay is not healthy"
# Watch parties and the link finder are optional: a problem there never takes the site down.
compose "$TAG" up -d party mb || echo "WARNING: party or mb did not start"

edge=000
for _ in 1 2 3 4 5; do
  edge=$(curl -s -o /dev/null -w "%{http_code}" -m 8 -H "Origin: https://offstream.co" https://api.offstream.co/api || true)
  [ "$edge" = 200 ] && break
  sleep 4
done
[ "$edge" = 200 ] || rollback "https://api.offstream.co answered $edge"

echo "$TAG" > "$STATE_FILE"
rm -f "$TRANSFER_DIR/release.tar.gz" "$TRANSFER_DIR/.env" "$TRANSFER_DIR/.dev.vars"
# Keep this release and the previous one for rollback.
for repo in moviehunter-server moviehunter-browser; do
  docker images "$repo" --format '{{.Repository}}:{{.Tag}}' | grep -vE ":($TAG|$PREVIOUS)$" | xargs -r docker rmi >/dev/null 2>&1 || true
done
compose "$TAG" ps
echo "Backend $TAG is live."

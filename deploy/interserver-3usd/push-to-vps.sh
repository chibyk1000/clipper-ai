#!/usr/bin/env bash
set -euo pipefail

# Push only the lightweight Python AI Worker + Stream Watcher bundle directly from your Mac
# to your InterServer VPS (no git clone, no node_modules, no apps/web uploaded).
#
# Usage:
#   First deploy:   ./deploy/interserver-3usd/push-to-vps.sh root@YOUR_VPS_IP --install
#   Code updates:   ./deploy/interserver-3usd/push-to-vps.sh root@YOUR_VPS_IP

if [ $# -lt 1 ]; then
  echo "Usage: $0 <user@vps-ip> [--install]"
  exit 1
fi

REMOTE_HOST="$1"
DO_INSTALL="${2:-}"
REMOTE_DIR="${REMOTE_DIR:-/opt/clipper-ai}"
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

echo "==> Creating remote directories on ${REMOTE_HOST}:${REMOTE_DIR}..."
ssh "$REMOTE_HOST" "mkdir -p ${REMOTE_DIR}/services/ai-worker ${REMOTE_DIR}/services/stream-watcher ${REMOTE_DIR}/deploy/interserver-3usd"

echo "==> Syncing AI Worker, Stream Watcher, and systemd files..."
rsync -avz --delete \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  --exclude '.venv' \
  --exclude '.pytest_cache' \
  --exclude 'tests' \
  "${REPO_ROOT}/services/ai-worker/src" \
  "${REPO_ROOT}/services/ai-worker/requirements.txt" \
  "${REMOTE_HOST}:${REMOTE_DIR}/services/ai-worker/"

rsync -avz --delete \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  --exclude '.pytest_cache' \
  --exclude 'tests' \
  "${REPO_ROOT}/services/stream-watcher/stream_watcher" \
  "${REMOTE_HOST}:${REMOTE_DIR}/services/stream-watcher/"

rsync -avz \
  "${REPO_ROOT}/deploy/interserver-3usd/" \
  "${REMOTE_HOST}:${REMOTE_DIR}/deploy/interserver-3usd/"

rsync -avz \
  "${REPO_ROOT}/.env.example" \
  "${REMOTE_HOST}:${REMOTE_DIR}/.env.example"

if [ "$DO_INSTALL" = "--install" ]; then
  echo "==> Running first-time VPS setup script..."
  ssh "$REMOTE_HOST" "chmod +x ${REMOTE_DIR}/deploy/interserver-3usd/install-vps.sh && APP_DIR=${REMOTE_DIR} ${REMOTE_DIR}/deploy/interserver-3usd/install-vps.sh"
else
  echo "==> Restarting Clipper AI systemd services..."
  ssh "$REMOTE_HOST" "systemctl restart clipper-ai-worker clipper-stream-watcher && systemctl is-active clipper-ai-worker clipper-stream-watcher"
fi

echo ""
echo "✅ Push complete to ${REMOTE_HOST}:${REMOTE_DIR}"

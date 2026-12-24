#!/usr/bin/env bash
set -euo pipefail

# Clipper AI — Lightweight Zero-Docker Installer for $3 InterServer VPS (Ubuntu / Debian)
# Runs ONLY the Python AI/FFmpeg worker + Live Stream Watcher (web runs on Vercel, DB on Neon/Supabase, media on Cloudflare R2)

APP_DIR="${APP_DIR:-/opt/clipper-ai}"

echo "==> [1/6] Installing system packages (FFmpeg, libass, fonts, Python 3)..."
apt-get update -y
apt-get install -y --no-install-recommends \
  ffmpeg \
  libass9 \
  fonts-dejavu-core \
  python3 \
  python3-venv \
  python3-pip \
  libgl1 \
  libglib2.0-0 \
  git \
  curl \
  cron

echo "==> [2/6] Configuring swap file (4GB safety net for FFmpeg on KVM VPS)..."
if [ ! -f /swapfile ]; then
  if fallocate -l 4G /swapfile 2>/dev/null; then
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile || echo "    (Skipped swapon — likely OpenVZ container, continuing safely)"
    grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  else
    echo "    (Skipped swapfile creation — container does not permit swap)"
  fi
fi

echo "==> [3/6] Setting up Python virtualenv & lightweight dependencies..."
cd "$APP_DIR"
python3 -m venv services/ai-worker/.venv
services/ai-worker/.venv/bin/pip install --upgrade pip
# System ffmpeg is already installed above, so skip downloading the heavy static-ffmpeg binary
grep -v '^static-ffmpeg' services/ai-worker/requirements.txt > /tmp/clipper-vps-reqs.txt
services/ai-worker/.venv/bin/pip install --no-cache-dir -r /tmp/clipper-vps-reqs.txt
rm -f /tmp/clipper-vps-reqs.txt

echo "==> [4/6] Verifying .env file..."
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  echo "    Created $APP_DIR/.env from .env.example."
  echo "    IMPORTANT: Edit $APP_DIR/.env with your Neon/Supabase DATABASE_URL, Cloudflare R2 S3_* keys, DEEPGRAM_API_KEY, and GEMINI_API_KEY!"
fi

echo "==> [5/6] Installing systemd services (clipper-ai-worker & clipper-stream-watcher)..."
cp "$APP_DIR/deploy/interserver-3usd/clipper-ai-worker.service" /etc/systemd/system/
cp "$APP_DIR/deploy/interserver-3usd/clipper-stream-watcher.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable clipper-ai-worker clipper-stream-watcher
systemctl restart clipper-ai-worker clipper-stream-watcher

echo "==> [6/6] Installing 5-minute scheduled social publisher cron..."
if grep -q '^NEXT_PUBLIC_APP_URL=' "$APP_DIR/.env"; then
  APP_URL=$(grep '^NEXT_PUBLIC_APP_URL=' "$APP_DIR/.env" | head -n1 | cut -d'=' -f2- | tr -d '"' | tr -d "'")
  if [ -n "$APP_URL" ]; then
    CRON_LINE="*/5 * * * * curl -fsS -X POST ${APP_URL%/}/api/social/dispatch >/dev/null 2>&1"
    (crontab -l 2>/dev/null | grep -v '/api/social/dispatch'; echo "$CRON_LINE") | crontab -
    echo "    Installed cron calling ${APP_URL%/}/api/social/dispatch every 5 mins."
  fi
fi

echo ""
echo "✅ Clipper AI VPS workers installed!"
echo "   Check status:  systemctl status clipper-ai-worker clipper-stream-watcher"
echo "   Tail logs:     journalctl -u clipper-ai-worker -f"
echo "   Seed memes:    cd $APP_DIR && PYTHONPATH=services/ai-worker services/ai-worker/.venv/bin/python -m src.seed_memes"

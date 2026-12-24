# Deploying Clipper AI on a $3 InterServer VPS (+ Free Tiers)

This setup runs the entire SaaS platform for **$3/month fixed cost** by pushing only the lightweight Python `ai-worker` + `stream-watcher` directly from your Mac to the VPS via `rsync` (no `git clone` on the server, no `node_modules`, and no Docker RAM overhead), while offloading Web, DB, and Video CDN to free tiers:

- **Web App (`apps/web`):** Vercel Hobby ($0)
- **PostgreSQL:** Neon or Supabase Free Tier ($0)
- **Video & Meme Storage / CDN:** Cloudflare R2 (10 GB free, $0 egress)
- **AI Models:** Deepgram API ($200 free credit) + Gemini 2.5 Flash API
- **FFmpeg Worker + Kick/Twitch Watcher:** Your $3 InterServer VPS (~450–650 MB peak RAM)

---

## 1. Prepare Cloud Free Tiers (5 mins)
1. **Neon / Supabase:** Create a Postgres DB → copy `DATABASE_URL` → run `DATABASE_URL="..." pnpm db:bootstrap` from your Mac.
2. **Cloudflare R2:** Create bucket `clipper-ai`, enable Public Access (`https://media.yourdomain.com`), add CORS for your domain, and create an R2 API token.
3. **Vercel:** Deploy `apps/web` (either via GitHub or `npx vercel --prod` from `apps/web`), adding `DATABASE_URL`, `STORAGE_BACKEND=s3`, `S3_*`, `S3_PUBLIC_BASE_URL`, `NEXT_PUBLIC_APP_URL`, `AUTH_SECRET`, and **`AUTO_SPAWN_WORKER=false`**.

## 2. First Push & Install from Your Mac (No Git Clone on VPS)
Run this from your Mac inside `/Users/mac/Desktop/apps/fullstack/clipper ai`:
```bash
./deploy/interserver-3usd/push-to-vps.sh root@YOUR_VPS_IP --install
```
This uploads only the Python worker & watcher code (~100 KB total), installs system `ffmpeg` + Python venv, sets up swap, and registers both `systemd` services.

## 3. Set Production `.env` on the VPS & Seed Starter Memes
```bash
ssh root@YOUR_VPS_IP
nano /opt/clipper-ai/.env
```
Fill in your Neon/Supabase `DATABASE_URL`, Cloudflare R2 `STORAGE_BACKEND="s3"` + `S3_*`, `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, `NEXT_PUBLIC_APP_URL`, and these low-RAM guards:
```env
FFMPEG_THREADS="1"
MAX_INGEST_HEIGHT="720"
```
Then restart services and seed the 6 starter meme videos into Cloudflare R2 + Postgres once:
```bash
systemctl restart clipper-ai-worker clipper-stream-watcher
cd /opt/clipper-ai
PYTHONPATH=services/ai-worker services/ai-worker/.venv/bin/python -m src.seed_memes
```

## 4. Pushing Future Updates from Your Mac (1 Command)
Whenever you change worker or watcher code locally, push & restart in one step (never touches your VPS `.env`):
```bash
./deploy/interserver-3usd/push-to-vps.sh root@YOUR_VPS_IP
```

## 5. Useful Commands on Your VPS
```bash
# Check worker status
systemctl status clipper-ai-worker clipper-stream-watcher

# Stream live FFmpeg & AI logs
journalctl -u clipper-ai-worker -f
journalctl -u clipper-stream-watcher -f
```

# Clipper AI — Video & Livestream Clipping SaaS Platform

Turn **Kick, Twitch, YouTube, Rumble streams, VODs, and uploaded videos** into viral 9:16 short-form clips with:
- **Multi-Signal High-Catching Moment Detection** (WhisperX / Deepgram word-level ASR, Audio Hype DSP + VAD, Visual Action optical flow, and Gemini 2.5 Flash multimodal scoring)
- **AI Meme Director & FFmpeg Compositor** (vector-matched cutaway memes, green-screen `chromakey` overlays, Picture-in-Picture reactions, and automatic cutaway-synced `.ass` karaoke captions)
- **Streamer Facecam + Gameplay Auto-Split** (YOLO / OpenCV facecam detection + active-speaker tracking)
- **Full SaaS Studio** (Next.js 15, PostgreSQL + Drizzle, atomic credit ledger, custom meme uploads, Kick/Twitch/YT/Rumble channel management, SSE live pipeline updates)

---

## Quick Start (Local Dev)

### 1. Configure Environment
```bash
cp .env.example .env
# Optional: add DEEPGRAM_API_KEY and GEMINI_API_KEY in .env (works locally with zero API keys too!)
```

### 2. Install Node & Python Dependencies
```bash
pnpm install
/usr/local/bin/python3.12 -m venv services/ai-worker/.venv
services/ai-worker/.venv/bin/pip install -r services/ai-worker/requirements.txt
```

### 3. Bootstrap PostgreSQL & Seed Starter Meme Videos
```bash
pnpm db:bootstrap
pnpm worker:seed-memes
```

### 4. Run the Studio
```bash
pnpm dev
```
Open `http://localhost:3000`, register a free studio account, and either paste a **Kick / Twitch / YouTube / Rumble URL**, upload a video, or click **"1-Click Sample Kick Stream Demo"**!

---

## Running Tests
```bash
pnpm test          # Shared TypeScript unit tests (platform parsers, credits)
pnpm worker:test   # Python AI & FFmpeg E2E pipeline tests (real 1080x1920 meme compositing)
pnpm build         # Full Next.js production build check
```

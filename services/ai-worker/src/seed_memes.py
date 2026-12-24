from __future__ import annotations

import json
import subprocess
from pathlib import Path

from .config import load_config
from .db import get_conn
from .ffmpeg_utils import generate_starter_meme_video, resolve_ffmpeg_binaries
from .models.meme_director import embed_meme_intent
from .storage import StorageClient


STARTER_MEMES = [
    {
        "slug": "wait-a-minute-shock",
        "title": "HOLD UP · WAIT A MINUTE",
        "category": "shock",
        "insert_mode": "cutaway_full",
        "chroma_key_hex": None,
        "duration_ms": 1700,
        "bg_hex": "111827",
        "accent_hex": "FACC15",
        "tone_hz": 140,
        "tags": ["wait", "shock", "what", "hold up", "bro", "no way", "reaction"],
    },
    {
        "slug": "emotional-damage-roast",
        "title": "EMOTIONAL DAMAGE",
        "category": "roast",
        "insert_mode": "cutaway_full",
        "chroma_key_hex": None,
        "duration_ms": 1800,
        "bg_hex": "3B0764",
        "accent_hex": "F43F5E",
        "tone_hz": 115,
        "tags": ["roast", "cooked", "destroyed", "emotional", "damage", "savage", "burned"],
    },
    {
        "slug": "wasted-fail-overlay",
        "title": "WASTED · MISSION FAILED",
        "category": "fail",
        "insert_mode": "greenscreen_chroma",
        "chroma_key_hex": "00FF00",
        "duration_ms": 1900,
        "bg_hex": "00FF00",
        "accent_hex": "EF4444",
        "tone_hz": 95,
        "tags": ["fail", "choked", "sold", "died", "lost", "wasted", "bruh", "rip"],
    },
    {
        "slug": "cap-detector-alert",
        "title": "STOP THE CAP ALERT",
        "category": "cap",
        "insert_mode": "pip_overlay",
        "chroma_key_hex": None,
        "duration_ms": 1600,
        "bg_hex": "0F172A",
        "accent_hex": "38BDF8",
        "tone_hz": 260,
        "tags": ["cap", "lying", "sus", "fake", "fraud", "scam", "doubt"],
    },
    {
        "slug": "crickets-awkward-pause",
        "title": "AWKWARD SILENCE",
        "category": "awkward",
        "insert_mode": "cutaway_full",
        "chroma_key_hex": None,
        "duration_ms": 1500,
        "bg_hex": "18181B",
        "accent_hex": "A1A1AA",
        "tone_hz": 440,
        "tags": ["awkward", "silence", "cricket", "pause", "cringe", "quiet"],
    },
    {
        "slug": "chat-going-wild-hype",
        "title": "W CLIP · CHAT GOING CRAZY",
        "category": "hype",
        "insert_mode": "greenscreen_chroma",
        "chroma_key_hex": "00FF00",
        "duration_ms": 1700,
        "bg_hex": "00FF00",
        "accent_hex": "53FC18",
        "tone_hz": 220,
        "tags": ["hype", "clutch", "insane", "clip", "goat", "win", "crazy", "w"],
    },
]


def seed_starter_memes() -> int:
    config = load_config()
    storage = StorageClient(config)
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    tmp_dir = config.work_dir / "seed_memes"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    seeded = 0
    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            for item in STARTER_MEMES:
                video_key = f"memes/starter/{item['slug']}.mp4"
                thumb_key = f"memes/starter/{item['slug']}.jpg"
                mp4_path = tmp_dir / f"{item['slug']}.mp4"
                jpg_path = tmp_dir / f"{item['slug']}.jpg"

                if not storage.exists(video_key):
                    generate_starter_meme_video(
                        out_path=mp4_path,
                        label=item["title"],
                        bg_hex=item["bg_hex"],
                        accent_hex=item["accent_hex"],
                        duration_sec=item["duration_ms"] / 1000.0,
                        greenscreen=item["insert_mode"] == "greenscreen_chroma",
                        tone_hz=item["tone_hz"],
                    )
                    subprocess.run(
                        [ffmpeg_bin, "-y", "-ss", "0.3", "-i", str(mp4_path), "-vframes", "1", "-q:v", "3", str(jpg_path)],
                        capture_output=True,
                        check=True,
                    )
                    storage.upload_file(mp4_path, video_key, content_type="video/mp4")
                    storage.upload_file(jpg_path, thumb_key, content_type="image/jpeg")

                embedding = embed_meme_intent(f"{item['category']} {item['title']} {' '.join(item['tags'])}")
                cur.execute(
                    """
                    INSERT INTO meme_assets (
                      workspace_id, slug, title, category, insert_mode, chroma_key_hex,
                      duration_ms, video_r2_key, thumbnail_r2_key, tags, intent_embedding
                    ) VALUES (NULL, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
                    ON CONFLICT (slug) DO UPDATE SET
                      title = EXCLUDED.title,
                      video_r2_key = EXCLUDED.video_r2_key,
                      thumbnail_r2_key = EXCLUDED.thumbnail_r2_key,
                      intent_embedding = EXCLUDED.intent_embedding
                    """,
                    (
                        item["slug"],
                        item["title"],
                        item["category"],
                        item["insert_mode"],
                        item["chroma_key_hex"],
                        item["duration_ms"],
                        video_key,
                        thumb_key,
                        json.dumps(item["tags"]),
                        json.dumps(embedding),
                    ),
                )
                seeded += 1
        conn.commit()

    print(f"[seed_memes] Seeded {seeded} starter meme videos into storage and meme_assets.")
    return seeded


if __name__ == "__main__":
    seed_starter_memes()

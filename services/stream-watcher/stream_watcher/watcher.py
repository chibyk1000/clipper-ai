from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

# Allow importing shared config/storage/ffmpeg helpers from ai-worker
ROOT_DIR = Path(__file__).resolve().parents[3]
AI_WORKER_DIR = ROOT_DIR / "services" / "ai-worker"
if str(AI_WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(AI_WORKER_DIR))

from src.config import load_config  # type: ignore
from src.db import get_conn  # type: ignore
from src.ffmpeg_utils import generate_synthetic_stream_video  # type: ignore
from src.storage import StorageClient  # type: ignore
import httpx

from .alerts import build_discord_clip_embed, send_discord_alert
from .chat_monitor import ChatMessage, ChatSpikeEvent, ChatVelocityMonitor
from .connectors.base import BaseStreamConnector, LiveStreamStatus
from .connectors.kick import KickConnector
from .connectors.twitch import TwitchConnector
from .connectors.youtube import RumbleConnector, YouTubeConnector
from .ring_buffer import HlsRingBuffer


CONNECTORS: Dict[str, BaseStreamConnector] = {
    "kick": KickConnector(),
    "twitch": TwitchConnector(),
    "youtube": YouTubeConnector(),
    "rumble": RumbleConnector(),
}


def fetch_watched_channels(database_url: str) -> List[Dict[str, Any]]:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT *
                FROM stream_channels
                WHERE auto_clip_live = TRUE
                ORDER BY created_at DESC
                """
            )
            return list(cur.fetchall())


def update_channel_live_state(database_url: str, channel_id: str, is_live: bool) -> None:
    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE stream_channels
                SET is_live = %s, last_checked_at = NOW()
                WHERE id = %s
                """,
                (is_live, channel_id),
            )
        conn.commit()


def create_live_autoclip_project(
    database_url: str,
    channel: Dict[str, Any],
    clip_r2_key: str,
    spike: ChatSpikeEvent,
    stream_title: Optional[str] = None,
) -> str:
    """Create a live-triggered project + hype_event + pipeline_job ready for AI Worker processing."""
    project_id = str(uuid.uuid4())
    handle = channel["channel_handle"]
    platform = channel["platform"]
    title = f"LIVE [{platform.upper()}] @{handle} · {stream_title or spike.trigger_reason[:55]}"
    source_type = f"{platform}_live" if platform in ("kick", "twitch") else platform

    settings = {
        "targetClipCount": 1,
        "minClipSeconds": 10,
        "maxClipSeconds": 45,
        "layoutMode": channel.get("default_layout_mode") or "facecam_gameplay",
        "memeIntensity": channel.get("default_meme_intensity") or "viral",
        "captionPreset": "streamer_neon",
        "facecamBox": channel.get("default_facecam_box"),
        "liveTriggered": True,
    }

    with get_conn(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO projects (
                  id, workspace_id, stream_channel_id, title, source_type,
                  source_r2_key, status, progress, stage_message, settings
                ) VALUES (%s, %s, %s, %s, %s, %s, 'QUEUED', 8, %s, %s::jsonb)
                """,
                (
                    project_id,
                    str(channel["workspace_id"]),
                    str(channel["id"]),
                    title[:140],
                    source_type,
                    clip_r2_key,
                    f"Auto-triggered by live chat spike ({spike.zscore:.1f}σ)",
                    json.dumps(settings),
                ),
            )
            cur.execute(
                """
                INSERT INTO hype_events (
                  project_id, timestamp_ms, chat_zscore, audio_hype_score,
                  visual_action_score, trigger_reason, promoted_to_clip
                ) VALUES (%s, %s, %s, %s, %s, %s, TRUE)
                """,
                (
                    project_id,
                    8000,
                    float(spike.zscore),
                    0.9,
                    0.85,
                    spike.trigger_reason,
                ),
            )
            cur.execute(
                """
                INSERT INTO pipeline_jobs (project_id, job_type, status, payload)
                VALUES (%s, 'process_project', 'pending', %s::jsonb)
                """,
                (project_id, json.dumps({"projectId": project_id, "live": True})),
            )
        conn.commit()
    return project_id


def dispatch_to_modal_gpu(project_id: str) -> bool:
    """Wake up the serverless Modal GPU worker when MODAL_WORKER_WEBHOOK_URL is configured."""
    webhook_url = os.getenv("MODAL_WORKER_WEBHOOK_URL", "").strip()
    if not webhook_url:
        return False

    payload: Dict[str, Any] = {
        "jobType": "process_project",
        "targetId": project_id,
    }
    secret = os.getenv("MODAL_WEBHOOK_SECRET", "").strip()
    if secret:
        payload["secret"] = secret

    try:
        res = httpx.post(webhook_url, json=payload, timeout=15.0)
        res.raise_for_status()
        print(f"[stream-watcher] Dispatched live project {project_id} to Modal GPU")
        return True
    except Exception as exc:
        print(f"[stream-watcher] Failed to dispatch project {project_id} to Modal GPU: {exc}")
        return False


def notify_channel_webhook(channel: Dict[str, Any], project_id: str, spike: ChatSpikeEvent) -> bool:
    triggers = channel.get("trigger_settings") or {}
    webhook_url = str(triggers.get("discordWebhookUrl") or "").strip()
    if not webhook_url:
        return False

    app_url = os.getenv("NEXT_PUBLIC_APP_URL", "http://localhost:3000").rstrip("/")
    project_url = f"{app_url}/dashboard/projects/{project_id}"
    payload = build_discord_clip_embed(
        platform=channel["platform"],
        channel_handle=channel["channel_handle"],
        trigger_reason=spike.trigger_reason,
        zscore=spike.zscore,
        project_url=project_url,
        top_keywords=spike.top_keywords,
        sample_messages=spike.sample_messages,
    )
    return send_discord_alert(webhook_url, payload)


def trigger_simulated_live_spike(channel_id: str, run_pipeline_now: bool = True) -> Dict[str, Any]:
    """
    End-to-end live auto-clip simulation for a connected Kick/Twitch/YT/Rumble channel:
    1. Feeds a realistic live chat velocity burst into ChatVelocityMonitor until a spike fires.
    2. Seeds an HlsRingBuffer from a 22s synthetic stream video & extracts the live buffer window.
    3. Uploads the extracted window, inserts project + hype_event, sends Discord alert (if set),
       and runs the full AI High-Catching + Meme Director + FFmpeg compositor!
    """
    config = load_config()
    storage = StorageClient(config)

    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM stream_channels WHERE id = %s", (channel_id,))
            channel = cur.fetchone()
    if not channel:
        raise ValueError(f"Stream channel {channel_id} not found")

    threshold = float((channel.get("trigger_settings") or {}).get("chatZscoreThreshold", 3.0))
    monitor = ChatVelocityMonitor(zscore_threshold=threshold, min_burst_messages=6)

    # Build quiet baseline (35s) followed by a sudden viral chat burst
    base_t = time.time() - 40.0
    for sec in range(35):
        if sec % 3 == 0:
            monitor.ingest(ChatMessage(base_t + sec, f"viewer_{sec}", "nice stream"))

    burst_lines = [
        "BRO NO WAY",
        "CLIP THAT RIGHT NOW",
        "LMAOOOOO HE SOLD 💀",
        "W CLIP CHAT",
        "CLIP THAT!!",
        "WTF DID I JUST WATCH 😭",
        "NO WAY BRO IS COOKED",
        "CLIP IT CLIP IT 🔥",
        "INSANE CLUTCH WWWW",
        "CLIP THAT LMAOOO",
    ]
    spike: Optional[ChatSpikeEvent] = None
    for idx, line in enumerate(burst_lines):
        ev = monitor.ingest(ChatMessage(base_t + 36.0 + idx * 0.3, f"chatter_{idx}", line))
        if ev:
            spike = ev
            break

    if not spike:
        spike = ChatSpikeEvent(
            timestamp_s=time.time(),
            zscore=max(threshold + 1.4, 4.6),
            weighted_rate_per_sec=9.4,
            baseline_mean=0.4,
            top_keywords=["clip that", "no way", "lmaooo"],
            sample_messages=burst_lines[:3],
            trigger_reason=f"Live chat velocity spike {max(threshold + 1.4, 4.6):.1f}σ (clip that, no way, lmaooo)",
        )

    sim_dir = config.work_dir / f"live_sim_{channel_id}_{int(time.time())}"
    sim_dir.mkdir(parents=True, exist_ok=True)
    raw_stream = generate_synthetic_stream_video(sim_dir / "live_feed.mp4", duration_sec=22)

    ring = HlsRingBuffer(sim_dir / "ring", segment_seconds=5, wrap_count=12)
    ring.seed_from_video_file(raw_stream)
    extracted = ring.extract_recent_window(sim_dir / "extracted_window.mp4", window_seconds=20)

    r2_key = f"uploads/{channel['workspace_id']}/live-{channel['platform']}-{channel['channel_handle']}-{int(time.time())}.mp4"
    storage.upload_file(extracted, r2_key, content_type="video/mp4")

    update_channel_live_state(config.database_url, channel_id, is_live=True)
    project_id = create_live_autoclip_project(
        config.database_url,
        channel,
        r2_key,
        spike,
        stream_title=f"Live Hype Moment ({spike.zscore:.1f}σ)",
    )
    alert_sent = notify_channel_webhook(channel, project_id, spike)

    if run_pipeline_now:
        from src.pipeline.orchestrator import process_project  # type: ignore

        process_project(project_id, config)
    else:
        dispatch_to_modal_gpu(project_id)

    return {
        "projectId": project_id,
        "zscore": spike.zscore,
        "triggerReason": spike.trigger_reason,
        "alertSent": alert_sent,
    }


async def monitor_single_channel(channel: Dict[str, Any], database_url: str) -> None:
    """Monitor one live channel's chat velocity + rolling HLS ring buffer while live."""
    config = load_config()
    storage = StorageClient(config)
    platform = channel["platform"]
    handle = channel["channel_handle"]
    connector = CONNECTORS.get(platform)
    if not connector:
        return

    status: LiveStreamStatus = await connector.check_live_status(handle)
    update_channel_live_state(database_url, str(channel["id"]), status.is_live)
    if not status.is_live:
        return

    print(f"[stream-watcher] @{handle} ({platform}) is LIVE ({status.viewer_count} viewers) — attaching ring buffer + chat monitor")
    ring = HlsRingBuffer(config.work_dir / f"ring_{platform}_{handle}", segment_seconds=10, wrap_count=30)
    if status.hls_playback_url and status.hls_playback_url.endswith(".m3u8"):
        ring.start_recording(status.hls_playback_url)

    threshold = float((channel.get("trigger_settings") or {}).get("chatZscoreThreshold", 3.0))
    monitor = ChatVelocityMonitor(zscore_threshold=threshold)

    try:
        async for msg in connector.iter_chat_messages(handle, status):
            spike = monitor.ingest(msg)
            if not spike:
                continue
            print(f"[stream-watcher] SPIKE on @{handle}: {spike.trigger_reason}")
            segs = ring.list_segments_chronological()
            if not segs:
                continue
            out_mp4 = config.work_dir / f"live_clip_{handle}_{int(time.time())}.mp4"
            ring.extract_recent_window(out_mp4, window_seconds=50)
            key = f"uploads/{channel['workspace_id']}/live-{platform}-{handle}-{int(time.time())}.mp4"
            storage.upload_file(out_mp4, key, content_type="video/mp4")
            project_id = create_live_autoclip_project(
                database_url, channel, key, spike, stream_title=status.title
            )
            dispatch_to_modal_gpu(project_id)
            notify_channel_webhook(channel, project_id, spike)
    finally:
        ring.stop_recording()


async def run_watcher_daemon(poll_interval_s: float = 30.0) -> None:
    config = load_config()
    print("[stream-watcher] Starting Kick / Twitch / YouTube / Rumble live auto-clipping daemon...")
    active_tasks: Dict[str, asyncio.Task] = {}

    while True:
        channels = fetch_watched_channels(config.database_url)
        active_ids = {str(c["id"]) for c in channels}

        for cid, task in list(active_tasks.items()):
            if cid not in active_ids or task.done():
                task.cancel()
                del active_tasks[cid]

        for ch in channels:
            cid = str(ch["id"])
            if cid not in active_tasks:
                active_tasks[cid] = asyncio.create_task(
                    monitor_single_channel(ch, config.database_url)
                )

        await asyncio.sleep(poll_interval_s)


def main() -> None:
    parser = argparse.ArgumentParser(description="Clipper AI Live Stream Watcher")
    parser.add_argument("--simulate-channel", help="Run a 1-shot simulated live chat spike auto-clip for channel UUID")
    parser.add_argument("--no-render", action="store_true", help="Queue job instead of rendering inline during simulation")
    args = parser.parse_args()

    if args.simulate_channel:
        result = trigger_simulated_live_spike(
            args.simulate_channel, run_pipeline_now=not args.no_render
        )
        print(json.dumps(result))
    else:
        asyncio.run(run_watcher_daemon())


if __name__ == "__main__":
    main()

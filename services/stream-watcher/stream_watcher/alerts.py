from __future__ import annotations

from typing import Any, Dict, List, Optional
import httpx


PLATFORM_COLORS = {
    "kick": 0x53FC18,
    "twitch": 0x9146FF,
    "youtube": 0xFF0000,
    "rumble": 0x85C742,
}


def build_discord_clip_embed(
    platform: str,
    channel_handle: str,
    trigger_reason: str,
    zscore: float,
    project_url: str,
    top_keywords: Optional[List[str]] = None,
    sample_messages: Optional[List[str]] = None,
) -> Dict[str, Any]:
    color = PLATFORM_COLORS.get(platform.lower(), 0x53FC18)
    fields = [
        {"name": "Platform", "value": platform.upper(), "inline": True},
        {"name": "Chat Spike", "value": f"{zscore:.1f}σ", "inline": True},
        {"name": "Studio Link", "value": f"[Open Live Clip]({project_url})", "inline": True},
    ]
    if top_keywords:
        fields.append(
            {"name": "Top Chat Cues", "value": ", ".join(f"`{k}`" for k in top_keywords[:5]), "inline": False}
        )
    if sample_messages:
        quoted = "\n".join(f"> {m[:90]}" for m in sample_messages[:3])
        fields.append({"name": "Live Chat Burst", "value": quoted, "inline": False})

    return {
        "username": "Clipper AI · Live Auto-Clipper",
        "embeds": [
            {
                "title": f"🔥 Auto-Clipped @{channel_handle} Live!",
                "description": trigger_reason,
                "color": color,
                "url": project_url,
                "fields": fields,
                "footer": {"text": "Clipper AI · High-Catching + AI Meme Pipeline"},
            }
        ],
    }


def send_discord_alert(webhook_url: str, payload: Dict[str, Any]) -> bool:
    if not webhook_url or not webhook_url.startswith("http"):
        return False
    try:
        resp = httpx.post(webhook_url, json=payload, timeout=10.0)
        return 200 <= resp.status_code < 300
    except Exception:
        return False

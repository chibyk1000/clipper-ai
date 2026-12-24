from __future__ import annotations

import json
import os
import time
from typing import AsyncIterator, Optional

import httpx

from ..chat_monitor import ChatMessage
from .base import BaseStreamConnector, LiveStreamStatus

# Kick Pusher realtime chat cluster (public WebSocket cluster for Kick chatrooms)
KICK_PUSHER_WS = "wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false"


def parse_kick_pusher_event(raw_frame: str) -> Optional[ChatMessage]:
    """Parse a Kick Pusher WebSocket JSON frame into a ChatMessage."""
    try:
        envelope = json.loads(raw_frame)
    except json.JSONDecodeError:
        return None
    if envelope.get("event") != "App\\Events\\ChatMessageEvent":
        return None
    data_str = envelope.get("data")
    if not isinstance(data_str, str):
        return None
    try:
        payload = json.loads(data_str)
    except json.JSONDecodeError:
        return None

    content = str(payload.get("content") or "").strip()
    sender = payload.get("sender") or {}
    username = str(sender.get("username") or "kick_viewer")
    if not content:
        return None
    return ChatMessage(timestamp_s=time.time(), username=username, text=content)


class KickConnector(BaseStreamConnector):
    platform = "kick"

    async def check_live_status(self, channel_handle: str) -> LiveStreamStatus:
        slug = channel_handle.strip().lower().lstrip("@")
        headers = {
            "Accept": "application/json",
            "User-Agent": "ClipperAI-StreamWatcher/1.0",
        }
        token = os.getenv("KICK_API_TOKEN", "").strip()
        if token:
            headers["Authorization"] = f"Bearer {token}"

        # Prefer Kick Official API when bearer token is provided, else public channel endpoint
        url = (
            f"https://api.kick.com/public/v1/channels?slug={slug}"
            if token
            else f"https://kick.com/api/v2/channels/{slug}"
        )
        try:
            async with httpx.AsyncClient(timeout=12.0, follow_redirects=True) as client:
                resp = await client.get(url, headers=headers)
                if resp.status_code != 200:
                    return LiveStreamStatus(platform="kick", channel_handle=slug, is_live=False)
                data = resp.json()

            # Handle Official API envelope { data: [...] } vs v2 channel payload
            if isinstance(data, dict) and isinstance(data.get("data"), list):
                ch = data["data"][0] if data["data"] else {}
                stream = ch.get("stream") or {}
                is_live = bool(stream.get("is_live"))
                return LiveStreamStatus(
                    platform="kick",
                    channel_handle=slug,
                    is_live=is_live,
                    title=ch.get("stream_title") or stream.get("title"),
                    viewer_count=int(stream.get("viewer_count") or 0),
                    hls_playback_url=ch.get("playback_url") or stream.get("url"),
                    chatroom_id=str(ch.get("broadcaster_user_id") or ""),
                )

            livestream = data.get("livestream")
            chatroom = data.get("chatroom") or {}
            return LiveStreamStatus(
                platform="kick",
                channel_handle=slug,
                is_live=bool(livestream and livestream.get("is_live", True)),
                title=(livestream or {}).get("session_title"),
                viewer_count=int((livestream or {}).get("viewer_count") or 0),
                hls_playback_url=data.get("playback_url"),
                chatroom_id=str(chatroom.get("id")) if chatroom.get("id") else None,
            )
        except Exception:
            return LiveStreamStatus(platform="kick", channel_handle=slug, is_live=False)

    async def iter_chat_messages(
        self,
        channel_handle: str,
        status: LiveStreamStatus,
    ) -> AsyncIterator[ChatMessage]:
        if not status.chatroom_id:
            return
        try:
            import websockets  # type: ignore
        except ImportError:
            return

        subscribe_msg = json.dumps(
            {
                "event": "pusher:subscribe",
                "data": {"auth": "", "channel": f"chatrooms.{status.chatroom_id}.v2"},
            }
        )
        async with websockets.connect(KICK_PUSHER_WS, ping_interval=25) as ws:
            await ws.send(subscribe_msg)
            async for raw in ws:
                if not isinstance(raw, str):
                    continue
                parsed = parse_kick_pusher_event(raw)
                if parsed:
                    yield parsed

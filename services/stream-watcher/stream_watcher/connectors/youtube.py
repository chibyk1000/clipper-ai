from __future__ import annotations

import os
from typing import AsyncIterator

import httpx

from ..chat_monitor import ChatMessage
from .base import BaseStreamConnector, LiveStreamStatus


class YouTubeConnector(BaseStreamConnector):
    platform = "youtube"

    async def check_live_status(self, channel_handle: str) -> LiveStreamStatus:
        handle = channel_handle.strip().lstrip("@")
        api_key = os.getenv("YOUTUBE_API_KEY", "").strip()
        if api_key:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    ch_resp = await client.get(
                        "https://www.googleapis.com/youtube/v3/channels",
                        params={"part": "id", "forHandle": handle, "key": api_key},
                    )
                    items = ch_resp.json().get("items", []) if ch_resp.status_code == 200 else []
                    if items:
                        channel_id = items[0]["id"]
                        live_resp = await client.get(
                            "https://www.googleapis.com/youtube/v3/search",
                            params={
                                "part": "snippet",
                                "channelId": channel_id,
                                "eventType": "live",
                                "type": "video",
                                "key": api_key,
                            },
                        )
                        live_items = live_resp.json().get("items", []) if live_resp.status_code == 200 else []
                        if live_items:
                            vid = live_items[0]["id"]["videoId"]
                            return LiveStreamStatus(
                                platform="youtube",
                                channel_handle=handle,
                                is_live=True,
                                title=live_items[0]["snippet"].get("title"),
                                hls_playback_url=f"https://www.youtube.com/watch?v={vid}",
                            )
            except Exception:
                pass
        return LiveStreamStatus(platform="youtube", channel_handle=handle, is_live=False)

    async def iter_chat_messages(
        self,
        channel_handle: str,
        status: LiveStreamStatus,
    ) -> AsyncIterator[ChatMessage]:
        if False:  # pragma: no cover
            yield ChatMessage(0.0, "", "")


class RumbleConnector(BaseStreamConnector):
    platform = "rumble"

    async def check_live_status(self, channel_handle: str) -> LiveStreamStatus:
        handle = channel_handle.strip().lstrip("@")
        return LiveStreamStatus(
            platform="rumble",
            channel_handle=handle,
            is_live=False,
            hls_playback_url=f"https://rumble.com/c/{handle}",
        )

    async def iter_chat_messages(
        self,
        channel_handle: str,
        status: LiveStreamStatus,
    ) -> AsyncIterator[ChatMessage]:
        if False:  # pragma: no cover
            yield ChatMessage(0.0, "", "")

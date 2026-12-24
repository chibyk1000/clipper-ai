from __future__ import annotations

import os
import re
import time
from typing import AsyncIterator, Optional

import httpx

from ..chat_monitor import ChatMessage
from .base import BaseStreamConnector, LiveStreamStatus

TWITCH_IRC_WS = "wss://irc-ws.chat.twitch.tv:443"
PRIVMSG_RE = re.compile(r":([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.+)")


def parse_twitch_irc_line(line: str) -> Optional[ChatMessage]:
    """Parse a raw Twitch IRC PRIVMSG line into a ChatMessage."""
    m = PRIVMSG_RE.search(line.strip())
    if not m:
        return None
    return ChatMessage(
        timestamp_s=time.time(),
        username=m.group(1),
        text=m.group(2).strip(),
    )


class TwitchConnector(BaseStreamConnector):
    platform = "twitch"

    async def check_live_status(self, channel_handle: str) -> LiveStreamStatus:
        login = channel_handle.strip().lower().lstrip("@")
        client_id = os.getenv("TWITCH_CLIENT_ID", "").strip()
        bearer = os.getenv("TWITCH_APP_TOKEN", "").strip()

        if client_id and bearer:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.get(
                        "https://api.twitch.tv/helix/streams",
                        params={"user_login": login},
                        headers={"Client-Id": client_id, "Authorization": f"Bearer {bearer}"},
                    )
                    if resp.status_code == 200:
                        items = resp.json().get("data", [])
                        if items:
                            st = items[0]
                            return LiveStreamStatus(
                                platform="twitch",
                                channel_handle=login,
                                is_live=True,
                                title=st.get("title"),
                                viewer_count=int(st.get("viewer_count") or 0),
                                hls_playback_url=f"https://www.twitch.tv/{login}",
                            )
                        return LiveStreamStatus(platform="twitch", channel_handle=login, is_live=False)
            except Exception:
                pass

        return LiveStreamStatus(
            platform="twitch",
            channel_handle=login,
            is_live=False,
            hls_playback_url=f"https://www.twitch.tv/{login}",
        )

    async def iter_chat_messages(
        self,
        channel_handle: str,
        status: LiveStreamStatus,
    ) -> AsyncIterator[ChatMessage]:
        """Connect read-only anonymous (`justinfan`) to Twitch IRC WebSocket."""
        try:
            import websockets  # type: ignore
        except ImportError:
            return

        login = channel_handle.strip().lower().lstrip("@")
        async with websockets.connect(TWITCH_IRC_WS, ping_interval=30) as ws:
            await ws.send("PASS SCHMOOPIIE")
            await ws.send("NICK justinfan72419")
            await ws.send(f"JOIN #{login}")
            async for raw in ws:
                if not isinstance(raw, str):
                    continue
                for line in raw.splitlines():
                    if line.startswith("PING"):
                        await ws.send("PONG :tmi.twitch.tv")
                        continue
                    msg = parse_twitch_irc_line(line)
                    if msg:
                        yield msg

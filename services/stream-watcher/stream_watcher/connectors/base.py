from __future__ import annotations

from dataclasses import dataclass
from typing import AsyncIterator, Optional

from ..chat_monitor import ChatMessage


@dataclass
class LiveStreamStatus:
    platform: str
    channel_handle: str
    is_live: bool
    title: Optional[str] = None
    viewer_count: int = 0
    hls_playback_url: Optional[str] = None
    chatroom_id: Optional[str] = None


class BaseStreamConnector:
    platform: str = "generic"

    async def check_live_status(self, channel_handle: str) -> LiveStreamStatus:
        raise NotImplementedError

    async def iter_chat_messages(
        self,
        channel_handle: str,
        status: LiveStreamStatus,
    ) -> AsyncIterator[ChatMessage]:
        if False:  # pragma: no cover
            yield ChatMessage(0.0, "", "")

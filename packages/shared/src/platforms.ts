export type StreamingPlatform =
  | "kick"
  | "twitch"
  | "youtube"
  | "rumble"
  | "direct"
  | "upload";

export type ProjectSourceType =
  | "upload"
  | "kick_vod"
  | "kick_live"
  | "twitch_vod"
  | "twitch_live"
  | "youtube"
  | "rumble"
  | "direct_url";

export interface ParsedSourceUrl {
  platform: StreamingPlatform;
  sourceType: ProjectSourceType;
  normalizedUrl: string;
  channelHandle?: string;
  videoId?: string;
  isLive: boolean;
  displayLabel: string;
}

export function parseStreamOrVideoUrl(rawUrl: string): ParsedSourceUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  // Kick: kick.com/<channel>/videos/<uuid>, kick.com/video/<uuid>, kick.com/<channel>
  if (host === "kick.com" || host === "m.kick.com") {
    if (segments[0] === "video" && segments[1]) {
      return {
        platform: "kick",
        sourceType: "kick_vod",
        normalizedUrl: `https://kick.com/video/${segments[1]}`,
        videoId: segments[1],
        isLive: false,
        displayLabel: `Kick VOD (${segments[1].slice(0, 8)})`,
      };
    }
    if (segments[0] && segments[1] === "videos" && segments[2]) {
      return {
        platform: "kick",
        sourceType: "kick_vod",
        normalizedUrl: `https://kick.com/${segments[0]}/videos/${segments[2]}`,
        channelHandle: segments[0],
        videoId: segments[2],
        isLive: false,
        displayLabel: `Kick VOD · ${segments[0]}`,
      };
    }
    if (segments[0] && segments[1] === "clips" && segments[2]) {
      return {
        platform: "kick",
        sourceType: "kick_vod",
        normalizedUrl: `https://kick.com/${segments[0]}/clips/${segments[2]}`,
        channelHandle: segments[0],
        videoId: segments[2],
        isLive: false,
        displayLabel: `Kick Clip · ${segments[0]}`,
      };
    }
    if (segments[0]) {
      return {
        platform: "kick",
        sourceType: "kick_live",
        normalizedUrl: `https://kick.com/${segments[0]}`,
        channelHandle: segments[0],
        isLive: true,
        displayLabel: `Kick Live · ${segments[0]}`,
      };
    }
    return null;
  }

  // Twitch: twitch.tv/videos/<id>, clips.twitch.tv/<slug>, twitch.tv/<channel>
  if (host === "twitch.tv" || host === "m.twitch.tv" || host === "clips.twitch.tv") {
    if (host === "clips.twitch.tv" && segments[0]) {
      return {
        platform: "twitch",
        sourceType: "twitch_vod",
        normalizedUrl: `https://clips.twitch.tv/${segments[0]}`,
        videoId: segments[0],
        isLive: false,
        displayLabel: `Twitch Clip`,
      };
    }
    if (segments[0] === "videos" && segments[1]) {
      return {
        platform: "twitch",
        sourceType: "twitch_vod",
        normalizedUrl: `https://www.twitch.tv/videos/${segments[1]}`,
        videoId: segments[1],
        isLive: false,
        displayLabel: `Twitch VOD #${segments[1]}`,
      };
    }
    if (segments[0] && segments[1] === "clip" && segments[2]) {
      return {
        platform: "twitch",
        sourceType: "twitch_vod",
        normalizedUrl: `https://www.twitch.tv/${segments[0]}/clip/${segments[2]}`,
        channelHandle: segments[0],
        videoId: segments[2],
        isLive: false,
        displayLabel: `Twitch Clip · ${segments[0]}`,
      };
    }
    if (segments[0]) {
      return {
        platform: "twitch",
        sourceType: "twitch_live",
        normalizedUrl: `https://www.twitch.tv/${segments[0]}`,
        channelHandle: segments[0],
        isLive: true,
        displayLabel: `Twitch Live · ${segments[0]}`,
      };
    }
    return null;
  }

  // YouTube: youtube.com/watch?v=..., youtu.be/..., youtube.com/live/..., youtube.com/shorts/...
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    let videoId: string | undefined;
    let isLive = false;
    if (host === "youtu.be" && segments[0]) {
      videoId = segments[0];
    } else if (segments[0] === "watch" && url.searchParams.get("v")) {
      videoId = url.searchParams.get("v") ?? undefined;
    } else if (segments[0] === "live" && segments[1]) {
      videoId = segments[1];
      isLive = true;
    } else if (segments[0] === "shorts" && segments[1]) {
      videoId = segments[1];
    }
    if (videoId) {
      return {
        platform: "youtube",
        sourceType: "youtube",
        normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
        videoId,
        isLive,
        displayLabel: isLive ? `YouTube Live (${videoId})` : `YouTube (${videoId})`,
      };
    }
    return null;
  }

  // Rumble: rumble.com/v...
  if (host === "rumble.com") {
    if (segments[0]) {
      return {
        platform: "rumble",
        sourceType: "rumble",
        normalizedUrl: url.toString(),
        videoId: segments[0],
        isLive: false,
        displayLabel: `Rumble (${segments[0].slice(0, 12)})`,
      };
    }
    return null;
  }

  // Direct media / HLS URLs (.m3u8, .mp4, .mov, .mkv, .webm)
  if (/\.(m3u8|mp4|mov|mkv|webm)(\?.*)?$/i.test(url.pathname + url.search)) {
    return {
      platform: "direct",
      sourceType: "direct_url",
      normalizedUrl: url.toString(),
      isLive: /\.m3u8/i.test(url.pathname),
      displayLabel: "Direct Media / HLS Stream",
    };
  }

  return null;
}

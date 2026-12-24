import { describe, expect, it } from "vitest";
import { parseStreamOrVideoUrl } from "./platforms";
import {
  estimateReservationSeconds,
  formatSecondsAsMinutes,
  getPlanMonthlyGrantSeconds,
} from "./credits";
import { BillingCheckoutSchema, UpdateClipSchema } from "./contracts";

describe("parseStreamOrVideoUrl", () => {
  it("parses Kick VOD URLs", () => {
    const res = parseStreamOrVideoUrl("https://kick.com/xqc/videos/12345-abcd");
    expect(res).toMatchObject({
      platform: "kick",
      sourceType: "kick_vod",
      channelHandle: "xqc",
      videoId: "12345-abcd",
      isLive: false,
    });
  });

  it("parses Kick live channel URLs", () => {
    const res = parseStreamOrVideoUrl("https://kick.com/adinross");
    expect(res).toMatchObject({
      platform: "kick",
      sourceType: "kick_live",
      channelHandle: "adinross",
      isLive: true,
    });
  });

  it("parses Twitch VOD and live URLs", () => {
    const vod = parseStreamOrVideoUrl("https://www.twitch.tv/videos/2233445566");
    expect(vod).toMatchObject({
      platform: "twitch",
      sourceType: "twitch_vod",
      videoId: "2233445566",
      isLive: false,
    });

    const live = parseStreamOrVideoUrl("https://twitch.tv/kaicenat");
    expect(live).toMatchObject({
      platform: "twitch",
      sourceType: "twitch_live",
      channelHandle: "kaicenat",
      isLive: true,
    });
  });

  it("parses YouTube watch, short, and live URLs", () => {
    expect(parseStreamOrVideoUrl("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({
      platform: "youtube",
      videoId: "dQw4w9WgXcQ",
      isLive: false,
    });
    expect(parseStreamOrVideoUrl("https://www.youtube.com/live/abc123XYZ")).toMatchObject({
      platform: "youtube",
      videoId: "abc123XYZ",
      isLive: true,
    });
  });

  it("parses Rumble and direct HLS URLs", () => {
    expect(parseStreamOrVideoUrl("https://rumble.com/v5xyz-big-stream.html")).toMatchObject({
      platform: "rumble",
      sourceType: "rumble",
    });
    expect(parseStreamOrVideoUrl("https://cdn.example.com/stream/master.m3u8")).toMatchObject({
      platform: "direct",
      sourceType: "direct_url",
      isLive: true,
    });
  });

  it("rejects invalid or unsupported URLs", () => {
    expect(parseStreamOrVideoUrl("not a url")).toBeNull();
    expect(parseStreamOrVideoUrl("https://example.com/about")).toBeNull();
  });
});

describe("credits helpers", () => {
  it("estimates default reservation when duration unknown", () => {
    expect(estimateReservationSeconds(undefined)).toBe(180);
    expect(estimateReservationSeconds(12)).toBe(30);
    expect(estimateReservationSeconds(125.4)).toBe(126);
  });

  it("formats seconds cleanly", () => {
    expect(formatSecondsAsMinutes(3600)).toBe("60m");
    expect(formatSecondsAsMinutes(95)).toBe("1m 35s");
    expect(formatSecondsAsMinutes(45)).toBe("45s");
  });

  it("computes monthly grant seconds per pricing tier and validates checkout & clip studio schemas", () => {
    expect(getPlanMonthlyGrantSeconds("free")).toBe(3600);
    expect(getPlanMonthlyGrantSeconds("creator")).toBe(15000);
    expect(getPlanMonthlyGrantSeconds("streamer_pro")).toBe(45000);
    expect(getPlanMonthlyGrantSeconds("agency")).toBe(150000);

    expect(
      BillingCheckoutSchema.safeParse({
        kind: "subscription",
        tierId: "streamer_pro",
        interval: "annual",
      }).success
    ).toBe(true);

    expect(
      UpdateClipSchema.safeParse({
        layoutMode: "facecam_gameplay",
        facecamBox: { x: 0.7, y: 0.05, w: 0.25, h: 0.3 },
        editedWords: [{ text: "CLIP", startMs: 100, endMs: 400 }],
        triggerRerender: true,
      }).success
    ).toBe(true);
  });
});

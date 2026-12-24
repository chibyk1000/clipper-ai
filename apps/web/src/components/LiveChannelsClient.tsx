"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Radio,
  Plus,
  Trash2,
  Loader2,
  Bell,
  Zap,
  Power,
  ArrowUpRight,
  Flame,
  Send,
  Terminal,
} from "lucide-react";
import type { LayoutMode, MemeIntensity } from "@clipper/shared";

export interface ChannelRow {
  id: string;
  platform: string;
  channelHandle: string;
  autoClipLive: boolean;
  isLive: boolean;
  defaultLayoutMode: string;
  defaultMemeIntensity: string;
  triggerSettings: {
    chatZscoreThreshold: number;
    discordWebhookUrl?: string;
  };
  lastCheckedAt?: string | null;
}

export interface LiveAutoClipRow {
  id: string;
  title: string;
  status: string;
  progress: number;
  stageMessage: string | null;
  createdAt: string;
  channelHandle: string | null;
  platform: string | null;
  maxChatZscore: number | null;
}

export function LiveChannelsClient({
  initialChannels,
  recentLiveProjects,
  appUrl,
}: {
  initialChannels: ChannelRow[];
  recentLiveProjects: LiveAutoClipRow[];
  appUrl: string;
}) {
  const router = useRouter();
  const [channels, setChannels] = useState<ChannelRow[]>(initialChannels);
  const [platform, setPlatform] = useState<"kick" | "twitch" | "youtube" | "rumble">("kick");
  const [handle, setHandle] = useState("");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("facecam_gameplay");
  const [memeIntensity, setMemeIntensity] = useState<MemeIntensity>("viral");
  const [chatThreshold, setChatThreshold] = useState(3.0);
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!handle.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          channelHandle: handle.trim(),
          autoClipLive: true,
          layoutMode,
          memeIntensity,
          chatZscoreThreshold: chatThreshold,
          discordWebhookUrl: discordWebhookUrl.trim() || "",
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setChannels((prev) => [data.channel, ...prev]);
        setHandle("");
        setDiscordWebhookUrl("");
        setNotice(`Connected @${data.channel.channelHandle} (${data.channel.platform.toUpperCase()}).`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAutoClip(ch: ChannelRow) {
    setBusyId(`toggle:${ch.id}`);
    try {
      const res = await fetch(`/api/channels/${ch.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoClipLive: !ch.autoClipLive }),
      });
      if (res.ok) {
        const data = await res.json();
        setChannels((prev) => prev.map((c) => (c.id === ch.id ? data.channel : c)));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleSimulateSpike(ch: ChannelRow) {
    setBusyId(`sim:${ch.id}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/channels/${ch.id}/simulate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Simulation failed.");
        return;
      }
      setNotice(
        `Live chat spike triggered (${data.zscore}σ)! Extracted HLS ring-buffer window & started AI meme pipeline.`
      );
      router.push(`/dashboard/projects/${data.projectId}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestAlert(ch: ChannelRow) {
    setBusyId(`alert:${ch.id}`);
    setNotice(null);
    try {
      const res = await fetch(`/api/channels/${ch.id}/test-alert`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Failed to send Discord alert.");
        return;
      }
      setNotice(`Sent test Discord alert for @${ch.channelHandle}!`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/channels?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setChannels((prev) => prev.filter((c) => c.id !== id));
    }
  }

  return (
    <div className="space-y-8">
      {/* Add Channel Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Radio className="h-4 w-4 text-[#53FC18]" />
          Connect Streamer Channel for Real-Time Auto-Clipping
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as "kick" | "twitch" | "youtube" | "rumble")}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white"
          >
            <option value="kick">Kick (Pusher Chat + HLS)</option>
            <option value="twitch">Twitch (IRC + EventSub)</option>
            <option value="youtube">YouTube Live</option>
            <option value="rumble">Rumble</option>
          </select>

          <input
            type="text"
            required
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Channel handle (e.g. xqc)"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#53FC18]"
          />

          <select
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value as LayoutMode)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white"
          >
            <option value="facecam_gameplay">Facecam + Gameplay Split</option>
            <option value="single_track">IRL Single Speaker Track</option>
            <option value="split_duo">2-Speaker Split</option>
          </select>

          <select
            value={memeIntensity}
            onChange={(e) => setMemeIntensity(e.target.value as MemeIntensity)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white"
          >
            <option value="viral">Viral AI Memes (1–3)</option>
            <option value="subtle">Subtle Memes (1)</option>
            <option value="off">No Memes</option>
          </select>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              Chat Spike Sensitivity (z-score: {chatThreshold.toFixed(1)}σ)
            </label>
            <input
              type="range"
              min="1.5"
              max="6"
              step="0.5"
              value={chatThreshold}
              onChange={(e) => setChatThreshold(Number(e.target.value))}
              className="w-full accent-[#53FC18]"
            />
          </div>
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs text-zinc-400">
              <Bell className="h-3.5 w-3.5" /> Discord Live Clip Alert Webhook (optional)
            </label>
            <input
              type="url"
              value={discordWebhookUrl}
              onChange={(e) => setDiscordWebhookUrl(e.target.value)}
              placeholder="https://discord.com/api/webhooks/..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-[#53FC18]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#53FC18] px-4 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Connect Channel
          </button>
        </div>
      </form>

      {notice && (
        <div className="rounded-xl border border-[#53FC18]/40 bg-[#53FC18]/10 px-4 py-3 text-xs font-medium text-[#53FC18]">
          {notice}
        </div>
      )}

      {/* Connected Channels Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">
            Monitored Stream Channels ({channels.length})
          </h2>
        </div>

        {channels.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            No channels connected yet. Add a Kick, Twitch, YouTube Live, or Rumble creator above, then click &ldquo;Simulate Live Chat Spike&rdquo; to test auto-clipping live!
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          ch.platform === "kick"
                            ? "bg-[#53FC18]/15 text-[#53FC18]"
                            : ch.platform === "twitch"
                            ? "bg-violet-500/20 text-violet-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {ch.platform}
                      </span>
                      <span className="text-base font-bold text-white">@{ch.channelHandle}</span>
                      {ch.isLive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                          LIVE
                        </span>
                      ) : (
                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                          Standby
                        </span>
                      )}
                    </div>
                    <div className="mt-2 text-xs text-zinc-400">
                      Layout: <strong className="text-zinc-200">{ch.defaultLayoutMode.replace("_", " + ")}</strong> · Memes:{" "}
                      <strong className="text-zinc-200">{ch.defaultMemeIntensity}</strong> · Chat Spike:{" "}
                      <strong className="text-zinc-200">{ch.triggerSettings?.chatZscoreThreshold ?? 3.0}σ</strong>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDelete(ch.id)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                    title="Remove channel"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => handleSimulateSpike(ch)}
                    disabled={busyId === `sim:${ch.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#53FC18] px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:brightness-110 disabled:opacity-50"
                  >
                    {busyId === `sim:${ch.id}` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    Simulate Live Chat Spike
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleAutoClip(ch)}
                    disabled={busyId === `toggle:${ch.id}`}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      ch.autoClipLive
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-zinc-700 bg-zinc-900 text-zinc-400"
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {ch.autoClipLive ? "Auto-Clip ON" : "Paused"}
                  </button>

                  {ch.triggerSettings?.discordWebhookUrl && (
                    <button
                      type="button"
                      onClick={() => handleTestAlert(ch)}
                      disabled={busyId === `alert:${ch.id}`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
                    >
                      {busyId === `alert:${ch.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Test Discord
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Auto-Clipped Feed */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <Flame className="h-4 w-4 text-[#53FC18]" />
          Live Auto-Clipped Moments ({recentLiveProjects.length})
        </h2>

        {recentLiveProjects.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/20 p-6 text-xs text-zinc-500">
            No live-triggered clips yet. Connect a channel and hit &ldquo;Simulate Live Chat Spike&rdquo; or run{" "}
            <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">pnpm watcher:dev</code> to auto-clip active streams.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {recentLiveProjects.map((p) => (
              <Link
                key={p.id}
                href={`/dashboard/projects/${p.id}`}
                className="group flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 transition hover:border-zinc-700 hover:bg-zinc-900/70"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px]">
                    {p.platform && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-bold uppercase text-[#53FC18]">
                        {p.platform}
                      </span>
                    )}
                    {p.maxChatZscore && p.maxChatZscore > 0 && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-semibold text-violet-300">
                        {p.maxChatZscore.toFixed(1)}σ chat spike
                      </span>
                    )}
                    <span className="text-zinc-500">{p.status}</span>
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold text-white group-hover:text-[#53FC18]">
                    {p.title}
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-zinc-500 group-hover:text-[#53FC18]" />
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Daemon & Platform Webhook Instructions */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-zinc-300">
          <Terminal className="h-4 w-4 text-[#53FC18]" />
          Always-On Live Watcher &amp; Platform Webhooks
        </div>
        <div className="grid gap-3 text-xs text-zinc-400 md:grid-cols-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="font-semibold text-zinc-200">1. Start Live Watcher Daemon</div>
            <code className="mt-1.5 block rounded bg-zinc-950 px-2 py-1 text-[11px] text-[#53FC18]">
              pnpm watcher:dev
            </code>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="font-semibold text-zinc-200">2. Kick Live Webhook URL</div>
            <code className="mt-1.5 block truncate rounded bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300">
              {appUrl}/api/webhooks/streams/kick
            </code>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="font-semibold text-zinc-200">3. Twitch EventSub URL</div>
            <code className="mt-1.5 block truncate rounded bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300">
              {appUrl}/api/webhooks/streams/twitch
            </code>
          </div>
        </div>
      </div>
    </div>
  );
}

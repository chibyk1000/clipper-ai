"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Send,
  Calendar,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import type { SocialPlatform } from "@clipper/shared";

interface SocialAccountRow {
  id: string;
  platform: string;
  accountHandle: string;
  displayName: string | null;
  status: string;
}

interface ClipOption {
  id: string;
  title: string;
  catchScore: number;
}

interface ScheduledPostRow {
  id: string;
  clipId: string;
  clipTitle: string;
  platform: string;
  accountHandle: string;
  captionText: string;
  hashtags: string[];
  scheduledFor: string;
  status: string;
  publishedUrl: string | null;
}

export function SocialPublisherClient({
  initialAccounts,
  initialPosts,
  clips,
}: {
  initialAccounts: SocialAccountRow[];
  initialPosts: ScheduledPostRow[];
  clips: ClipOption[];
}) {
  const router = useRouter();
  const [accounts, setAccounts] = useState<SocialAccountRow[]>(initialAccounts);
  const [posts, setPosts] = useState<ScheduledPostRow[]>(initialPosts);

  const [accPlatform, setAccPlatform] = useState<SocialPlatform>("tiktok");
  const [accHandle, setAccHandle] = useState("");
  const [connecting, setConnecting] = useState(false);

  const [selectedClipId, setSelectedClipId] = useState(clips[0]?.id ?? "");
  const [selectedAccountId, setSelectedAccountId] = useState(initialAccounts[0]?.id ?? "");
  const [captionText, setCaptionText] = useState(
    clips[0] ? `${clips[0].title} 🔥 Wait till the end!` : ""
  );
  const [hashtagsRaw, setHashtagsRaw] = useState("kick, twitch, viralclips, gaming, fyp");
  const [scheduledFor, setScheduledFor] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleConnectAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accHandle.trim()) return;
    setConnecting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/social/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: accPlatform,
          accountHandle: accHandle.trim(),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAccounts((prev) => [data.account, ...prev]);
        if (!selectedAccountId) setSelectedAccountId(data.account.id);
        setAccHandle("");
        setNotice(`Connected ${data.account.platform.toUpperCase()} account @${data.account.accountHandle}.`);
      }
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect(id: string) {
    const res = await fetch(`/api/social/accounts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setAccounts((prev) => prev.filter((a) => a.id !== id));
    }
  }

  async function handleScheduleOrPublish(publishNow: boolean) {
    if (!selectedClipId || !selectedAccountId) {
      setNotice("Connect a social account and select a ready clip first.");
      return;
    }
    setPublishing(true);
    setNotice(null);
    try {
      const hashtags = hashtagsRaw
        .split(",")
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const res = await fetch("/api/social/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clipId: selectedClipId,
          socialAccountId: selectedAccountId,
          captionText: captionText.trim() || "Viral stream clip!",
          hashtags,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
          publishNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Failed to schedule post.");
        return;
      }
      setNotice(
        publishNow
          ? "Published clip and recorded positive feedback for your AI Virality Reranker!"
          : "Scheduled clip to your publishing calendar!"
      );
      router.refresh();
      const listRes = await fetch("/api/social/posts");
      if (listRes.ok) {
        const listData = await listRes.json();
        setPosts(listData.posts);
      }
    } finally {
      setPublishing(false);
    }
  }

  async function handleDispatchDue() {
    setDispatching(true);
    try {
      const res = await fetch("/api/social/dispatch", { method: "POST" });
      const data = await res.json();
      setNotice(`Dispatched ${data.dispatched ?? 0} due scheduled post(s).`);
      const listRes = await fetch("/api/social/posts");
      if (listRes.ok) {
        const listData = await listRes.json();
        setPosts(listData.posts);
      }
    } finally {
      setDispatching(false);
    }
  }

  async function handleDeletePost(id: string) {
    const res = await fetch(`/api/social/posts?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) setPosts((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <div className="space-y-8">
      {notice && (
        <div className="rounded-xl border border-[#53FC18]/40 bg-[#53FC18]/10 px-4 py-3 text-xs font-medium text-[#53FC18]">
          {notice}
        </div>
      )}

      {/* Connect Social Accounts */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
        <h2 className="text-sm font-bold text-white">Connected Destination Accounts</h2>
        <form onSubmit={handleConnectAccount} className="grid gap-3 md:grid-cols-3">
          <select
            value={accPlatform}
            onChange={(e) => setAccPlatform(e.target.value as SocialPlatform)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="tiktok">TikTok</option>
            <option value="youtube">YouTube Shorts</option>
            <option value="instagram">Instagram Reels</option>
          </select>
          <input
            type="text"
            required
            value={accHandle}
            onChange={(e) => setAccHandle(e.target.value)}
            placeholder="@channelhandle"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <button
            type="submit"
            disabled={connecting}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Connect Account
          </button>
        </form>

        {accounts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs"
              >
                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-violet-300">
                  {acc.platform}
                </span>
                <span className="font-semibold text-white">@{acc.accountHandle}</span>
                <button
                  onClick={() => handleDisconnect(acc.id)}
                  className="text-zinc-500 hover:text-rose-400"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Composer & Scheduler */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Calendar className="h-4 w-4 text-[#53FC18]" />
            Schedule or Publish Vertical Clip
          </h2>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Select Rendered Clip</label>
            <select
              value={selectedClipId}
              onChange={(e) => {
                setSelectedClipId(e.target.value);
                const found = clips.find((c) => c.id === e.target.value);
                if (found) setCaptionText(`${found.title} 🔥 Wait till the end!`);
              }}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              {clips.length === 0 ? (
                <option value="">No rendered clips yet — generate one first</option>
              ) : (
                clips.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.catchScore}] {c.title}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Destination Account</label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              {accounts.length === 0 ? (
                <option value="">Connect a TikTok / YouTube / Instagram account above</option>
              ) : (
                accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.platform.toUpperCase()} · @{a.accountHandle}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <textarea
          rows={3}
          value={captionText}
          onChange={(e) => setCaptionText(e.target.value)}
          placeholder="Write your TikTok / Shorts / Reels hook caption..."
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#53FC18]"
        />

        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Hashtags (comma separated)</label>
            <input
              type="text"
              value={hashtagsRaw}
              onChange={(e) => setHashtagsRaw(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Schedule Date &amp; Time (optional)</label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            disabled={publishing || clips.length === 0 || accounts.length === 0}
            onClick={() => handleScheduleOrPublish(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            <Clock className="h-3.5 w-3.5" /> Schedule Post
          </button>
          <button
            type="button"
            disabled={publishing || clips.length === 0 || accounts.length === 0}
            onClick={() => handleScheduleOrPublish(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#53FC18] px-4 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
          >
            {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Publish Now
          </button>
        </div>
      </div>

      {/* Scheduled & Published Queue */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">Publishing Queue ({posts.length})</h2>
          <button
            type="button"
            onClick={handleDispatchDue}
            disabled={dispatching}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            {dispatching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Run Due Dispatcher
          </button>
        </div>

        {posts.length === 0 ? (
          <p className="text-xs text-zinc-500">No scheduled or published posts yet.</p>
        ) : (
          <div className="space-y-3">
            {posts.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-300">
                      {p.platform}
                    </span>
                    <span className="font-bold text-white">@{p.accountHandle}</span>
                    {p.status === "published" ? (
                      <span className="inline-flex items-center gap-1 text-[#53FC18]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Published
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Clock className="h-3.5 w-3.5" /> Scheduled · {new Date(p.scheduledFor).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="text-zinc-300">{p.clipTitle}</div>
                  <div className="text-zinc-500">{p.captionText}</div>
                </div>
                <div className="flex items-center gap-2">
                  {p.publishedUrl && (
                    <a
                      href={p.publishedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:text-white"
                    >
                      <ExternalLink className="h-3 w-3" /> Link
                    </a>
                  )}
                  <button
                    onClick={() => handleDeletePost(p.id)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

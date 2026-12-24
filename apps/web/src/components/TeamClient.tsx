"use client";

import { useState } from "react";
import { Users, UserPlus, Trash2, Loader2, Shield } from "lucide-react";

interface MemberRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export function TeamClient({
  initialMembers,
  maxSeats,
  planTier,
  currentUserId,
}: {
  initialMembers: MemberRow[];
  maxSeats: number;
  planTier: string;
  currentUserId: string;
}) {
  const [members, setMembers] = useState<MemberRow[]>(initialMembers);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Invite failed");
        return;
      }
      setMembers((prev) => [...prev, data.member]);
      setName("");
      setEmail("");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(id: string) {
    const res = await fetch(`/api/team?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) setMembers((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-[#53FC18]" />
          <div>
            <div className="text-sm font-bold text-white">
              Workspace Seats: {members.length} / {maxSeats}
            </div>
            <div className="text-xs text-zinc-400">
              Current plan: <strong className="uppercase text-zinc-200">{planTier}</strong>
            </div>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleInvite}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <UserPlus className="h-4 w-4 text-[#53FC18]" />
          Add Collaborator / Editor
        </div>
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-4">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Editor Name"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="editor@agency.com"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "editor" | "viewer")}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="editor">Editor (Clip, Memes &amp; Publish)</option>
            <option value="viewer">Viewer (Review &amp; Download)</option>
          </select>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#53FC18] px-4 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            Add Member
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 divide-y divide-zinc-800">
        {members.map((m) => (
          <div key={m.id} className="flex items-center justify-between px-5 py-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">{m.name}</span>
                <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-300">
                  <Shield className="h-2.5 w-2.5 text-[#53FC18]" /> {m.role}
                </span>
              </div>
              <div className="text-xs text-zinc-400">{m.email}</div>
            </div>
            {m.userId !== currentUserId && (
              <button
                onClick={() => handleRemove(m.id)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Square, Loader2 } from "lucide-react";

export function StopProjectButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [stopping, setStopping] = useState(false);

  async function handleStop() {
    setStopping(true);
    try {
      await fetch(`/api/projects/${projectId}/cancel`, { method: "POST" });
      router.refresh();
    } finally {
      setStopping(false);
    }
  }

  return (
    <button
      type="button"
      disabled={stopping}
      onClick={handleStop}
      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
      title="Stop this queued/running job and refund reserved credits"
    >
      {stopping ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Square className="h-3 w-3 fill-current" />
      )}
      Stop
    </button>
  );
}

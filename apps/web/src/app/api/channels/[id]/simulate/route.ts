import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, streamChannels } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { enqueueProjectProcessing } from "@/lib/queue";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = path.resolve(process.cwd(), "../..");

/**
 * Triggers a realistic simulated live chat velocity spike + HLS ring-buffer extraction
 * for a connected Kick/Twitch/YouTube/Rumble channel, fires any configured Discord webhook,
 * and launches the AI High-Catching + Meme pipeline immediately.
 */
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [channel] = await db
    .select()
    .from(streamChannels)
    .where(and(eq(streamChannels.id, id), eq(streamChannels.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!channel) {
    return NextResponse.json({ error: "Channel not found" }, { status: 404 });
  }

  const venvPython = path.join(WORKSPACE_ROOT, "services", "ai-worker", ".venv", "bin", "python");
  if (!fs.existsSync(venvPython)) {
    return NextResponse.json(
      { error: "Python worker venv not found at services/ai-worker/.venv." },
      { status: 500 }
    );
  }

  const watcherDir = path.join(WORKSPACE_ROOT, "services", "stream-watcher");
  const aiWorkerDir = path.join(WORKSPACE_ROOT, "services", "ai-worker");

  try {
    const { stdout } = await execFileAsync(
      venvPython,
      ["-m", "stream_watcher.watcher", "--simulate-channel", channel.id, "--no-render"],
      {
        cwd: WORKSPACE_ROOT,
        timeout: 60000,
        env: {
          ...process.env,
          PYTHONPATH: `${watcherDir}:${aiWorkerDir}`,
        },
      }
    );

    const lastLine = stdout.trim().split(/\r?\n/).pop() ?? "{}";
    const result = JSON.parse(lastLine) as {
      projectId: string;
      zscore: number;
      triggerReason: string;
      alertSent: boolean;
    };

    if (result.projectId) {
      await enqueueProjectProcessing(result.projectId);
    }

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error("[api/channels/simulate]", err);
    return NextResponse.json(
      { error: "Failed to simulate live chat spike for channel." },
      { status: 500 }
    );
  }
}

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { db, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { enqueueProjectProcessing } from "@/lib/queue";
import { resolveLocalMediaPath } from "@/lib/storage";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = path.resolve(process.cwd(), "../..");

/**
 * Generates a realistic 24-second simulated Kick stream video (gameplay + corner facecam + hype spikes)
 * and kicks off the FULL AI high-catching + meme compositing pipeline so users can test end-to-end in 1 click!
 */
export async function POST() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const venvPython = path.join(WORKSPACE_ROOT, "services", "ai-worker", ".venv", "bin", "python");
    const workerCwd = path.join(WORKSPACE_ROOT, "services", "ai-worker");
    if (!fs.existsSync(venvPython)) {
      return NextResponse.json(
        { error: "Python AI worker venv not found at services/ai-worker/.venv." },
        { status: 500 }
      );
    }

    const demoKey = `uploads/${auth.workspace.id}/demo-kick-stream-${Date.now()}.mp4`;
    const localOut = resolveLocalMediaPath(demoKey);

    await execFileAsync(
      venvPython,
      [
        "-c",
        `from src.ffmpeg_utils import generate_synthetic_stream_video; generate_synthetic_stream_video(${JSON.stringify(localOut)}, duration_sec=24)`,
      ],
      { cwd: workerCwd, timeout: 60000 }
    );

    const [project] = await db
      .insert(projects)
      .values({
        workspaceId: auth.workspace.id,
        title: "Sample Kick Stream · High-Catching + AI Memes Demo",
        sourceType: "upload",
        sourceR2Key: demoKey,
        status: "QUEUED",
        progress: 5,
        stageMessage: "Queued for AI high-catching & meme pipeline",
        settings: {
          targetClipCount: 2,
          minClipSeconds: 10,
          maxClipSeconds: 16,
          layoutMode: "facecam_gameplay",
          memeIntensity: "viral",
          captionPreset: "streamer_neon",
        },
      })
      .returning();

    await enqueueProjectProcessing(project.id);
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    console.error("[api/projects/demo]", err);
    return NextResponse.json({ error: "Failed to create demo stream project." }, { status: 500 });
  }
}

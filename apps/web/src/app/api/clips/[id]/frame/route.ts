import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, clips, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { resolveLocalMediaPath } from "@/lib/storage";

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = path.resolve(process.cwd(), "../..");

/**
 * Extracts and caches a crisp 16:9 source frame JPG from the original stream/upload
 * at clip.startMs so the Interactive Facecam Box Selector renders on the real source frame.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  const row = rows[0];
  if (!row) return NextResponse.json({ error: "Clip not found" }, { status: 404 });

  const frameKey = `projects/${row.project.id}/frames/${row.clip.id}.jpg`;
  const framePath = resolveLocalMediaPath(frameKey);

  if (!fs.existsSync(framePath)) {
    const sourceKey = row.project.sourceR2Key;
    if (!sourceKey) {
      return NextResponse.json({ error: "No local source frame available" }, { status: 404 });
    }
    const sourcePath = resolveLocalMediaPath(sourceKey);
    if (!fs.existsSync(sourcePath)) {
      return NextResponse.json({ error: "Source media file not found" }, { status: 404 });
    }

    const venvPython = path.join(WORKSPACE_ROOT, "services", "ai-worker", ".venv", "bin", "python");
    const workerCwd = path.join(WORKSPACE_ROOT, "services", "ai-worker");
    fs.mkdirSync(path.dirname(framePath), { recursive: true });
    const seekSec = Math.max(0.2, row.clip.startMs / 1000 + 0.5);

    try {
      await execFileAsync(
        venvPython,
        [
          "-c",
          `import subprocess; from src.ffmpeg_utils import resolve_ffmpeg_binaries; ff, _ = resolve_ffmpeg_binaries(); subprocess.run([ff, '-y', '-ss', '${seekSec.toFixed(2)}', '-i', ${JSON.stringify(sourcePath)}, '-vframes', '1', '-q:v', '3', ${JSON.stringify(framePath)}], check=True, capture_output=True)`,
        ],
        { cwd: workerCwd, timeout: 30000 }
      );
    } catch (err) {
      console.error("[api/clips/frame]", err);
      return NextResponse.json({ error: "Failed to extract source frame" }, { status: 500 });
    }
  }

  const bytes = fs.readFileSync(framePath);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, pipelineJobs } from "@clipper/db";
import { getStorageBackend } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [pendingRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(pipelineJobs)
      .where(sql`${pipelineJobs.status} IN ('pending', 'running')`);

    return NextResponse.json({
      status: "ok",
      service: "clipper-ai-web",
      timestamp: new Date().toISOString(),
      database: "connected",
      storageBackend: getStorageBackend(),
      activePipelineJobs: pendingRow?.count ?? 0,
    });
  } catch (err) {
    console.error("[api/health]", err);
    return NextResponse.json(
      { status: "degraded", database: "error" },
      { status: 503 }
    );
  }
}

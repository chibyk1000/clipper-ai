import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  projects,
  pipelineJobs,
  creditLedger,
  workspaces,
} from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  if (project.status === "COMPLETED" || project.status === "FAILED") {
    return NextResponse.json({ ok: true, status: project.status });
  }

  await db
    .update(projects)
    .set({
      status: "FAILED",
      stageMessage: "Stopped by user",
      errorMessage: "Stopped by user",
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id));

  await db
    .update(pipelineJobs)
    .set({
      status: "failed",
      errorMessage: "Stopped by user",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(pipelineJobs.projectId, id),
        inArray(pipelineJobs.status, ["pending", "running"])
      )
    );

  // Refund any unsettled credit reservation for this project
  const ledgerRows = await db
    .select({ deltaSeconds: creditLedger.deltaSeconds })
    .from(creditLedger)
    .where(
      and(
        eq(creditLedger.workspaceId, auth.workspace.id),
        eq(creditLedger.projectId, id)
      )
    );

  const netDelta = ledgerRows.reduce((sum, r) => sum + r.deltaSeconds, 0);
  if (netDelta < 0) {
    const refundSeconds = Math.abs(netDelta);
    const [inserted] = await db
      .insert(creditLedger)
      .values({
        workspaceId: auth.workspace.id,
        projectId: id,
        type: "refund",
        deltaSeconds: refundSeconds,
        note: "Refund: project stopped by user",
        idempotencyKey: `cancel-refund:${id}`,
      })
      .onConflictDoNothing()
      .returning({ id: creditLedger.id });

    if (inserted) {
      await db
        .update(workspaces)
        .set({
          creditBalanceSeconds: sql`${workspaces.creditBalanceSeconds} + ${refundSeconds}`,
        })
        .where(eq(workspaces.id, auth.workspace.id));
    }
  }

  return NextResponse.json({ ok: true, status: "FAILED" });
}

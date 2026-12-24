import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db, aiGenerations, creditLedger, workspaces } from "@clipper/db";
import { CreateGenerationSchema, getGenerativeModel } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { enqueueAiGeneration } from "@/lib/queue";
import { getMediaPublicUrl } from "@/lib/storage";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select()
    .from(aiGenerations)
    .where(eq(aiGenerations.workspaceId, auth.workspace.id))
    .orderBy(desc(aiGenerations.createdAt))
    .limit(40);

  return NextResponse.json({
    generations: rows.map((g) => ({
      ...g,
      outputUrl: getMediaPublicUrl(g.outputR2Key),
      thumbnailUrl: getMediaPublicUrl(g.thumbnailR2Key),
    })),
  });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateGenerationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid generation request" },
      { status: 400 }
    );
  }

  const spec = getGenerativeModel(parsed.data.modelId);
  if (!spec) {
    return NextResponse.json({ error: "Unsupported model" }, { status: 400 });
  }

  const creditSeconds = spec.creditCost * 60;
  if (auth.workspace.creditBalanceSeconds < creditSeconds) {
    return NextResponse.json(
      {
        error: `This ${spec.name} generation needs ${spec.creditCost} credits (${spec.creditCost}m). Upgrade or top up on Credits & Plans.`,
      },
      { status: 402 }
    );
  }

  const resolution = parsed.data.resolution || spec.defaultResolution;
  const [created] = await db
    .insert(aiGenerations)
    .values({
      workspaceId: auth.workspace.id,
      modelId: spec.id,
      kind: spec.kind,
      prompt: parsed.data.prompt.trim(),
      resolution,
      aspectRatio: parsed.data.aspectRatio,
      durationSeconds: spec.kind === "video" ? parsed.data.durationSeconds : null,
      referenceImageKey: parsed.data.referenceImageKey ?? null,
      creditCost: spec.creditCost,
      status: "queued",
    })
    .returning();

  await db.insert(creditLedger).values({
    workspaceId: auth.workspace.id,
    type: "settle",
    deltaSeconds: -creditSeconds,
    note: `${spec.name} (${resolution}) generation`,
    idempotencyKey: `gen:${created.id}`,
  });

  await db
    .update(workspaces)
    .set({
      creditBalanceSeconds: sql`GREATEST(0, ${workspaces.creditBalanceSeconds} - ${creditSeconds})`,
    })
    .where(eq(workspaces.id, auth.workspace.id));

  await enqueueAiGeneration(created.id);

  return NextResponse.json(
    {
      generation: {
        ...created,
        outputUrl: null,
        thumbnailUrl: null,
      },
    },
    { status: 201 }
  );
}

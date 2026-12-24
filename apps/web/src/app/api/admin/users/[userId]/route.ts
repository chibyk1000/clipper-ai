import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
  creditLedger,
} from "@clipper/db";
import { requireAdminContext } from "@/lib/auth";

const AdminUpdateUserSchema = z.object({
  isAdmin: z.boolean().optional(),
  planTier: z.enum(["free", "starter", "streamer_pro", "agency"]).optional(),
  addMinutes: z.number().int().min(-100000).max(500000).optional(),
  setMinutes: z.number().int().min(0).max(1000000).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const admin = await requireAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden — Super Admin only" }, { status: 403 });
  }

  const { userId } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = AdminUpdateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  const [targetUser] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!targetUser) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (parsed.data.isAdmin === false && targetUser.id === admin.user.id) {
    return NextResponse.json(
      { error: "You cannot remove your own Super Admin access." },
      { status: 400 }
    );
  }

  if (typeof parsed.data.isAdmin === "boolean") {
    await db
      .update(users)
      .set({ isAdmin: parsed.data.isAdmin })
      .where(eq(users.id, userId));
  }

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId))
    .limit(1);

  if (membership) {
    const wsId = membership.workspaceId;

    if (parsed.data.planTier) {
      await db
        .update(workspaces)
        .set({ planTier: parsed.data.planTier })
        .where(eq(workspaces.id, wsId));

      await db
        .insert(subscriptions)
        .values({
          workspaceId: wsId,
          planTier: parsed.data.planTier,
          billingInterval: "monthly",
          status: "active",
        })
        .onConflictDoUpdate({
          target: subscriptions.workspaceId,
          set: {
            planTier: parsed.data.planTier,
            status: "active",
            updatedAt: new Date(),
          },
        });
    }

    if (typeof parsed.data.setMinutes === "number") {
      const targetSeconds = parsed.data.setMinutes * 60;
      const [ws] = await db
        .select({ creditBalanceSeconds: workspaces.creditBalanceSeconds })
        .from(workspaces)
        .where(eq(workspaces.id, wsId))
        .limit(1);
      const deltaSeconds = targetSeconds - (ws?.creditBalanceSeconds ?? 0);

      await db
        .update(workspaces)
        .set({ creditBalanceSeconds: targetSeconds })
        .where(eq(workspaces.id, wsId));

      if (deltaSeconds !== 0) {
        await db.insert(creditLedger).values({
          workspaceId: wsId,
          type: "topup",
          deltaSeconds,
          note: `Admin set balance to ${parsed.data.setMinutes} mins (by ${admin.user.email})`,
          idempotencyKey: `admin-set:${wsId}:${crypto.randomUUID()}`,
        });
      }
    } else if (typeof parsed.data.addMinutes === "number" && parsed.data.addMinutes !== 0) {
      const deltaSeconds = parsed.data.addMinutes * 60;
      await db
        .update(workspaces)
        .set({
          creditBalanceSeconds: sql`GREATEST(0, ${workspaces.creditBalanceSeconds} + ${deltaSeconds})`,
        })
        .where(eq(workspaces.id, wsId));

      await db.insert(creditLedger).values({
        workspaceId: wsId,
        type: "topup",
        deltaSeconds,
        note: `Admin granted ${parsed.data.addMinutes > 0 ? "+" : ""}${parsed.data.addMinutes} mins (by ${admin.user.email})`,
        idempotencyKey: `admin-add:${wsId}:${crypto.randomUUID()}`,
      });
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const admin = await requireAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden — Super Admin only" }, { status: 403 });
  }

  const { userId } = await context.params;
  if (userId === admin.user.id) {
    return NextResponse.json(
      { error: "You cannot delete your own Super Admin account." },
      { status: 400 }
    );
  }

  const memberships = await db
    .select({
      workspaceId: workspaceMembers.workspaceId,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId));

  await db.delete(users).where(eq(users.id, userId));

  // Clean up any orphaned workspaces that have zero remaining members
  for (const m of memberships) {
    const remaining = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, m.workspaceId))
      .limit(1);
    if (remaining.length === 0) {
      await db.delete(workspaces).where(eq(workspaces.id, m.workspaceId));
    }
  }

  return NextResponse.json({ ok: true });
}

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, users, workspaceMembers } from "@clipper/db";
import { InviteTeamMemberSchema, getTierById } from "@clipper/shared";
import { getAuthContext, hashPassword } from "@/lib/auth";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const members = await db
    .select({
      id: workspaceMembers.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      role: workspaceMembers.role,
      createdAt: workspaceMembers.createdAt,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .where(eq(workspaceMembers.workspaceId, auth.workspace.id));

  const tier = getTierById(auth.workspace.planTier);
  return NextResponse.json({ members, maxSeats: tier.seats, planTier: tier.id });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = InviteTeamMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid member details" },
      { status: 400 }
    );
  }

  const currentMembers = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, auth.workspace.id));

  const tier = getTierById(auth.workspace.planTier);
  if (currentMembers.length >= tier.seats) {
    return NextResponse.json(
      {
        error: `Seat limit reached (${tier.seats} seat${tier.seats > 1 ? "s" : ""} on ${tier.name}). Upgrade on Credits & Plans to invite more editors.`,
      },
      { status: 403 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  let [targetUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);

  if (!targetUser) {
    const tempPassword = crypto.randomBytes(12).toString("hex");
    [targetUser] = await db
      .insert(users)
      .values({
        email,
        name: parsed.data.name.trim(),
        passwordHash: hashPassword(tempPassword),
      })
      .returning();
  }

  const [member] = await db
    .insert(workspaceMembers)
    .values({
      workspaceId: auth.workspace.id,
      userId: targetUser.id,
      role: parsed.data.role,
    })
    .onConflictDoNothing()
    .returning();

  return NextResponse.json(
    {
      member: {
        id: member?.id ?? targetUser.id,
        userId: targetUser.id,
        name: targetUser.name,
        email: targetUser.email,
        role: parsed.data.role,
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201 }
  );
}

export async function DELETE(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const memberId = searchParams.get("id");
  if (!memberId) return NextResponse.json({ error: "Missing member id" }, { status: 400 });

  await db
    .delete(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.id, memberId),
        eq(workspaceMembers.workspaceId, auth.workspace.id)
      )
    );

  return NextResponse.json({ ok: true });
}

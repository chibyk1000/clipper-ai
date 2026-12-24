import crypto from "node:crypto";
import { cookies } from "next/headers";
import { eq, and, gt } from "drizzle-orm";
import {
  db,
  users,
  sessions,
  workspaces,
  workspaceMembers,
  creditLedger,
} from "@clipper/db";

const SESSION_COOKIE = "clipper_session";
const SESSION_TTL_DAYS = 14;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export async function createSessionForUser(userId: string): Promise<void> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (rawToken) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken)));
  }
  cookieStore.delete(SESSION_COOKIE);
}

export interface AuthContext {
  user: {
    id: string;
    email: string;
    name: string;
  };
  workspace: {
    id: string;
    name: string;
    slug: string;
    planTier: string;
    creditBalanceSeconds: number;
  };
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE)?.value;
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      name: users.name,
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceSlug: workspaces.slug,
      planTier: workspaces.planTier,
      creditBalanceSeconds: workspaces.creditBalanceSeconds,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .innerJoin(workspaceMembers, eq(workspaceMembers.userId, users.id))
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    user: {
      id: row.userId,
      email: row.email,
      name: row.name,
    },
    workspace: {
      id: row.workspaceId,
      name: row.workspaceName,
      slug: row.workspaceSlug,
      planTier: row.planTier,
      creditBalanceSeconds: row.creditBalanceSeconds,
    },
  };
}

export async function createUserWithWorkspace(params: {
  email: string;
  name: string;
  password: string;
}): Promise<{ userId: string; workspaceId: string }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const passwordHash = hashPassword(params.password);

  const [user] = await db
    .insert(users)
    .values({
      email: normalizedEmail,
      name: params.name.trim(),
      passwordHash,
    })
    .returning();

  const slugBase = normalizedEmail.split("@")[0].replace(/[^a-z0-9]+/g, "-").slice(0, 24);
  const slug = `${slugBase || "creator"}-${crypto.randomBytes(3).toString("hex")}`;

  const [workspace] = await db
    .insert(workspaces)
    .values({
      name: `${params.name.trim()}'s Studio`,
      slug,
      planTier: "free",
      creditBalanceSeconds: 3600, // 60 free minutes on signup
    })
    .returning();

  await db.insert(workspaceMembers).values({
    workspaceId: workspace.id,
    userId: user.id,
    role: "owner",
  });

  await db.insert(creditLedger).values({
    workspaceId: workspace.id,
    type: "grant",
    deltaSeconds: 3600,
    note: "Welcome grant: 60 free processing minutes",
    idempotencyKey: `welcome-grant:${workspace.id}`,
  });

  return { userId: user.id, workspaceId: workspace.id };
}

import { eq } from "drizzle-orm";
import { db, users, workspaceMembers } from "@clipper/db";
import { getTierById } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { TeamClient } from "@/components/TeamClient";

export default async function TeamPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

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

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Team &amp; Collaborators</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Manage editors and agency reviewers sharing your workspace credits, Meme Library, and Brand Kits.
        </p>
      </div>
      <TeamClient
        initialMembers={members.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
        }))}
        maxSeats={tier.seats}
        planTier={tier.name}
        currentUserId={auth.user.id}
      />
    </div>
  );
}

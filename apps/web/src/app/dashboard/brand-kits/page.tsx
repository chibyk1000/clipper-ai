import { desc, eq } from "drizzle-orm";
import { db, brandKits } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { BrandKitsClient } from "@/components/BrandKitsClient";

export default async function BrandKitsPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const rows = await db
    .select()
    .from(brandKits)
    .where(eq(brandKits.workspaceId, auth.workspace.id))
    .orderBy(desc(brandKits.isDefault), desc(brandKits.createdAt));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Brand Kits</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Save brand colors, default animated caption styles, and custom creator handle watermarks for consistent agency &amp; channel exports.
        </p>
      </div>
      <BrandKitsClient initialKits={rows} />
    </div>
  );
}

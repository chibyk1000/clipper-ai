import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { TopNav } from "@/components/TopNav";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthContext();
  if (!auth) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <TopNav
        userName={auth.user.name}
        workspaceName={auth.workspace.name}
        planTier={auth.workspace.planTier}
        creditBalanceSeconds={auth.workspace.creditBalanceSeconds}
        isAdmin={auth.user.isAdmin}
      />
      <main className="mx-auto max-w-[1260px] px-6 py-10">{children}</main>
    </div>
  );
}

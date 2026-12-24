import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth";
import { DashboardShell } from "@/components/DashboardShell";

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
    <DashboardShell
      userName={auth.user.name}
      userEmail={auth.user.email}
      workspaceName={auth.workspace.name}
      planTier={auth.workspace.planTier}
      creditBalanceSeconds={auth.workspace.creditBalanceSeconds}
      isAdmin={auth.user.isAdmin}
    >
      {children}
    </DashboardShell>
  );
}

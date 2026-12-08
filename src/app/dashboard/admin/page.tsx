import { getAdminStats } from "@/lib/actions/admin";
import AdminDashboardClient from "./AdminDashboardClient";

export const metadata = { title: "Admin Overview — Wub Digital Equb" };

export default async function AdminOverviewPage() {
  const stats = await getAdminStats();

  return <AdminDashboardClient stats={stats} />;
}

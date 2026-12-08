import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/actions/auth";
import { getAllContributors, getAllGroups } from "@/lib/actions/admin";
import AdminPaymentsClient from "./AdminPaymentsClient";

export const metadata = { title: "Make Paid — Wub Digital Equb" };

export default async function AdminPaymentsPage() {
  const [profile, contributorsRes, groupsRes] = await Promise.all([
    getCurrentProfile(),
    getAllContributors(),
    getAllGroups(),
  ]);

  if (!profile) {
    redirect("/admin-secure");
  }

  return (
    <AdminPaymentsClient
      initialContributors={contributorsRes.data ?? []}
      initialGroups={groupsRes.data ?? []}
    />
  );
}

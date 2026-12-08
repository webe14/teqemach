import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/actions/auth";
import { getAdminContributorsPageData } from "@/lib/actions/admin";
import AdminContributorsClient from "./AdminContributorsClient";

export default async function ManageContributorsPage() {
  const [profile, pageData] = await Promise.all([
    getCurrentProfile(),
    getAdminContributorsPageData(),
  ]);

  if (!profile) {
    redirect("/admin-secure");
  }

  return (
    <AdminContributorsClient
      initialUserId={profile.id}
      initialContributors={pageData.contributors}
      initialGroups={pageData.groups}
      initialPendingContributors={pageData.pendingContributors}
    />
  );
}

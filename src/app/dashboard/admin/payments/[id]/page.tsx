import { redirect } from "next/navigation";
import { getCurrentProfile, getProfileById } from "@/lib/actions/auth";
import { getContributorCycles } from "@/lib/actions/collector";
import ContributorPaymentClient from "./ContributorPaymentClient";

export default async function AdminContributorPaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ groupId?: string }>;
}) {
  const [{ id }, resolvedSearch] = await Promise.all([params, searchParams]);
  const groupId = resolvedSearch.groupId ?? "";

  const [profile, cyclesRes, contributorRes] = await Promise.all([
    getCurrentProfile(),
    getContributorCycles(id, groupId),
    getProfileById(id),
  ]);

  if (!profile) {
    redirect("/admin-secure");
  }

  return (
    <ContributorPaymentClient
      contributorId={id}
      groupId={groupId}
      initialCycles={(cyclesRes.data as any[]) ?? []}
      initialGroupMeta={(cyclesRes as any).group ?? null}
      initialError={cyclesRes.error ?? null}
      contributorProfile={(contributorRes.data as any) ?? null}
    />
  );
}

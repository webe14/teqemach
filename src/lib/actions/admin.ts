"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";

/**
 * Register a new contributor.
 * - Does NOT create a Supabase Auth user directly via client.
 * - Stores email + bcrypt-hashed password directly in the profiles table.
 */
export async function registerUser(formData: {
  fullName: string;
  phoneNumber: string;
  email: string;
  password: string;
  role: "contributor";
  collectorId?: string;
}) {
  const adminSupabase = await createAdminClient();

  // Create user in Supabase Auth first
  const { data: authData, error: authError } = await adminSupabase.auth.admin.createUser({
    email: formData.email,
    password: formData.password,
    email_confirm: true, // Bypass email verification
    user_metadata: {
      full_name: formData.fullName,
      phone_number: formData.phoneNumber,
    }
  });

  if (authError) {
    if (authError.message.includes("already registered") || authError.status === 422) {
      return { error: "A user with this email already exists." };
    }
    return { error: authError.message };
  }

  // Hash password before storing (preserves current DB structure and backward compatibility)
  const hashedPassword = await bcrypt.hash(formData.password, 12);

  // Insert directly into profiles linking to the new Supabase Auth user ID
  const { data, error: profileError } = await adminSupabase
    .from("profiles")
    .insert({
      id: authData.user.id,
      full_name: formData.fullName,
      phone_number: formData.phoneNumber,
      email: formData.email,
      password: hashedPassword,
      role: formData.role,
      collector_id: formData.collectorId || null,
    })
    .select("id")
    .single();

  if (profileError) {
    // If profile insert fails, we should ideally delete the auth user to rollback, 
    // but at minimum surface the error.
    await adminSupabase.auth.admin.deleteUser(authData.user.id);
    return { error: profileError.message };
  }

  revalidatePath("/dashboard/admin/management");
  return { success: true, id: data.id };
}

export async function getAdminStats() {
  const supabase = await createAdminClient();

  const [contributorsRes, equbsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "contributor")
      .eq("status", "active"),
    supabase.from("equb_groups").select("id, contribution_amount", { count: "exact" }),
  ]);

  const totalContributors = contributorsRes.count ?? 0;
  const activeEqubs = equbsRes.count ?? 0;
  const equbs = (equbsRes.data ?? []) as any[];

  const groupTotals = await Promise.all(
    equbs.map(async (g) => {
      const { count } = await supabase
        .from("contributions")
        .select("id", { count: "exact", head: true })
        .eq("group_id", g.id)
        .eq("is_marked_paid", true);
      return (count ?? 0) * (g.contribution_amount ?? 0);
    })
  );

  const totalCapital = groupTotals.reduce((sum, amt) => sum + amt, 0);

  return { totalContributors, activeEqubs, totalCapital };
}

export async function getAllProfiles() {
  const supabase = await createAdminClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, phone_number, role, email, created_at")
    .order("created_at", { ascending: false });
  if (error) return { error: error.message, data: [] };
  return { data: (data as any[]) ?? [], error: null };
}

export async function getCollectors() {
  const adminSupabase = await createAdminClient();
  const { data, error } = await adminSupabase
    .from("profiles")
    .select("id, full_name, phone_number, email")
    .eq("role", "admin")
    .order("full_name", { ascending: true });
  if (error) return { error: error.message, data: [] };
  return { data: (data as any[]) ?? [], error: null };
}

export async function getFinancialReport(fromDate?: string, toDate?: string) {
  const supabase = await createAdminClient();
  let query = supabase
    .from("contributions")
    .select(
      `
      id,
      cycle_number,
      contribution_date,
      is_marked_paid,
      contributor:profiles!contributions_contributor_id_fkey(full_name, phone_number),
      collector:profiles!contributions_collector_id_fkey(full_name),
      group:equb_groups!contributions_group_id_fkey(name, contribution_amount)
    `
    )
    .eq("is_marked_paid", true)
    .order("contribution_date", { ascending: false });

  if (fromDate) query = query.gte("contribution_date", fromDate);
  if (toDate) query = query.lte("contribution_date", toDate);

  const { data, error } = await query;
  if (error) return { error: error.message, data: [] };
  return { data: (data as any[]) ?? [], error: null };
}

export async function getAllContributors() {
  const supabase = await createAdminClient();

  // 1. Fetch all active contributor profiles and group memberships in parallel
  const [profRes, memRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, phone_number, email, status, created_at, collector_id")
      .eq("role", "contributor")
      .eq("status", "active")
      .order("created_at", { ascending: false }),
    supabase
      .from("group_memberships")
      .select(`
        id,
        group_id,
        contributor_id,
        created_at,
        collector_id,
        group:equb_groups!group_memberships_group_id_fkey(id, name, contribution_amount, total_days, frequency)
      `),
  ]);

  if (profRes.error || !profRes.data) {
    return { error: profRes.error?.message || "Failed to fetch contributors", data: [] };
  }

  const profiles = profRes.data;
  const memberships = memRes.data || [];

  const membershipsByContributor: Record<string, any[]> = {};
  for (const m of memberships) {
    if (!membershipsByContributor[m.contributor_id]) {
      membershipsByContributor[m.contributor_id] = [];
    }
    membershipsByContributor[m.contributor_id].push(m);
  }

  const result: any[] = [];

  for (const p of profiles) {
    const userMemberships = membershipsByContributor[p.id];
    if (userMemberships && userMemberships.length > 0) {
      for (const m of userMemberships) {
        result.push({
          id: m.id,
          group_id: m.group_id,
          contributor_id: p.id,
          created_at: m.created_at || p.created_at,
          collector_id: m.collector_id || p.collector_id,
          contributor: {
            id: p.id,
            full_name: p.full_name,
            phone_number: p.phone_number,
            email: p.email,
            status: p.status,
          },
          group: m.group,
        });
      }
    } else {
      result.push({
        id: p.id,
        group_id: "",
        contributor_id: p.id,
        created_at: p.created_at,
        collector_id: p.collector_id,
        contributor: {
          id: p.id,
          full_name: p.full_name,
          phone_number: p.phone_number,
          email: p.email,
          status: p.status,
        },
        group: null,
      });
    }
  }

  return { data: result, error: null };
}

export async function getAllPendingContributors() {
  const supabase = await createAdminClient();
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, full_name, phone_number, telegram_username, created_at, collector_id")
    .eq("status", "pending")
    .eq("role", "contributor")
    .order("created_at", { ascending: false });

  if (error || !profiles) return { error: error?.message, data: [] };

  // Fetch pending group memberships separately to avoid PostgREST relationship ambiguity
  const profileIds = (profiles as any[]).map((p: any) => p.id);
  let membershipsMap: Record<string, any> = {};

  if (profileIds.length > 0) {
    const { data: memberships } = await supabase
      .from("group_memberships")
      .select("contributor_id, group_id, created_at, equb_groups(id, name, total_days)")
      .in("contributor_id", profileIds);

    if (memberships) {
      for (const m of memberships) {
        membershipsMap[m.contributor_id] = m;
      }
    }
  }

  const formatted = (profiles as any[]).map((profile: any) => {
    const m = membershipsMap[profile.id];
    const group = m?.equb_groups;
    return {
      id: profile.id,
      full_name: profile.full_name,
      phone_number: profile.phone_number,
      telegram_username: profile.telegram_username,
      created_at: profile.created_at,
      collector_id: profile.collector_id,
      requested_group_id: group?.id || null,
      requested_group_name: group?.name || null,
      requested_start_date: m?.created_at || profile.created_at,
    };
  });

  return { data: formatted, error: null };
}

export async function getAllGroups() {
  const supabase = await createAdminClient();
  const { data, error } = await supabase
    .from("equb_groups")
    .select("id, name, contribution_amount, total_days, frequency, collector_id")
    .order("contribution_amount", { ascending: false });
    
  if (error) return { error: error.message, data: [] };
  return { data: (data as any[]) ?? [], error: null };
}

export async function getAdminContributorsPageData() {
  const [contributorsRes, groupsRes, pendingRes] = await Promise.all([
    getAllContributors(),
    getAllGroups(),
    getAllPendingContributors(),
  ]);

  return {
    contributors: contributorsRes.data ?? [],
    groups: groupsRes.data ?? [],
    pendingContributors: pendingRes.data ?? [],
  };
}

export async function approveContributor(contributorId: string, groupId: string, collectorId: string, startDate?: string) {
  const supabase = await createAdminClient();
  
  // 1. Update status to active and assign collector if provided
  const profileUpdate: Record<string, unknown> = { status: "active" };
  if (collectorId) {
    profileUpdate.collector_id = collectorId;
  }
  const { error: updateError } = await supabase
    .from("profiles")
    .update(profileUpdate)
    .eq("id", contributorId);
    
  if (updateError) return { error: updateError.message };

  // 2. Check if a membership for this contributor and group already exists
  const { data: existingForGroup } = await supabase
    .from("group_memberships")
    .select("id")
    .eq("contributor_id", contributorId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (existingForGroup) {
    // Membership already exists for this group: update collector and start date (no duplicate insert)
    const updateData: Record<string, unknown> = { collector_id: collectorId };
    if (startDate) {
      updateData.created_at = startDate;
    }
    const { error: updateMembershipError } = await supabase
      .from("group_memberships")
      .update(updateData)
      .eq("id", existingForGroup.id);

    if (updateMembershipError) return { error: updateMembershipError.message };
  } else {
    // Insert new membership for this group (preserving all other group memberships)
    const insertData: Record<string, unknown> = {
      contributor_id: contributorId,
      group_id: groupId,
      collector_id: collectorId,
    };
    if (startDate) {
      insertData.created_at = startDate;
    }
    
    const { error: groupError } = await supabase.from("group_memberships").insert(insertData);
    if (groupError && groupError.code !== "23505") return { error: groupError.message };
  }

  // 3. Mark any pending contributor_request notifications as read
  try {
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("type", "contributor_request")
      .filter("data->>contributor_id", "eq", contributorId);
  } catch {
    // Non-critical notification update
  }
  
  revalidatePath("/dashboard/admin/contributors");
  revalidatePath("/dashboard/collector/contributors");
  return { success: true };
}

export async function deleteEqubGroup(groupId: string) {
  try {
    const supabase = await createAdminClient();

    // 1. Delete associated contributions
    await supabase.from("contributions").delete().eq("group_id", groupId);

    // 2. Delete associated group memberships
    await supabase.from("group_memberships").delete().eq("group_id", groupId);

    // 3. Delete the group itself
    const { error } = await supabase.from("equb_groups").delete().eq("id", groupId);

    if (error) return { error: error.message, success: false };

    revalidatePath("/dashboard/collector/groups");
    revalidatePath("/dashboard/admin/contributors");
    revalidatePath("/dashboard/contributor/teqemachs");

    return { success: true, error: null };
  } catch (err: any) {
    return { error: err.message, success: false };
  }
}


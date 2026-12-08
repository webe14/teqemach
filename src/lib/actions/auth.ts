"use server";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createCustomSession, clearCustomSession, getCustomSession } from "@/lib/session";
import { syncTelegramUserActiveProfile } from "@/lib/telegram-bot";
import bcrypt from "bcryptjs";
import {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  formatEthiopianPhone,
  findProfileByPhone,
} from "@/lib/sms-otp";

export async function requestRegistrationOtpAction(phone: string, email?: string) {
  return await sendRegistrationOtp({ phone, email });
}

export async function checkPhoneRegisteredAction(phone: string) {
  const formattedPhone = formatEthiopianPhone(phone);
  if (!formattedPhone) {
    return { error: "Please enter a valid Ethiopian phone number." };
  }

  const existingProfile = await findProfileByPhone(phone);
  return { exists: !!existingProfile, profile: existingProfile || null };
}

export async function verifyRegistrationOtpAction(phone: string, code: string) {
  return await verifyRegistrationOtp({ phone, code });
}

export async function checkTelegramLinkedForPhoneAction(phone: string) {
  try {
    const formattedPhone = formatEthiopianPhone(phone);
    if (!formattedPhone) {
      return { isLinked: false, error: "Please enter a valid phone number." };
    }
    const adminClient = await createAdminClient();
    const phoneVariants = getPhoneVariants(phone);
    const orConditions = phoneVariants.map((v) => `phone_number.eq.${v}`).join(",");

    let tgUser: any = null;
    const { data: exactMatches } = await adminClient
      .from("telegram_users")
      .select("telegram_id, username, first_name, last_name, phone_number")
      .or(orConditions)
      .order("updated_at", { ascending: false })
      .limit(1);

    if (exactMatches && exactMatches.length > 0) {
      tgUser = exactMatches[0];
    } else {
      const digits = phone.replace(/\D/g, "");
      const suffix = digits.slice(-9);
      if (suffix && suffix.length >= 9) {
        const { data: suffixMatches } = await adminClient
          .from("telegram_users")
          .select("telegram_id, username, first_name, last_name, phone_number")
          .or(`phone_number.ilike.%${suffix}%`)
          .order("updated_at", { ascending: false })
          .limit(1);
        if (suffixMatches && suffixMatches.length > 0) {
          tgUser = suffixMatches[0];
        }
      }
    }

    if (tgUser && tgUser.telegram_id) {
      return {
        isLinked: true,
        telegramId: tgUser.telegram_id,
        telegramUsername: tgUser.username,
        firstName: tgUser.first_name,
        lastName: tgUser.last_name,
      };
    }

    return { isLinked: false };
  } catch (err: any) {
    return { isLinked: false, error: err.message };
  }
}

export async function registerWithPhoneOtpAction({
  phone,
  fullName,
  password,
  email,
  role = "contributor",
  telegramId,
  telegramUsername,
}: {
  phone: string;
  fullName: string;
  password: string;
  email?: string;
  role?: "contributor";
  telegramId?: number | string | null;
  telegramUsername?: string | null;
}) {
  const formattedPhone = formatEthiopianPhone(phone);
  if (!formattedPhone) {
    return { error: "Please enter a valid Ethiopian phone number." };
  }

  if (!fullName || fullName.trim().length < 2) {
    return { error: "Please enter your full name." };
  }

  if (!password || password.length < 6) {
    return { error: "Password must be at least 6 characters long." };
  }

  const adminClient = await createAdminClient();

  // Check if phone already registered across all formats
  const existing = await findProfileByPhone(phone);
  if (existing) {
    return { error: "An account with this phone number already exists. Please log in." };
  }

  let userEmail = `${formattedPhone.replace(/\D/g, "")}@teqemach.et`;
  if (email && email.trim()) {
    const cleanEmail = email.trim().toLowerCase();
    const { data: existingEmail } = await adminClient
      .from("profiles")
      .select("id")
      .eq("email", cleanEmail)
      .maybeSingle();
    if (existingEmail) {
      return { error: "An account with this email address already exists." };
    }
    userEmail = cleanEmail;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  // Check if phone was linked in telegram_users
  const phoneVariants = getPhoneVariants(phone);
  const orConditions = phoneVariants.map((v) => `phone_number.eq.${v}`).join(",");
  let tgUser: any = null;

  const { data: exactTgUsers } = await adminClient
    .from("telegram_users")
    .select("telegram_id, username, first_name, last_name, phone_number")
    .or(orConditions)
    .order("updated_at", { ascending: false })
    .limit(1);

  if (exactTgUsers && exactTgUsers.length > 0) {
    tgUser = exactTgUsers[0];
  } else {
    const digits = phone.replace(/\D/g, "");
    const suffix = digits.slice(-9);
    if (suffix && suffix.length >= 9) {
      const { data: suffixTgUsers } = await adminClient
        .from("telegram_users")
        .select("telegram_id, username, first_name, last_name, phone_number")
        .or(`phone_number.ilike.%${suffix}%`)
        .order("updated_at", { ascending: false })
        .limit(1);
      if (suffixTgUsers && suffixTgUsers.length > 0) {
        tgUser = suffixTgUsers[0];
      }
    }
  }

  const finalTelegramId = telegramId ? Number(telegramId) : (tgUser?.telegram_id ? Number(tgUser.telegram_id) : null);
  const finalTelegramUsername = telegramUsername || tgUser?.username || null;

  // Create profile with status pending and linked telegram info
  const { data: newProfile, error: insertError } = await adminClient
    .from("profiles")
    .insert({
      full_name: fullName.trim(),
      email: userEmail,
      phone_number: formattedPhone,
      password: hashedPassword,
      role: role,
      status: "pending",
      telegram_id: finalTelegramId,
      telegram_chat_id: finalTelegramId,
      telegram_username: finalTelegramUsername,
      telegram_verified: !!finalTelegramId,
      telegram_linked_at: finalTelegramId ? new Date().toISOString() : null,
      telegram_last_seen: finalTelegramId ? new Date().toISOString() : null,
    })
    .select("*")
    .single();

  if (insertError) {
    return { error: insertError.message };
  }

  if (finalTelegramId) {
    await adminClient
      .from("telegram_users")
      .upsert({
        telegram_id: finalTelegramId,
        user_id: newProfile.id,
        phone_number: formattedPhone,
        role: role,
        username: finalTelegramUsername,
        updated_at: new Date().toISOString(),
      }, { onConflict: "telegram_id" });
  }

  return { success: true, profile: newProfile };
}

function getPhoneVariants(rawInput: string): string[] {
  const input = rawInput.trim();
  const digits = input.replace(/\D/g, "");
  const variants = new Set<string>([input]);

  if (digits) {
    variants.add(digits);
    variants.add(`+${digits}`);

    if (digits.startsWith("251") && digits.length === 12) {
      const national = digits.slice(3);
      variants.add(`0${national}`);
      variants.add(national);
      variants.add(`+251${national}`);
    } else if (digits.startsWith("0") && digits.length === 10) {
      const national = digits.slice(1);
      variants.add(national);
      variants.add(`251${national}`);
      variants.add(`+251${national}`);
    } else if ((digits.startsWith("9") || digits.startsWith("7")) && digits.length === 9) {
      variants.add(`0${digits}`);
      variants.add(`251${digits}`);
      variants.add(`+251${digits}`);
    }
  }

  return Array.from(variants);
}

export async function signIn(formData: { phone?: string; email?: string; password: string }) {
  const supabase = await createClient();
  const rawIdentifier = (formData.phone || formData.email || "").trim();

  if (!rawIdentifier) {
    return { error: "Please enter your phone number or email." };
  }

  const adminClient = await createAdminClient();
  const phoneVariants = getPhoneVariants(rawIdentifier);

  // Build OR condition for all phone number formats and email
  const conditions = [
    ...phoneVariants.map((v) => `phone_number.eq.${v}`),
    `email.eq.${rawIdentifier}`,
  ].join(",");

  const { data: profiles } = await adminClient
    .from("profiles")
    .select("*")
    .or(conditions)
    .order("role", { ascending: true }) // "admin" comes before "contributor"
    .limit(10);

  const profile = profiles && profiles.length > 0 ? profiles[0] : null;

  // ── Step 1: Try Supabase Auth if profile has email ───────────────────────
  const emailToUse = profile?.email || (rawIdentifier.includes("@") ? rawIdentifier : null);
  if (emailToUse) {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: emailToUse,
      password: formData.password,
    });

    if (!authError && authData.user) {
      const userRole = profile?.role || "admin";
      await createCustomSession({
        userId: profile?.id || authData.user.id,
        role: userRole as "admin" | "contributor",
        email: emailToUse,
      });
      return { success: true, role: userRole };
    }
  }

  // ── Step 2: Check each matching profile password with bcrypt ──────────────
  if (profiles && profiles.length > 0) {
    for (const p of profiles) {
      if (p.password) {
        let matches = false;
        if (p.password === formData.password) {
          matches = true;
        } else {
          try {
            matches = await bcrypt.compare(formData.password, p.password);
          } catch {
            matches = false;
          }
        }

        if (matches) {
          await createCustomSession({
            userId: p.id,
            role: p.role as "admin" | "contributor",
            email: p.email || rawIdentifier,
          });
          return { success: true, role: p.role };
        }
      }
    }
  }

  return { error: "Invalid phone number or password." };
}

export async function signInWithGoogle(options?: { role?: string; collectorId?: string; groupId?: string }) {
  const supabase = await createClient();
  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  
  const params = new URLSearchParams();
  if (options?.role) params.set("role", options.role);
  if (options?.collectorId) params.set("collectorId", options.collectorId);
  if (options?.groupId) params.set("groupId", options.groupId);
  
  const redirectUrl = params.toString() ? `${origin}/auth/callback?${params.toString()}` : `${origin}/auth/callback`;
  
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: redirectUrl,
    },
  });

  if (error) {
    return { error: error.message };
  }

  return { url: data.url };
}

export async function getCollectors() {
  const adminClient = await createAdminClient();
  const { data, error } = await adminClient
    .from("profiles")
    .select("id, full_name, email, phone_number")
    .eq("role", "admin")
    .order("full_name", { ascending: true });

  if (error) {
    return { error: error.message };
  }
  return { data };
}

export async function signUp(formData: {
  fullName: string;
  email: string;
  password: string;
  phone: string;
  role: "contributor";
  collectorId?: string | null;
  groupId?: string | null;
}) {
  const adminClient = await createAdminClient();

  // Check if email already exists
  const { data: existingUser } = await adminClient
    .from("profiles")
    .select("id")
    .eq("email", formData.email)
    .maybeSingle();

  if (existingUser) {
    return { error: "An account with this email already exists." };
  }

  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email: formData.email,
    password: formData.password,
    email_confirm: true,
  });

  if (authError) {
    return { error: authError.message };
  }

  // Hash the password for custom credential logins fallback
  const hashedPassword = await bcrypt.hash(formData.password, 10);

  // Contributors who self-register are set to 'pending' until approved by the admin
  const status = "pending";

  // Insert profile
  const { data: newProfile, error: insertError } = await adminClient
    .from("profiles")
    .insert({
      id: authData.user?.id,
      full_name: formData.fullName,
      email: formData.email,
      password: hashedPassword,
      phone_number: formatEthiopianPhone(formData.phone) || formData.phone,
      role: formData.role,
      status,
      collector_id: formData.collectorId || null,
    })
    .select("id, role, email")
    .single();

  if (insertError) {
    return { error: `Registration failed: ${insertError.message}` };
  }

  // For contributors: create group membership and notify the admin
  if (formData.collectorId && formData.groupId && newProfile) {
    // Create group membership
    await adminClient.from("group_memberships").insert({
      contributor_id: newProfile.id,
      group_id: formData.groupId,
      collector_id: formData.collectorId,
    });

    // Fetch group name for the notification
    const { data: group } = await adminClient
      .from("equb_groups")
      .select("name")
      .eq("id", formData.groupId)
      .single();

    // Create notification for the admin
    await adminClient.from("notifications").insert({
      user_id: formData.collectorId,
      type: "contributor_request",
      title: "New Contributor Request",
      message: `${formData.fullName} wants to join ${group?.name ?? "your group"}.`,
      data: {
        contributor_id: newProfile.id,
        contributor_name: formData.fullName,
        contributor_email: formData.email,
        group_id: formData.groupId,
        group_name: group?.name ?? null,
      },
    });
  }

  return { success: true, user: newProfile };
}

export async function getCollectorsWithGroups() {
  const adminClient = await createAdminClient();

  // Fetch all admins (since admin is collector)
  const { data: collectors, error: collectorError } = await adminClient
    .from("profiles")
    .select("id, full_name, email, phone_number")
    .eq("role", "admin")
    .order("full_name", { ascending: true });

  if (collectorError) return { error: collectorError.message, data: [] };

  // Fetch all equb groups
  const { data: groups, error: groupError } = await adminClient
    .from("equb_groups")
    .select("id, name, contribution_amount, total_days, frequency, collector_id");

  if (groupError) return { error: groupError.message, data: [] };

  // Attach groups to each admin
  const primaryCollectorId = collectors?.[0]?.id;
  const collectorsWithGroups = ((collectors ?? []) as any[]).map((collector: any) => ({
    ...collector,
    groups: ((groups ?? []) as any[]).filter(
      (g: any) =>
        g.collector_id === collector.id ||
        (!g.collector_id && collector.id === primaryCollectorId)
    ),
  }));

  return { data: collectorsWithGroups, error: null };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await clearCustomSession();
  redirect("/login?logged_out=true");
}

export async function getSession() {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session;
}

/**
 * Returns the current user's profile regardless of auth method.
 *  - Supabase Auth users (admin, new users, Google OAuth)
 *  - Custom JWT cookie users (legacy collector/contributor)
 * Deduplicated per request with React cache.
 */
export const getCurrentProfile = cache(async () => {
  try {
    let profile: any = null;

    // 1. Check custom session FIRST (instant - verified locally from JWT cookie)
    const customSession = await getCustomSession();
    if (customSession) {
      const adminClient = await createAdminClient();
      const { data: cProfile } = await adminClient
        .from("profiles")
        .select("*")
        .eq("id", customSession.userId)
        .maybeSingle();
      if (cProfile) profile = cProfile;
    }

    // 2. Fallback to Supabase Auth if no custom session profile found
    if (!profile) {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        // Try matching by ID first
        const { data: idData } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
          
        if (idData) profile = idData;

        // For Google OAuth users whose email exists in legacy profiles, link by email
        if (!profile && user.email) {
          const adminClient = await createAdminClient();
          const { data: emailData } = await adminClient
            .from("profiles")
            .select("*")
            .eq("email", user.email)
            .maybeSingle();
          
          if (emailData) profile = emailData;
        }
      }
    }

    if (!profile) return null;

    // If role is admin, no need to query again
    if (profile.role === "admin") {
      return {
        ...profile,
        isAdmin: true,
      };
    }

    // Check if any linked profile (by telegram_id, email, or phone_number) has admin role
    const adminClient = await createAdminClient();
    let hasAdminRights = false;

    const conditions: string[] = [];
    if (profile.telegram_id) conditions.push(`telegram_id.eq.${profile.telegram_id}`);
    if (profile.email) conditions.push(`email.eq.${profile.email}`);
    if (profile.phone_number) conditions.push(`phone_number.eq.${profile.phone_number}`);

    if (conditions.length > 0) {
      const { data: adminMatches } = await adminClient
        .from("profiles")
        .select("id, role")
        .eq("role", "admin")
        .or(conditions.join(","))
        .limit(1);

      if (adminMatches && adminMatches.length > 0) {
        hasAdminRights = true;
      }
    }

    return {
      ...profile,
      isAdmin: hasAdminRights,
    };
  } catch (err: any) {
    if (err?.digest?.includes("DYNAMIC_SERVER_USAGE") || err?.message?.includes("DYNAMIC_SERVER_USAGE")) {
      throw err;
    }
    console.error("getCurrentProfile error:", err);
    return null;
  }
});

export const getProfileById = cache(async (id: string) => {
  const adminClient = await createAdminClient();
  const { data, error } = await adminClient
    .from("profiles")
    .select("id, full_name, phone_number, role, email, status")
    .eq("id", id)
    .single();
  if (error) return { error: error.message, data: null };
  return { data, error: null };
});

/**
 * Update the current user's full_name and/or password.
 * Works for both admin (Supabase Auth) and custom-session users.
 */
export async function updateProfile(data: {
  fullName?: string;
  newPassword?: string;
  currentPassword?: string;
}) {
  const adminClient = await createAdminClient();
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Not authenticated" };

  const updates: Record<string, string> = {};

  // Update name
  if (data.fullName && data.fullName.trim()) {
    updates.full_name = data.fullName.trim();
  }

  // Update password
  if (data.newPassword) {
    if (profile.role !== "admin" || data.currentPassword) {
      // If current password is set on profile, verify it
      if (profile.password) {
        if (!data.currentPassword) {
          return { error: "Current password is required" };
        }
        let match = false;
        if (profile.password === data.currentPassword) {
          match = true;
        } else {
          try {
            match = await bcrypt.compare(data.currentPassword, profile.password);
          } catch {
            match = false;
          }
        }
        if (!match) {
          return { error: "Current password is incorrect" };
        }
      }
    }

    const hashed = await bcrypt.hash(data.newPassword, 10);
    updates.password = hashed;

    // Update Supabase Auth if auth user exists with this ID
    try {
      await adminClient.auth.admin.updateUserById(profile.id, {
        password: data.newPassword,
      });
    } catch {
      // Ignore if no Supabase Auth user matches this ID
    }

    // Also update via client session if user is currently signed in via Supabase Auth
    try {
      const supabase = await createClient();
      await supabase.auth.updateUser({
        password: data.newPassword,
      });
    } catch {
      // Ignore
    }
  }

  if (Object.keys(updates).length === 0) {
    return { error: "No changes provided" };
  }

  const { error } = await adminClient
    .from("profiles")
    .update(updates)
    .eq("id", profile.id);

  if (error) return { error: error.message };

  revalidatePath("/dashboard", "layout");
  return { success: true };
}

/**
 * Specifically for newly invited users to set their initial password.
 * They are already authenticated via the invite link.
 */
export async function activateAccount(newPassword: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated. Invalid or expired invitation link." };
  }

  // 1. Update password in Supabase Auth
  const { error: authError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (authError) {
    return { error: authError.message };
  }

  // 2. Sync to legacy profiles table
  const adminClient = await createAdminClient();
  const hashedPassword = await bcrypt.hash(newPassword, 12);
  
  const { error: profileError } = await adminClient
    .from("profiles")
    .update({ password: hashedPassword })
    .eq("id", user.id);

  if (profileError) {
    return { error: profileError.message };
  }

  return { success: true };
}

/**
 * Switch the active session to another linked role (e.g. contributor <-> admin)
 */
export async function switchActiveRole(targetRole: "admin" | "contributor") {
  const current = await getCurrentProfile();
  if (!current) {
    return { error: "Not authenticated" };
  }

  // Must have admin rights to switch to admin
  if (targetRole === "admin" && !current.isAdmin) {
    return { error: "Unauthorized to switch to this role" };
  }

  const adminClient = await createAdminClient();

  // Find target profile matching the user's telegram_id, email, or phone
  const conditions: string[] = [];
  if (current.telegram_id) conditions.push(`telegram_id.eq.${current.telegram_id}`);
  if (current.email) conditions.push(`email.eq.${current.email}`);
  if (current.phone_number) conditions.push(`phone_number.eq.${current.phone_number}`);

  let targetUserId = current.id;
  let targetEmail = current.email || "";

  if (conditions.length > 0) {
    const { data: matched } = await adminClient
      .from("profiles")
      .select("id, role, email")
      .eq("role", targetRole)
      .or(conditions.join(","))
      .limit(1)
      .maybeSingle();

    if (matched) {
      targetUserId = matched.id;
      if (matched.email) targetEmail = matched.email;
    }
  }

  await createCustomSession({
    userId: targetUserId,
    role: targetRole,
    email: targetEmail,
  });

  if (current.telegram_id) {
    await syncTelegramUserActiveProfile(current.telegram_id, targetUserId, targetRole);
  }

  return { success: true, redirect: `/dashboard/${targetRole}` };
}


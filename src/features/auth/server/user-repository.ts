import "server-only";

import { AppError } from "@/core/errors/app-error";
import type { ApplicationUser } from "@/core/auth/session";
import type { Role } from "@/core/auth/roles";
import type { Permission } from "@/core/auth/permissions";
import type { ProviderIdentity } from "@/core/auth/auth-provider";
import { createSupabaseAdminClient } from "@/shared/supabase/server";

export type ResolvedApplicationUser = {
  user: ApplicationUser;
  roles: Role[];
  permissions: Permission[];
};

import { cache } from "react";

export const findApplicationUserByIdentity = cache(
  async (identity: ProviderIdentity): Promise<ResolvedApplicationUser | null> => {
    const supabase = createSupabaseAdminClient();

    const { data: user, error } = await supabase
      .from("users")
      .select("id, tenant_id, auth_provider, auth_provider_user_id, email, full_name, is_active")
      .eq("auth_provider", identity.provider)
      .eq("auth_provider_user_id", identity.providerUserId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) {
      console.error("[UserRepository] Identity resolution failed:", error);
      throw new AppError("INTERNAL_ERROR", "Unable to resolve application user", error);
    }

    if (!user) {
      return null;
    }

    // Asked together: one trip to the database in place of three.
    const [
      { data: tenant, error: tenantError },
      { data: roles, error: rolesError },
      { data: grants, error: permsError }
    ] = await Promise.all([
      supabase
        .from("tenants")
        .select("is_active")
        .eq("id", user.tenant_id)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("user_role_assignments")
        .select("role_id")
        .eq("user_id", user.id)
        .eq("tenant_id", user.tenant_id),
      supabase.from("role_permissions").select("role_id, permission_id")
    ]);

    if (tenantError && tenantError.code !== "42703") {
      throw new AppError("INTERNAL_ERROR", "Unable to resolve application tenant", tenantError);
    }

    if (tenant && !tenant.is_active) {
      return null;
    }

    if (rolesError) {
      throw new AppError("INTERNAL_ERROR", "Unable to resolve application roles", rolesError);
    }

    if (permsError) {
      throw new AppError("INTERNAL_ERROR", "Unable to resolve application permissions", permsError);
    }

    const roleIds = roles.map((r) => r.role_id as Role);
    const permissions = grants.filter((grant) => roleIds.includes(grant.role_id as Role));

    return {
      user: {
        id: user.id,
        tenantId: user.tenant_id,
        email: user.email,
        fullName: user.full_name,
        authProvider: user.auth_provider as ApplicationUser["authProvider"],
        authProviderUserId: user.auth_provider_user_id,
        isActive: user.is_active
      },
      roles: roleIds,
      permissions: permissions.map((p) => p.permission_id as Permission)
    };
  }
);

import "server-only";

import { AppError } from "@/core/errors/app-error";
import { createAuthService } from "@/features/auth/server/app-auth-service";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/shared/supabase/server";
import type { Database } from "@/shared/supabase/database.types";
import { closeStaleVisitReports } from "./close-stale-visits";
import { appPeriodRange } from "@/shared/time/app-time";

type RetailStoreRow = Database["public"]["Tables"]["retail_stores"]["Row"];

export type TodayActivitySummary = {
  activeReps: number;
  completed: number;
};

export type ActivitySummaryPeriod = "day" | "week" | "month";

export type ActiveWorkflowVisit = {
  id: string;
  store_id: string;
  started_at: string;
  retail_stores?: Pick<RetailStoreRow, "name" | "address"> | null;
};

export type CoverageStore = Pick<
  RetailStoreRow,
  "id" | "name" | "address" | "latitude" | "longitude"
> & {
  isLive: boolean;
};

export class AttendanceService {
  constructor(private readonly authService = createAuthService()) {}

  async getTodayActivitySummary(
    period: ActivitySummaryPeriod = "day"
  ): Promise<TodayActivitySummary> {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");
    const supabase =
      isAdmin || isManager ? createSupabaseAdminClient() : await createSupabaseServerClient();
    const { start, end } = getActivityRange(period);
    await closeStaleVisitReports();

    let activeReportsQuery = supabase
      .from("visit_reports")
      .select("promoter_user_id")
      .eq("status", "draft")
      .is("deleted_at", null);
    let completedReportsQuery = supabase
      .from("visit_reports")
      .select("id", { count: "exact", head: true })
      .neq("status", "draft")
      .is("deleted_at", null)
      .gte("checked_out_at", start)
      .lt("checked_out_at", end);

    if (isManager || !isAdmin) {
      activeReportsQuery = activeReportsQuery.eq("tenant_id", session.user.tenantId);
      completedReportsQuery = completedReportsQuery.eq("tenant_id", session.user.tenantId);
    }

    if (!isAdmin && !isManager) {
      activeReportsQuery = activeReportsQuery.eq("promoter_user_id", session.user.id);
      completedReportsQuery = completedReportsQuery.eq("promoter_user_id", session.user.id);
    }

    const [
      { data: activeReportRows, error: activeReportsError },
      { count: completedReports, error: completedReportsError }
    ] = await Promise.all([activeReportsQuery, completedReportsQuery]);

    const error = activeReportsError || completedReportsError;
    if (error) {
      console.error("[AttendanceService] Failed to fetch today activity summary:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to fetch today activity summary", error);
    }

    const activePromoterIds = new Set(
      activeReportRows?.map((report) => report.promoter_user_id) ?? []
    );

    return {
      activeReps: activePromoterIds.size,
      completed: completedReports ?? 0
    };
  }

  async getActiveWorkflowVisit(): Promise<ActiveWorkflowVisit | null> {
    const session = await this.authService.requireSession();
    await closeStaleVisitReports();
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase
      .from("visit_reports")
      .select(
        `
        id,
        store_id,
        started_at,
        retail_stores!visit_reports_store_id_fkey(name, address)
      `
      )
      .eq("tenant_id", session.user.tenantId)
      .eq("promoter_user_id", session.user.id)
      .eq("status", "draft")
      .is("deleted_at", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.error("[AttendanceService] Failed to fetch active workflow visit:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to fetch active workflow", error);
    }

    return data as unknown as ActiveWorkflowVisit | null;
  }

  async getStores() {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");

    if (isAdmin || isManager) {
      const supabase = createSupabaseAdminClient();
      let query = supabase.from("retail_stores").select("*");

      if (isManager) {
        query = query.eq("tenant_id", session.user.tenantId);
      }

      const { data, error } = await query;

      if (error) {
        console.error("[AttendanceService] Store fetch failed (Admin):", error);
        return [];
      }
      return (data ?? []) as unknown as RetailStoreRow[];
    }

    // Promoters see the places assigned to them.
    const supabase = await createSupabaseServerClient();
    const { data: assignments, error } = await supabase
      .from("place_promoter_assignments")
      .select(
        `
        store_id,
        retail_stores(*)
      `
      )
      .eq("user_id", session.user.id);

    if (error) {
      console.error("[AttendanceService] Assigned store fetch failed:", error);
      return [];
    }

    return (assignments ?? []).flatMap((assignment) =>
      assignment.retail_stores ? [assignment.retail_stores as unknown as RetailStoreRow] : []
    );
  }

  async getCoverageStores(): Promise<CoverageStore[]> {
    const session = await this.authService.requireSession();
    const isAdmin = session.roles.includes("admin");
    const isManager = session.roles.includes("manager");
    const supabase =
      isAdmin || isManager ? createSupabaseAdminClient() : await createSupabaseServerClient();
    await closeStaleVisitReports();

    let storesQuery = supabase
      .from("retail_stores")
      .select("id, name, address, latitude, longitude")
      .eq("is_active", true)
      .is("deleted_at", null)
      .not("latitude", "is", null)
      .not("longitude", "is", null);

    let activeReportsQuery = supabase
      .from("visit_reports")
      .select("store_id")
      .eq("status", "draft")
      .is("deleted_at", null);

    if (isManager || !isAdmin) {
      storesQuery = storesQuery.eq("tenant_id", session.user.tenantId);
      activeReportsQuery = activeReportsQuery.eq("tenant_id", session.user.tenantId);
    }

    if (!isAdmin && !isManager) {
      activeReportsQuery = activeReportsQuery.eq("promoter_user_id", session.user.id);
    }

    const [
      { data: stores, error: storesError },
      { data: activeReports, error: activeReportsError }
    ] = await Promise.all([storesQuery, activeReportsQuery]);

    const error = storesError || activeReportsError;
    if (error) {
      console.error("[AttendanceService] Failed to fetch coverage stores:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to fetch coverage overview", error);
    }

    const liveStoreIds = new Set([...(activeReports?.map((report) => report.store_id) ?? [])]);

    return (
      (stores ?? []) as Pick<RetailStoreRow, "id" | "name" | "address" | "latitude" | "longitude">[]
    ).map((store) => ({
      ...store,
      isLive: liveStoreIds.has(store.id)
    }));
  }
}

export function createAttendanceService() {
  return new AttendanceService();
}

function getActivityRange(period: ActivitySummaryPeriod) {
  const { start, end } = appPeriodRange(period);
  return { start: start.toISOString(), end: end.toISOString() };
}

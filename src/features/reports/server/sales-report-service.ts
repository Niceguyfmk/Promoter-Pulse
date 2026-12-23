import "server-only";

import { AppError } from "@/core/errors/app-error";
import { createAuthService } from "@/features/auth/server/app-auth-service";
import { extractSurveyLabels, normalizeSurveyAnswers } from "@/features/forms/lib/survey-schema";
import { createSupabaseAdminClient } from "@/shared/supabase/server";
import { appDayStart } from "@/shared/time/app-time";
import {
  buildSalesReport,
  expectedPromoters,
  salesRange,
  shiftDate,
  type SalesPeriod
} from "../lib/sales-report";

type Page<Row> = PromiseLike<{ data: Row[] | null; error: unknown }>;

// The API returns at most 1000 rows per request, so read until a short page.
async function readAll<Row>(page: (from: number, to: number) => Page<Row>) {
  const rows: Row[] = [];

  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) {
      console.error("[SalesReportService] Query failed:", error);
      throw new AppError("INTERNAL_ERROR", "Failed to load the sales report", error);
    }

    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return rows;
  }
}

export async function getSalesReport(period: SalesPeriod, date: string) {
  const session = await createAuthService().requireSession();
  const isAdmin = session.roles.includes("admin");

  if (!isAdmin && !session.roles.includes("manager")) {
    throw new AppError("FORBIDDEN", "Only admins and managers can see sales reports");
  }

  const admin = createSupabaseAdminClient();
  // Platform admins see every company; managers only their own.
  const tenantId = isAdmin ? null : session.user.tenantId;
  const range = salesRange(period, date);
  // A day either side covers every store time zone; exact local dates are applied afterwards.
  const from = appDayStart(shiftDate(range.previousStart, -1)).toISOString();
  const to = appDayStart(shiftDate(range.end, 2)).toISOString();

  const [reports, stores, users, roles, assignments, forms] = await Promise.all([
    readAll((a, b) => {
      let query = admin
        .from("visit_reports")
        .select("id, promoter_user_id, store_id, status, checked_out_at, form_id, form_answers")
        .is("deleted_at", null)
        .neq("status", "draft")
        .gte("checked_out_at", from)
        .lt("checked_out_at", to);
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return query.order("id").range(a, b);
    }),
    readAll((a, b) => {
      let query = admin.from("retail_stores").select("id, name, country, is_active, deleted_at");
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return query.order("id").range(a, b);
    }),
    readAll((a, b) => {
      let query = admin.from("users").select("id, full_name, email, is_active, deleted_at");
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return query.order("id").range(a, b);
    }),
    readAll((a, b) => {
      let query = admin.from("user_role_assignments").select("user_id, role_id");
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return query.order("user_id").order("role_id").range(a, b);
    }),
    readAll((a, b) =>
      admin
        .from("place_promoter_assignments")
        .select("store_id, user_id")
        .order("store_id")
        .order("user_id")
        .range(a, b)
    ),
    readAll((a, b) => {
      let query = admin.from("survey_forms").select("id, schema_json");
      if (tenantId) query = query.eq("tenant_id", tenantId);
      return query.order("id").range(a, b);
    })
  ]);

  const labels = new Map(forms.map((form) => [form.id, extractSurveyLabels(form.schema_json)]));
  const expected = expectedPromoters(users, roles, assignments, stores);

  return buildSalesReport(
    {
      reports: reports.map((report) => ({
        promoterId: report.promoter_user_id,
        storeId: report.store_id,
        status: report.status,
        submittedAt: report.checked_out_at as string,
        answers: normalizeSurveyAnswers(report.form_answers),
        labels: (report.form_id && labels.get(report.form_id)) || {}
      })),
      stores,
      promoters: users.map((user) => ({ id: user.id, name: user.full_name || user.email })),
      expected
    },
    period,
    date
  );
}

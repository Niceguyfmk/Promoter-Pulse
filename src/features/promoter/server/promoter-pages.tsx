import "server-only";

import type { AppSession } from "@/core/auth/session";
import { createAttendanceService } from "@/features/attendance/server/attendance-service";
import { createVisitReportService } from "@/features/attendance/server/visit-report-service";
import { appDayKey, appPeriodRange } from "@/shared/time/app-time";

import { HistoryView, type HistoryFilters } from "../components/HistoryView";
import { TodayView } from "../components/TodayView";
import { minutesBetween } from "../lib";

export async function PromoterToday({ session }: { session: AppSession }) {
  const attendance = createAttendanceService();
  const [stores, activeVisit, reports] = await Promise.all([
    attendance.getStores(),
    attendance.getActiveWorkflowVisit(),
    createVisitReportService().listPromoterReports({})
  ]);

  const now = new Date();
  const today = appDayKey(now);
  const monthStart = appPeriodRange("month", now).start;
  const month = reports.filter(
    (report) => report.checked_out_at && new Date(report.checked_out_at) >= monthStart
  );

  return (
    <TodayView
      activeVisit={
        activeVisit
          ? {
              startedAt: activeVisit.started_at,
              storeId: activeVisit.store_id,
              storeName: activeVisit.retail_stores?.name || "Current store"
            }
          : null
      }
      firstName={session.user.fullName?.split(" ")[0] ?? ""}
      monthMinutes={month.reduce(
        (total, report) => total + minutesBetween(report.started_at, report.checked_out_at),
        0
      )}
      monthVisits={month.length}
      now={now}
      stores={stores
        .filter((store) => store.is_active !== false && !store.deleted_at)
        .map((store) => ({
          address: store.address,
          allowedRadiusMeters: store.allowed_radius_meters ?? store.geofence_radius_meters,
          id: store.id,
          latitude: store.latitude,
          longitude: store.longitude,
          name: store.name
        }))}
      todayVisits={month
        .filter((report) => appDayKey(new Date(report.checked_out_at!)) === today)
        .map((report) => ({
          checkedOutAt: report.checked_out_at,
          id: report.id,
          startedAt: report.started_at,
          status: report.status,
          storeName: report.retail_stores?.name || "Store"
        }))}
    />
  );
}

export async function PromoterHistory({
  filters,
  view
}: {
  filters: HistoryFilters;
  view: "visits" | "notes";
}) {
  const service = createVisitReportService();

  if (view === "notes") {
    return (
      <HistoryView
        filters={{}}
        notes={await service.listPromoterVoiceNotes()}
        view="notes"
        visits={[]}
      />
    );
  }

  const { status } = filters;
  const reports = await service.listPromoterReports({
    formName: filters.formName?.trim(),
    submittedDate: filters.submittedDate,
    status:
      status === "under-review" || status === "accepted" || status === "rejected" ? status : "all"
  });

  return (
    <HistoryView
      filters={filters}
      notes={[]}
      view="visits"
      visits={reports.map((report) => ({
        checkedOutAt: report.checked_out_at,
        formName: report.form_name,
        id: report.id,
        reviewNote: report.review_note,
        startedAt: report.started_at,
        status: report.status,
        storeId: report.store_id,
        storeName: report.retail_stores?.name || "Store"
      }))}
    />
  );
}

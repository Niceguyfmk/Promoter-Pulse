import type { Route } from "next";

import { LoadingLink } from "@/shared/loading";

import { formatLongDay, formatMinutes, formatTime, greeting, minutesBetween } from "../lib";
import { ShiftTimer } from "./ShiftTimer";
import { StoreCheckIn, type CheckInStore } from "./StoreCheckIn";

export type FinishedVisit = {
  checkedOutAt: string | null;
  id: string;
  startedAt: string;
  status: string;
  storeName: string;
};

export function TodayView({
  activeVisit,
  firstName,
  monthMinutes,
  monthVisits,
  now,
  stores,
  todayVisits
}: {
  activeVisit: { startedAt: string; storeId: string; storeName: string } | null;
  firstName: string;
  monthMinutes: number;
  monthVisits: number;
  now: Date;
  stores: CheckInStore[];
  todayVisits: FinishedVisit[];
}) {
  return (
    <main className="flex flex-col gap-0.5">
      <header className="bg-white px-4 py-3.5">
        <h1 className="font-[family-name:var(--font-pp-display)] text-[22px] font-bold">
          {greeting(now)}
          {firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="text-sm text-pp-muted">{formatLongDay(now)}</p>
      </header>

      {activeVisit ? (
        <>
          <section className="bg-pp-deep px-4 py-3 text-white">
            <p className="font-semibold">{activeVisit.storeName}</p>
            <p className="text-[13px] text-pp-soft">
              Checked in {formatTime(activeVisit.startedAt)}
            </p>
          </section>
          <section className="space-y-1 bg-pp-deep px-4 py-4 text-white">
            <p className="text-[13px] text-pp-soft">Time on shift</p>
            <ShiftTimer startedAt={activeVisit.startedAt} />
          </section>
          <LoadingLink
            className="flex min-h-24 items-center justify-between bg-pp-green px-4 text-2xl font-bold text-white"
            href={`/places/${activeVisit.storeId}` as Route}
          >
            Open shift
            <span aria-hidden="true">→</span>
          </LoadingLink>
          <p className="px-4 py-2.5 text-[13px]">
            Record voice notes, fill your form and check out from your shift.
          </p>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2.5 bg-pp-grey px-4 py-3.5 font-bold">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-pp-muted" />
            {todayVisits.length > 0
              ? "Checked out. Start another shift when you are ready."
              : "Not checked in"}
          </div>
          {stores.length > 0 ? (
            <StoreCheckIn stores={stores} />
          ) : (
            <section className="bg-white px-4 py-3.5">
              <h2 className="text-lg font-bold">No store assigned yet</h2>
              <p className="text-sm text-pp-muted">
                Your manager has not assigned you a store. Check back shortly.
              </p>
            </section>
          )}
        </>
      )}

      {todayVisits.length > 0 ? (
        <>
          <h2 className="px-4 pb-1.5 pt-3 text-[13px] font-bold">Today&apos;s shifts</h2>
          {todayVisits.map((visit) => (
            <div className="bg-white px-4 py-3" key={visit.id}>
              <p className="font-bold">
                {formatTime(visit.startedAt)}
                {visit.checkedOutAt ? ` to ${formatTime(visit.checkedOutAt)}` : ""} ·{" "}
                {visit.storeName}
              </p>
              <p className="text-[13px] text-pp-muted">
                {formatMinutes(minutesBetween(visit.startedAt, visit.checkedOutAt))} ·{" "}
                {visit.status === "accepted"
                  ? "Accepted"
                  : visit.status === "rejected"
                    ? "Rejected"
                    : "Under review"}
              </p>
            </div>
          ))}
        </>
      ) : null}

      <h2 className="px-4 pb-1.5 pt-3 text-[13px] font-bold">This month</h2>
      <div className="grid grid-cols-2 gap-0.5">
        <Stat label="Shifts" value={String(monthVisits)} />
        <Stat label="Time on shift" value={formatMinutes(monthMinutes)} />
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white px-4 py-3.5">
      <p className="text-[13px] font-semibold text-pp-green">{label}</p>
      <p className="font-[family-name:var(--font-pp-display)] text-2xl font-bold tabular-nums">
        {value}
      </p>
    </div>
  );
}

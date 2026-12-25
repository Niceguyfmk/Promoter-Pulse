import type { Route } from "next";

import { FormSubmitButton, LoadingLink } from "@/shared/loading";

import { formatDay, formatMinutes, formatTime, minutesBetween } from "../lib";

export type HistoryVisit = {
  checkedOutAt: string | null;
  formName: string | null;
  id: string;
  reviewNote: string | null;
  startedAt: string;
  status: string;
  storeId: string;
  storeName: string;
};

export type HistoryNote = {
  createdAt: string;
  durationSeconds: number;
  id: string;
  storeName: string;
  url: string;
};

export type HistoryFilters = {
  formName?: string | undefined;
  status?: string | undefined;
  submittedDate?: string | undefined;
};

const badges: Record<string, { className: string; label: string }> = {
  accepted: { className: "bg-pp-green text-white", label: "Accepted" },
  rejected: { className: "bg-pp-red text-white", label: "Rejected" },
  submitted: { className: "bg-pp-amber text-pp-ink", label: "Pending" }
};

export function HistoryView({
  filters,
  notes,
  view,
  visits
}: {
  filters: HistoryFilters;
  notes: HistoryNote[];
  view: "visits" | "notes";
  visits: HistoryVisit[];
}) {
  const filtered = Boolean(
    filters.formName || filters.submittedDate || (filters.status && filters.status !== "all")
  );

  return (
    <main className="flex flex-col gap-0.5">
      <header className="flex items-center justify-between gap-3 bg-white px-4 py-3.5">
        <h1 className="font-[family-name:var(--font-pp-display)] text-[22px] font-bold">History</h1>
        <LoadingLink
          className="flex min-h-11 items-center border-2 border-pp-ink px-3.5 text-sm font-bold"
          href={"/reports?tab=summary&summaryPeriod=day" as Route}
        >
          My summary
        </LoadingLink>
      </header>

      <nav aria-label="Show" className="grid grid-cols-2 gap-0.5">
        <Segment active={view === "visits"} href="/reports" label="Reports" />
        <Segment active={view === "notes"} href="/reports?view=notes" label="Voice notes" />
      </nav>

      {view === "notes" ? (
        notes.length > 0 ? (
          notes.map((note) => (
            <div className="space-y-2 bg-white px-4 py-3" key={note.id}>
              <p className="text-sm font-bold">
                {formatDay(note.createdAt)} · {formatTime(note.createdAt)} · {note.storeName}
              </p>
              <audio className="block h-10 w-full" controls preload="none" src={note.url}>
                <track kind="captions" />
              </audio>
            </div>
          ))
        ) : (
          <Empty text="No voice notes yet." />
        )
      ) : (
        <>
          <details className="bg-white" open={filtered}>
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-bold">
              Filter
            </summary>
            <form action="/reports" className="grid grid-cols-2 gap-2 px-4 pb-4">
              <input
                aria-label="Form name"
                className="col-span-2 h-12 border-2 border-pp-ink px-3"
                defaultValue={filters.formName ?? ""}
                name="formName"
                placeholder="Form name"
              />
              <input
                aria-label="Date submitted"
                className="h-12 min-w-0 border-2 border-pp-ink px-3"
                defaultValue={filters.submittedDate ?? ""}
                name="submittedDate"
                type="date"
              />
              <select
                aria-label="Status"
                className="h-12 border-2 border-pp-ink bg-white px-3"
                defaultValue={filters.status || "all"}
                name="status"
              >
                <option value="all">All statuses</option>
                <option value="under-review">Under review</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
              </select>
              <FormSubmitButton
                className="col-span-2 h-12 bg-pp-ink text-sm font-bold text-white"
                loadingLabel="Filtering..."
                type="submit"
              >
                Apply
              </FormSubmitButton>
            </form>
          </details>

          {visits.length > 0 ? (
            visits.map((visit) => {
              const badge = badges[visit.status] ?? badges.submitted!;

              return (
                <article className="bg-white" key={visit.id}>
                  <div className="flex items-stretch justify-between gap-3">
                    <div className="min-w-0 px-4 py-2.5">
                      <p className="font-bold">
                        {formatDay(visit.checkedOutAt ?? visit.startedAt)} · {visit.storeName}
                      </p>
                      <p className="text-[13px] text-pp-muted">
                        {visit.formName || "Daily Check-in"} · {formatTime(visit.startedAt)}
                        {visit.checkedOutAt ? ` to ${formatTime(visit.checkedOutAt)}` : ""} ·{" "}
                        {formatMinutes(minutesBetween(visit.startedAt, visit.checkedOutAt))}
                      </p>
                    </div>
                    <span
                      className={`flex w-24 shrink-0 items-center justify-center text-[13px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  {visit.status === "rejected" ? (
                    <div className="space-y-2 px-4 pb-3">
                      {visit.reviewNote ? (
                        <p className="text-sm text-pp-red">{visit.reviewNote}</p>
                      ) : null}
                      <LoadingLink
                        className="flex min-h-11 items-center justify-center border-2 border-pp-ink text-sm font-bold"
                        href={`/places/${visit.storeId}?reportId=${visit.id}` as Route}
                      >
                        Fix and resubmit
                      </LoadingLink>
                    </div>
                  ) : null}
                </article>
              );
            })
          ) : (
            <Empty text={filtered ? "No reports match these filters." : "No reports yet."} />
          )}
        </>
      )}
    </main>
  );
}

function Segment({ active, href, label }: { active: boolean; href: string; label: string }) {
  return (
    <LoadingLink
      aria-current={active ? "page" : undefined}
      className={`flex min-h-12 items-center justify-center text-sm font-bold ${active ? "bg-pp-ink text-white" : "bg-white"}`}
      href={href as Route}
    >
      {label}
    </LoadingLink>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="bg-white px-4 py-3.5 text-sm text-pp-muted">{text}</p>;
}

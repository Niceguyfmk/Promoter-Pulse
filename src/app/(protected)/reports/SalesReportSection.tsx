import type { Route } from "next";
import type { ReactNode } from "react";

import {
  localDate,
  percentChange,
  shiftDate,
  type SalesPeriod,
  type SalesReport,
  type SalesRow
} from "@/features/reports/lib/sales-report";
import { getSalesReport } from "@/features/reports/server/sales-report-service";
import { LoadingLink as Link } from "@/shared/loading";
import { APP_TIME_ZONE } from "@/shared/time/app-time";

export function salesParams(period: string | undefined, date: string | undefined) {
  const valid =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`));
  return {
    period: (period === "week" ? "week" : "day") as SalesPeriod,
    date: valid ? date : localDate(new Date(), APP_TIME_ZONE)
  };
}

const href = (period: SalesPeriod, date: string) =>
  `/reports?tab=sales&salesPeriod=${period}&salesDate=${date}` as Route;

function showDate(date: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`)
  );
}

function Change({ current, previous }: { current: number; previous: number }) {
  const percent = percentChange(current, previous);
  const diff = current - previous;
  const text =
    diff === 0
      ? "Same as week before"
      : `${diff > 0 ? "+" : ""}${diff}${percent === null ? " (from 0)" : ` (${percent > 0 ? "+" : ""}${percent.toFixed(0)}%)`} vs week before`;
  const tone = diff > 0 ? "text-success" : diff < 0 ? "text-danger" : "text-text-2";

  return <span className={`block text-xs ${tone}`}>{text}</span>;
}

function Figure({ current, previous }: { current: number; previous: number }) {
  return (
    <td className="px-4 py-3 text-right tabular-nums">
      <span className="font-semibold text-text">{current}</span>
      <Change current={current} previous={previous} />
    </td>
  );
}

function Table({
  title,
  columns,
  empty,
  emptyText = "No visits counted on these dates or a week earlier",
  children
}: {
  title: string;
  columns: string[];
  empty: boolean;
  emptyText?: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <h2 className="px-4 py-3 text-lg font-bold text-text">{title}</h2>
      {empty ? (
        <p className="border-t border-border px-4 py-6 text-sm text-text-2">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead className="bg-surface text-xs font-bold uppercase text-text-2">
              <tr>
                {columns.map((column, index) => (
                  <th className={`px-4 py-3 ${index ? "text-right" : "text-left"}`} key={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">{children}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Breakdown({ title, label, rows }: { title: string; label: string; rows: SalesRow[] }) {
  return (
    <Table
      columns={[label, "Core products", "Accessories", "Units by product"]}
      empty={rows.length === 0}
      title={title}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <td className="px-4 py-3 font-semibold text-text">{row.name}</td>
          <Figure current={row.current.core} previous={row.previous.core} />
          <Figure current={row.current.accessories} previous={row.previous.accessories} />
          <Figure current={row.current.units} previous={row.previous.units} />
        </tr>
      ))}
    </Table>
  );
}

export async function SalesReportSection({ period, date }: { period: SalesPeriod; date: string }) {
  return <SalesReportView date={date} report={await getSalesReport(period, date)} />;
}

export function SalesReportView({ report, date }: { report: SalesReport; date: string }) {
  const { period } = report;
  const step = period === "week" ? 7 : 1;
  const span = (start: string, end: string) =>
    start === end ? showDate(start) : `${showDate(start)} – ${showDate(end)}`;
  const inProgress = period === "week" && report.end >= localDate(new Date(), APP_TIME_ZONE);
  const cards = [
    ["Core products", report.totals.current.core, report.totals.previous.core],
    ["Accessories", report.totals.current.accessories, report.totals.previous.accessories],
    ["Units by product", report.totals.current.units, report.totals.previous.units],
    ["Visits counted", report.visits.current, report.visits.previous]
  ] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-medium text-text-2">
            {period === "week" ? "Weekly" : "Daily"} sales
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-text">
            {span(report.start, report.end)}
          </h1>
          <p className="mt-1 text-sm text-text-2">
            Compared with {span(report.previousStart, report.previousEnd)}.
            {inProgress
              ? " This week is still running, so it is compared with all seven days of the week before."
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
          {(["day", "week"] as const).map((value) => (
            <Link
              className={`rounded-xl px-4 py-2 ${value === period ? "bg-ink text-white" : "bg-card text-text-2"}`}
              href={href(value, date)}
              key={value}
            >
              {value === "day" ? "Daily" : "Weekly"}
            </Link>
          ))}
          <Link
            className="rounded-xl bg-card px-4 py-2"
            href={href(period, shiftDate(date, -step))}
          >
            Previous
          </Link>
          <Link className="rounded-xl bg-card px-4 py-2" href={href(period, shiftDate(date, step))}>
            Next
          </Link>
          <form className="flex gap-2">
            <input name="tab" type="hidden" value="sales" />
            <input name="salesPeriod" type="hidden" value={period} />
            <input
              aria-label="Report date"
              className="h-10 rounded-xl border border-border px-3"
              defaultValue={date}
              key={date}
              name="salesDate"
              type="date"
            />
            <button className="rounded-xl bg-ink px-4 text-white" type="submit">
              Show
            </button>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(([label, current, previous]) => (
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" key={label}>
            <p className="text-sm text-text-2">{label}</p>
            <p className="text-3xl font-semibold tabular-nums text-text">{current}</p>
            <Change current={current} previous={previous} />
          </div>
        ))}
      </div>

      <Table
        columns={["Promoter", "Assigned stores"]}
        empty={false}
        title={`Not submitted (${report.missing.length})`}
      >
        {report.missing.length === 0 ? (
          <tr>
            <td className="px-4 py-3 text-text-2" colSpan={2}>
              Every assigned promoter submitted
            </td>
          </tr>
        ) : (
          report.missing.map((promoter) => (
            <tr key={promoter.id}>
              <td className="px-4 py-3 font-semibold text-text">
                {promoter.name}
                {promoter.rejected ? (
                  <span className="block text-xs font-medium text-danger">
                    {promoter.rejected} rejected visit{promoter.rejected > 1 ? "s" : ""}
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3 text-right text-text-2">{promoter.stores.join(", ")}</td>
            </tr>
          ))
        )}
      </Table>

      <Breakdown label="Promoter" rows={report.byPromoter} title="By promoter" />
      <Breakdown label="Store" rows={report.byStore} title="By store" />

      <Table
        columns={["Product", "Units"]}
        emptyText="No product entries on these dates or a week earlier"
        empty={report.byProduct.length === 0}
        title="By product"
      >
        {report.byProduct.map((row) => (
          <tr key={row.name}>
            <td className="px-4 py-3 font-semibold text-text">{row.name}</td>
            <Figure current={row.current} previous={row.previous} />
          </tr>
        ))}
      </Table>

      <p className="text-xs leading-5 text-text-2">
        Only submitted and accepted visits count, on the date in the store&apos;s local time (India
        or Dubai). Core products and accessories are the two totals on the form. Units by product
        come from the product list. They can cover the same sales, so don&apos;t add them together.
        Not submitted is based on who is assigned to each store today.
        {report.storesWithoutCountry.length
          ? ` These stores have no country, so they use Dubai time: ${report.storesWithoutCountry.join(", ")}.`
          : ""}
      </p>
    </div>
  );
}

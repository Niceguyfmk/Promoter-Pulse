// Pure calculations for the daily and weekly sales reports. No database access here.
//
// Two kinds of figures are kept apart so the same sale is never counted twice:
// - the form's category totals ("Daily Sales - Core Products" / "- Accessories")
// - the per-product rows of the product table

export type SalesPeriod = "day" | "week";

export type SalesReportInput = {
  reports: Array<{
    promoterId: string;
    storeId: string;
    status: string;
    submittedAt: string;
    answers: Record<string, unknown>;
    /** Question name -> question title for the report's form. */
    labels: Record<string, string>;
  }>;
  stores: Array<{ id: string; name: string; country: string | null }>;
  promoters: Array<{ id: string; name: string }>;
  /** Promoters who are expected to submit: active and assigned to an active store. */
  expected: Array<{ promoterId: string; storeIds: string[] }>;
};

export type Totals = { core: number; accessories: number; units: number };
export type SalesRow = { id: string; name: string; current: Totals; previous: Totals };
export type ProductRow = { name: string; current: number; previous: number };
export type MissingPromoter = { id: string; name: string; stores: string[]; rejected: number };

export type SalesReport = {
  period: SalesPeriod;
  /** Local calendar dates, both inclusive. */
  start: string;
  end: string;
  previousStart: string;
  previousEnd: string;
  visits: { current: number; previous: number };
  totals: { current: Totals; previous: Totals };
  byPromoter: SalesRow[];
  byStore: SalesRow[];
  byProduct: ProductRow[];
  missing: MissingPromoter[];
  storesWithoutCountry: string[];
};

const DEFAULT_TIME_ZONE = "Asia/Dubai";

/** Both countries in use have a single time zone. Anything else falls back to Dubai. */
export function storeTimeZone(country: string | null) {
  const value = (country ?? "").trim().toLowerCase();
  if (["india", "in"].includes(value)) return "Asia/Kolkata";
  return DEFAULT_TIME_ZONE;
}

export function localDate(instant: string | Date, timeZone: string) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(instant));
}

export function shiftDate(date: string, days: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** A day, or the Monday-to-Sunday week holding `date`, plus the same span one week earlier. */
export function salesRange(period: SalesPeriod, date: string) {
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = period === "week" ? shiftDate(date, -weekday) : date;
  const end = period === "week" ? shiftDate(start, 6) : date;
  return { start, end, previousStart: shiftDate(start, -7), previousEnd: shiftDate(end, -7) };
}

export function percentChange(current: number, previous: number) {
  return previous === 0 ? null : ((current - previous) / previous) * 100;
}

function toCount(value: unknown) {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function answerByTitle(
  answers: Record<string, unknown>,
  labels: Record<string, string>,
  title: string
) {
  return Object.entries(answers).reduce(
    (total, [key, value]) =>
      normalize(labels[key] ?? key) === title ? total + toCount(value) : total,
    0
  );
}

export function productLines(answers: Record<string, unknown>) {
  const rows = Array.isArray(answers.productSales) ? answers.productSales : [];
  return rows.flatMap((row) => {
    const item = (row ?? {}) as { product?: unknown; quantity?: unknown };
    const quantity = toCount(item.quantity);
    return typeof item.product === "string" && item.product && quantity
      ? [{ product: item.product, quantity }]
      : [];
  });
}

const emptyTotals = (): Totals => ({ core: 0, accessories: 0, units: 0 });

function addTotals(target: Totals, source: Totals) {
  target.core += source.core;
  target.accessories += source.accessories;
  target.units += source.units;
}

/** Active promoters (not managers or admins) assigned to at least one open store. */
export function expectedPromoters(
  users: Array<{ id: string; is_active: boolean; deleted_at: string | null }>,
  roles: Array<{ user_id: string; role_id: string }>,
  assignments: Array<{ user_id: string; store_id: string }>,
  stores: Array<{ id: string; is_active: boolean; deleted_at: string | null }>
) {
  const openStores = new Set(
    stores.filter((store) => store.is_active && !store.deleted_at).map((store) => store.id)
  );
  const managers = new Set(
    roles.filter((role) => role.role_id !== "promoter").map((role) => role.user_id)
  );
  const promoters = new Set(
    roles
      .filter((role) => role.role_id === "promoter" && !managers.has(role.user_id))
      .map((role) => role.user_id)
  );

  return users
    .filter((user) => user.is_active && !user.deleted_at && promoters.has(user.id))
    .map((user) => ({
      promoterId: user.id,
      storeIds: assignments
        .filter((item) => item.user_id === user.id && openStores.has(item.store_id))
        .map((item) => item.store_id)
    }))
    .filter((entry) => entry.storeIds.length > 0);
}

export function buildSalesReport(
  input: SalesReportInput,
  period: SalesPeriod,
  date: string
): SalesReport {
  const range = salesRange(period, date);
  const stores = new Map(input.stores.map((store) => [store.id, store]));
  const names = new Map(input.promoters.map((promoter) => [promoter.id, promoter.name]));
  const totals = { current: emptyTotals(), previous: emptyTotals() };
  const visits = { current: 0, previous: 0 };
  const byPromoter = new Map<string, SalesRow>();
  const byStore = new Map<string, SalesRow>();
  const byProduct = new Map<string, ProductRow>();
  const submitted = new Set<string>();
  const rejected = new Map<string, number>();

  const rowFor = (map: Map<string, SalesRow>, id: string, name: string) => {
    let row = map.get(id);
    if (!row) {
      row = { id, name, current: emptyTotals(), previous: emptyTotals() };
      map.set(id, row);
    }
    return row;
  };

  for (const report of input.reports) {
    const store = stores.get(report.storeId);
    const day = localDate(report.submittedAt, storeTimeZone(store?.country ?? null));
    const bucket =
      day >= range.start && day <= range.end
        ? "current"
        : day >= range.previousStart && day <= range.previousEnd
          ? "previous"
          : null;

    if (!bucket) continue;

    // Rejected and draft visits never count towards sales.
    if (report.status !== "submitted" && report.status !== "accepted") {
      if (bucket === "current" && report.status === "rejected") {
        rejected.set(report.promoterId, (rejected.get(report.promoterId) ?? 0) + 1);
      }
      continue;
    }

    const lines = productLines(report.answers);
    const amounts: Totals = {
      core: answerByTitle(report.answers, report.labels, "daily sales core products"),
      accessories: answerByTitle(report.answers, report.labels, "daily sales accessories"),
      units: lines.reduce((sum, line) => sum + line.quantity, 0)
    };

    visits[bucket] += 1;
    if (bucket === "current") submitted.add(report.promoterId);
    addTotals(totals[bucket], amounts);
    addTotals(
      rowFor(byPromoter, report.promoterId, names.get(report.promoterId) ?? "Unknown promoter")[
        bucket
      ],
      amounts
    );
    addTotals(rowFor(byStore, report.storeId, store?.name ?? "Unknown store")[bucket], amounts);

    for (const line of lines) {
      const row = byProduct.get(line.product) ?? { name: line.product, current: 0, previous: 0 };
      row[bucket] += line.quantity;
      byProduct.set(line.product, row);
    }
  }

  const byName = <T extends { name: string }>(rows: Iterable<T>) =>
    [...rows].sort((a, b) => a.name.localeCompare(b.name));

  const missing = byName(
    input.expected
      .filter((entry) => !submitted.has(entry.promoterId))
      .map((entry) => ({
        id: entry.promoterId,
        name: names.get(entry.promoterId) ?? "Unknown promoter",
        stores: entry.storeIds.map((id) => stores.get(id)?.name ?? "Unknown store"),
        rejected: rejected.get(entry.promoterId) ?? 0
      }))
  );

  return {
    period,
    ...range,
    visits,
    totals,
    byPromoter: byName(byPromoter.values()),
    byStore: byName(byStore.values()),
    byProduct: byName(byProduct.values()),
    missing,
    storesWithoutCountry: input.stores.filter((s) => !s.country?.trim()).map((s) => s.name)
  };
}

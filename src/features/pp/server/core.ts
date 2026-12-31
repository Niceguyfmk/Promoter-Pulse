import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { AppError } from "@/core/errors/app-error";
import { createAuthService } from "@/features/auth/server/app-auth-service";
import { createSupabaseAdminClient } from "@/shared/supabase/server";
import { addDays, appDayKey, appDayStart } from "@/shared/time/app-time";

import type { AppData, Break, Person, Sale, Shift, Store, Target, VoiceNote } from "../types";

export const SELFIE_BUCKET = "shift-selfies";
export const NOTE_BUCKET = "shift-voice-notes";
export const DEFAULT_RADIUS = 150;

export type Context = {
  canEdit: boolean;
  db: SupabaseClient;
  email: string;
  isAdmin: boolean;
  name: string;
  tenantId: string;
  userId: string;
};

export async function context(): Promise<Context> {
  const session = await createAuthService().requireSession();
  const isAdmin = session.roles.includes("admin");

  return {
    canEdit: isAdmin || session.roles.includes("manager"),
    // The new tables are not in the generated types. Every query below filters by company itself.
    db: createSupabaseAdminClient() as unknown as SupabaseClient,
    email: session.user.email,
    isAdmin,
    name: session.user.fullName || session.user.email,
    tenantId: session.user.tenantId,
    userId: session.user.id
  };
}

export async function manager() {
  const ctx = await context();
  if (!ctx.canEdit) throw new AppError("FORBIDDEN", "Only managers can do this");
  return ctx;
}

export function must<T>(result: { data: T; error: { message: string } | null }) {
  if (result.error) {
    console.error("[pp] Database error:", result.error);
    throw new AppError("INTERNAL_ERROR", "Could not reach your data. Try again.", result.error);
  }
  return result.data;
}

export const monthStart = () => `${appDayKey(new Date()).slice(0, 7)}-01`;

export const defaultTarget: Target = {
  dailyTarget: 0,
  monthlyTarget: 0,
  shiftEnd: "19:00",
  shiftStart: "10:00"
};

type ShiftRow = {
  auto: boolean;
  auto_reason: string;
  breaks: Break[];
  check_in_at: string;
  check_out_at: string | null;
  distance_meters: number | null;
  dsr_submitted_at: string | null;
  dsr_text: string | null;
  dsr_units: number | null;
  dsr_value: number | null;
  id: string;
  selfie_path: string | null;
  shift_end: string;
  store_id: string;
  store_name: string;
  user_id: string;
  work_date: string;
};

type SaleRow = {
  added_reason?: string | null;
  created_at: string;
  id: string;
  name: string;
  price: number;
  qty: number;
  rate: number;
  shift_id: string;
  status: Sale["status"];
  user_id: string;
  work_date: string;
};

export async function signed(ctx: Context, bucket: string, paths: string[]) {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;

  const { data, error } = await ctx.db.storage.from(bucket).createSignedUrls(paths, 60 * 60 * 6);
  if (error) console.error("[pp] Could not sign files:", error);

  for (const item of data ?? []) {
    if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

const toShift = (row: ShiftRow, selfies: Map<string, string>): Shift => ({
  auto: row.auto,
  autoReason: row.auto_reason,
  breaks: row.breaks ?? [],
  checkInAt: Date.parse(row.check_in_at),
  checkOutAt: row.check_out_at ? Date.parse(row.check_out_at) : null,
  date: row.work_date,
  distance: row.distance_meters,
  dsr: row.dsr_submitted_at
    ? {
        submittedAt: Date.parse(row.dsr_submitted_at),
        text: row.dsr_text ?? "",
        units: row.dsr_units ?? 0,
        value: Number(row.dsr_value ?? 0)
      }
    : null,
  id: row.id,
  selfieUrl: row.selfie_path ? (selfies.get(row.selfie_path) ?? null) : null,
  storeId: row.store_id,
  storeName: row.store_name
});

const toSale = (row: SaleRow): Sale => ({
  addedReason: row.added_reason ?? null,
  date: row.work_date,
  id: row.id,
  name: row.name,
  price: Number(row.price),
  qty: row.qty,
  rate: Number(row.rate),
  shiftId: row.shift_id,
  status: row.status,
  time: Date.parse(row.created_at)
});

const toNote = (row: Record<string, string | number>, urls: Map<string, string>): VoiceNote => ({
  date: row.work_date as string,
  id: row.id as string,
  seconds: Number(row.seconds),
  shiftId: row.shift_id as string,
  time: Date.parse(row.created_at as string),
  url: urls.get(row.path as string) ?? ""
});

export async function closeShift(
  ctx: Context,
  shift: { breaks: Break[]; id: string },
  at: number,
  auto: boolean,
  reason = ""
) {
  must(
    await ctx.db
      .from("pp_shifts")
      .update({
        check_out_at: new Date(at).toISOString(),
        auto,
        auto_reason: reason,
        breaks: (shift.breaks ?? []).map((item) => ({ ...item, e: item.e ?? at }))
      })
      .eq("id", shift.id)
      .eq("tenant_id", ctx.tenantId)
      .is("check_out_at", null)
  );
}

/** Checks out shifts left open: 30 minutes after shift end, or at the end of the day. */
export async function closeOverdue(ctx: Context) {
  const open = must(
    await ctx.db
      .from("pp_shifts")
      .select("id, breaks, work_date, shift_end, check_in_at")
      .eq("tenant_id", ctx.tenantId)
      .is("check_out_at", null)
  ) as Array<Pick<ShiftRow, "id" | "breaks" | "work_date" | "shift_end" | "check_in_at">>;

  let closed = 0;
  for (const row of open) {
    const dayEnd = addDays(appDayStart(row.work_date), 1).getTime() - 60_000;
    const end = /^\d{2}:\d{2}$/.test(row.shift_end)
      ? Date.parse(`${row.work_date}T${row.shift_end}:00+04:00`)
      : 0;
    const usesEnd = end > Date.parse(row.check_in_at);
    const at = usesEnd ? end : dayEnd;

    if (Date.now() >= (usesEnd ? end + 30 * 60_000 : dayEnd)) {
      await closeShift(ctx, row, at, true, "shift time ended");
      closed += 1;
    }
  }
  return closed;
}

/** The database hands out at most 1000 rows at a time, so reads them all in pages. */
export async function everyRow<T>(
  page: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>
) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const next = must(await page(from, from + 999)) as T[];
    rows.push(...next);
    if (next.length < 1000) return rows;
  }
}

/** This month's approved sales value per store, from every promoter. */
async function storeRevenue(ctx: Context, since: string) {
  const sales = await everyRow<{ price: number; qty: number; pp_shifts: { store_id: string } }>(
    (from, to) =>
      ctx.db
        .from("pp_sales")
        .select("qty, price, pp_shifts!inner(store_id)")
        .eq("tenant_id", ctx.tenantId)
        .eq("status", "verified")
        .gte("work_date", since)
        .order("id")
        .range(from, to)
  );
  const totals = new Map<string, number>();
  for (const sale of sales) {
    const id = sale.pp_shifts.store_id;
    totals.set(id, Math.round(((totals.get(id) ?? 0) + sale.qty * sale.price) * 100) / 100);
  }
  return totals;
}

export async function loadStores(ctx: Context): Promise<Store[]> {
  const rows = must(
    await ctx.db
      .from("retail_stores")
      .select(
        "id, name, address, latitude, longitude, allowed_radius_meters, pp_store_targets(revenue_target, bonus)"
      )
      .eq("tenant_id", ctx.tenantId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name")
  ) as unknown as Array<Record<string, unknown>>;

  return rows.map((row) => {
    const embedded = row.pp_store_targets as unknown;
    const target = (Array.isArray(embedded) ? embedded[0] : embedded) as
      | Record<string, number>
      | null
      | undefined;

    return {
      address: (row.address as string | null) ?? "",
      bonus: Number(target?.bonus ?? 0),
      id: row.id as string,
      latitude: row.latitude == null ? null : Number(row.latitude),
      longitude: row.longitude == null ? null : Number(row.longitude),
      name: row.name as string,
      radius: Number(row.allowed_radius_meters) || DEFAULT_RADIUS,
      revenueTarget: Number(target?.revenue_target ?? 0),
      // Added up from sales in loadApp.
      revenueToDate: 0
    };
  });
}

const toTarget = (row: Record<string, unknown> | null | undefined): Target =>
  row
    ? {
        dailyTarget: Number(row.daily_target),
        monthlyTarget: Number(row.monthly_target),
        shiftEnd: row.shift_end as string,
        shiftStart: row.shift_start as string
      }
    : defaultTarget;

export async function loadApp(ctx: Context): Promise<AppData> {
  // Runs beside the reads. In the rare case it closes a shift, read again.
  const overdue = closeOverdue(ctx);
  const since = monthStart();

  const [stores, assigned, target, products, shifts, sales, notes, settings, consent] =
    await Promise.all([
      loadStores(ctx),
      ctx.db.from("place_promoter_assignments").select("store_id").eq("user_id", ctx.userId),
      ctx.db.from("pp_promoter_targets").select("*").eq("user_id", ctx.userId).maybeSingle(),
      ctx.db
        .from("pp_products")
        .select("id, name, price, rate")
        .eq("tenant_id", ctx.tenantId)
        .is("deleted_at", null)
        .order("name"),
      ctx.db
        .from("pp_shifts")
        .select("*")
        .eq("user_id", ctx.userId)
        .or(`work_date.gte.${since},check_out_at.is.null`)
        .order("check_in_at"),
      ctx.db
        .from("pp_sales")
        .select("*")
        .eq("user_id", ctx.userId)
        .gte("work_date", since)
        .order("created_at"),
      ctx.db
        .from("pp_voice_notes")
        .select("*")
        .eq("user_id", ctx.userId)
        .gte("work_date", since)
        .order("created_at", { ascending: false }),
      ctx.db
        .from("pp_settings")
        .select("incentive_gate")
        .eq("tenant_id", ctx.tenantId)
        .maybeSingle(),
      ctx.db.from("pp_consents").select("user_id").eq("user_id", ctx.userId).maybeSingle()
    ]);

  if (await overdue) return loadApp(ctx);
  const revenue = await storeRevenue(ctx, since);
  const shiftRows = must(shifts) as ShiftRow[];
  const noteRows = must(notes) as Array<Record<string, string | number>>;
  const [selfies, audio] = await Promise.all([
    signed(
      ctx,
      SELFIE_BUCKET,
      shiftRows.flatMap((row) => row.selfie_path ?? [])
    ),
    signed(
      ctx,
      NOTE_BUCKET,
      noteRows.map((row) => row.path as string)
    )
  ]);
  const mine = new Set((must(assigned) as Array<{ store_id: string }>).map((row) => row.store_id));

  return {
    canEdit: ctx.canEdit,
    consented: Boolean(must(consent)),
    gate: (must(settings) as { incentive_gate: boolean } | null)?.incentive_gate ?? true,
    isAdmin: ctx.isAdmin,
    me: { email: ctx.email, id: ctx.userId, name: ctx.name },
    myStoreIds: stores.filter((store) => mine.has(store.id)).map((store) => store.id),
    notes: noteRows.map((row) => toNote(row, audio)),
    products: (must(products) as Array<Record<string, unknown>>).map((row) => ({
      id: row.id as string,
      name: row.name as string,
      price: Number(row.price),
      rate: Number(row.rate)
    })),
    sales: (must(sales) as SaleRow[]).map(toSale),
    shifts: shiftRows.map((row) => toShift(row, selfies)),
    stores: stores.map((store) => ({ ...store, revenueToDate: revenue.get(store.id) ?? 0 })),
    target: toTarget(must(target) as Record<string, unknown> | null),
    today: appDayKey(new Date())
  };
}

/** The team's month (YYYY-MM, this month by default). */
export async function loadTeam(ctx: Context, month?: string): Promise<Person[]> {
  const since = month ? `${month}-01` : monthStart();
  const [year, number] = since.split("-").map(Number) as [number, number];
  const until = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
  const today = appDayKey(new Date());
  const users = must(
    await ctx.db
      .from("users")
      .select("id, email, full_name, is_active, deleted_at")
      .eq("tenant_id", ctx.tenantId)
      .order("full_name")
  ) as Array<{
    deleted_at: string | null;
    email: string;
    full_name: string | null;
    id: string;
    is_active: boolean;
  }>;
  const ids = users.map((user) => user.id);
  const [roles, assignments, targets, shifts, sales, notes] = await Promise.all([
    ctx.db.from("user_role_assignments").select("user_id, role_id").in("user_id", ids),
    ctx.db.from("place_promoter_assignments").select("user_id, store_id").in("user_id", ids),
    ctx.db.from("pp_promoter_targets").select("*").in("user_id", ids),
    ctx.db
      .from("pp_shifts")
      .select("*")
      .eq("tenant_id", ctx.tenantId)
      .gte("work_date", since)
      .lt("work_date", until)
      .order("check_in_at"),
    ctx.db
      .from("pp_sales")
      .select("*")
      .eq("tenant_id", ctx.tenantId)
      .gte("work_date", since)
      .lt("work_date", until)
      .order("created_at"),
    ctx.db
      .from("pp_voice_notes")
      .select("*")
      .eq("tenant_id", ctx.tenantId)
      .gte("work_date", since)
      .lt("work_date", until)
      .order("created_at")
  ]);
  const shiftRows = must(shifts) as ShiftRow[];
  const saleRows = must(sales) as SaleRow[];
  const roleRows = must(roles) as Array<{ role_id: string; user_id: string }>;
  const assignmentRows = must(assignments) as Array<{ store_id: string; user_id: string }>;
  const targetRows = must(targets) as Array<Record<string, unknown>>;
  const noteRows = must(notes) as Array<Record<string, string | number>>;
  const [selfies, audio] = await Promise.all([
    signed(
      ctx,
      SELFIE_BUCKET,
      shiftRows.flatMap((row) => row.selfie_path ?? [])
    ),
    signed(
      ctx,
      NOTE_BUCKET,
      noteRows.map((row) => row.path as string)
    )
  ]);

  // Someone who has left still appears in the months they worked.
  return users
    .filter(
      (user) =>
        shiftRows.some((row) => row.user_id === user.id) ||
        (user.is_active &&
          !user.deleted_at &&
          roleRows.some((row) => row.user_id === user.id && row.role_id === "promoter"))
    )
    .map((user) => {
      const own = shiftRows.filter((row) => row.user_id === user.id);

      return {
        dsrDates: own.flatMap((row) => (row.dsr_submitted_at ? [row.work_date] : [])),
        email: user.email,
        id: user.id,
        name: user.full_name || user.email,
        notes: noteRows.filter((row) => row.user_id === user.id).map((row) => toNote(row, audio)),
        reports: own
          .filter((row) => row.check_out_at)
          .reverse()
          .map((row) => toShift(row, selfies)),
        sales: saleRows.filter((row) => row.user_id === user.id).map(toSale),
        storeIds: assignmentRows
          .filter((row) => row.user_id === user.id)
          .map((row) => row.store_id),
        target: toTarget(targetRows.find((row) => row.user_id === user.id)),
        todayShifts: own
          .filter((row) => row.work_date === today)
          .map((row) => toShift(row, selfies))
      };
    });
}

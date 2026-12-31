"use server";

import { AppError, isAppError } from "@/core/errors/app-error";
import { calculateHaversineDistanceMeters } from "@/shared/location/distance";
import { appDayKey } from "@/shared/time/app-time";

import {
  counted,
  dayLabel,
  FULL_SHIFT_SECONDS,
  hm,
  hours,
  money,
  span,
  totals,
  workedSeconds
} from "../lib";
import type { ReportSale } from "../report";
import type {
  AppData,
  MissedSale,
  ShiftChoice,
  Break,
  ImportPlan,
  Person,
  ProductInput,
  Result,
  StoreInput,
  Target
} from "../types";
import { MISSED_SALE_REASONS } from "../types";
import {
  closeShift,
  context,
  type Context,
  everyRow,
  loadApp,
  loadStores,
  loadTeam,
  manager,
  must,
  NOTE_BUCKET,
  SELFIE_BUCKET
} from "./core";

const fail = (message: string) => new AppError("VALIDATION_ERROR", message);

async function run<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { data: await work(), error: null };
  } catch (error) {
    if (!isAppError(error)) console.error("[pp] Action failed:", error);
    return {
      data: null,
      error: isAppError(error) ? error.message : "Something went wrong. Try again."
    };
  }
}

/** Runs a change, then returns the promoter's fresh data. */
const mine = (work: (ctx: Context) => Promise<void>) =>
  run<AppData>(async () => {
    const ctx = await context();
    await work(ctx);
    return loadApp(ctx);
  });

type Managed = { app: AppData; team: Person[] };

const managed = (work: (ctx: Context) => Promise<void>) =>
  run<Managed>(async () => {
    const ctx = await manager();
    await work(ctx);
    const [app, team] = await Promise.all([loadApp(ctx), loadTeam(ctx)]);
    return { app, team };
  });

async function openShift(ctx: Context) {
  return must(
    await ctx.db
      .from("pp_shifts")
      .select("id, breaks, store_id, check_in_at")
      .eq("user_id", ctx.userId)
      .is("check_out_at", null)
      .maybeSingle()
  ) as { breaks: Break[]; check_in_at: string; id: string; store_id: string } | null;
}

async function upload(ctx: Context, bucket: string, file: File, types: string[], ext: string) {
  if (file.size === 0 || file.size > 8 * 1024 * 1024) throw fail("That file is too large.");
  const type = file.type.split(";")[0] ?? "";
  if (!types.includes(type)) throw fail("This file format cannot be saved.");

  const { data } = await ctx.db.storage.getBucket(bucket);
  if (!data) await ctx.db.storage.createBucket(bucket, { public: false });

  const path = `${ctx.tenantId}/${ctx.userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await ctx.db.storage.from(bucket).upload(path, file, { contentType: type });
  if (error) {
    console.error("[pp] Upload failed:", error);
    throw new AppError("INTERNAL_ERROR", "Could not upload. Check your connection.");
  }
  return path;
}

export async function agree() {
  return mine(async (ctx) => {
    must(await ctx.db.from("pp_consents").upsert({ user_id: ctx.userId }));
  });
}

export async function checkIn(form: FormData) {
  return mine(async (ctx) => {
    const storeId = String(form.get("storeId"));
    const latitude = Number(form.get("latitude"));
    const longitude = Number(form.get("longitude"));
    const accuracy = Number(form.get("accuracy"));
    const selfie = form.get("selfie");

    if (![latitude, longitude, accuracy].every(Number.isFinite)) throw fail("No GPS position.");
    if (!(selfie instanceof File)) throw fail("Take your selfie first.");
    if (accuracy > 100) throw fail("Your GPS signal is too weak. Move and try again.");

    const [stores, assigned, consent, target] = await Promise.all([
      loadStores(ctx),
      ctx.db
        .from("place_promoter_assignments")
        .select("store_id")
        .eq("user_id", ctx.userId)
        .eq("store_id", storeId)
        .maybeSingle(),
      ctx.db.from("pp_consents").select("user_id").eq("user_id", ctx.userId).maybeSingle(),
      ctx.db.from("pp_promoter_targets").select("shift_end").eq("user_id", ctx.userId).maybeSingle()
    ]);
    const store = stores.find((item) => item.id === storeId);

    if (!must(consent)) throw fail("Please agree to the check-in notice first.");
    if (!store || !must(assigned)) throw fail("This store is not assigned to you.");
    if (store.latitude == null || store.longitude == null) {
      throw fail("This store has no location yet. Ask your manager.");
    }

    const distance = calculateHaversineDistanceMeters(
      { latitude, longitude },
      { latitude: store.latitude, longitude: store.longitude }
    );
    if (distance > store.radius) throw fail("You are outside the store area.");
    if (await openShift(ctx)) throw fail("You are already checked in.");

    const path = await upload(ctx, SELFIE_BUCKET, selfie, ["image/jpeg"], "jpg");

    must(
      await ctx.db.from("pp_shifts").insert({
        tenant_id: ctx.tenantId,
        user_id: ctx.userId,
        store_id: store.id,
        store_name: store.name,
        work_date: appDayKey(new Date()),
        shift_end: (must(target) as { shift_end: string } | null)?.shift_end ?? "19:00",
        selfie_path: path,
        latitude,
        longitude,
        distance_meters: Math.round(distance)
      })
    );
  });
}

export async function checkOut() {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    if (shift) await closeShift(ctx, shift, Date.now(), false);
  });
}

/** How far a reported position is from the shift's store, or null if the store has no location. */
async function fromStore(ctx: Context, storeId: string, latitude: number, longitude: number) {
  const store = (await loadStores(ctx)).find((item) => item.id === storeId);
  if (!store || store.latitude == null || store.longitude == null) return null;

  const distance = calculateHaversineDistanceMeters(
    { latitude, longitude },
    { latitude: store.latitude, longitude: store.longitude }
  );
  return { distance, inside: distance <= store.radius };
}

/**
 * The phone reports it has left the store. The position is checked again here. A short shift
 * goes on an automatic break, a full one is checked out.
 */
export async function leftStore(latitude: number, longitude: number) {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    if (!shift || shift.breaks.some((item) => !item.e)) return;

    const place = await fromStore(ctx, shift.store_id, latitude, longitude);
    if (!place || place.inside) return;

    const now = Date.now();
    const worked = workedSeconds(
      { breaks: shift.breaks, checkInAt: Date.parse(shift.check_in_at), checkOutAt: null },
      now
    );
    if (worked >= FULL_SHIFT_SECONDS) {
      await closeShift(ctx, shift, now, true, "left the store area");
      return;
    }
    const breaks = [...shift.breaks, { a: true, s: now, e: null }];
    must(await ctx.db.from("pp_shifts").update({ breaks }).eq("id", shift.id));
  });
}

/** The phone reports it is back. Ends an automatic break, never one the promoter started. */
export async function backInStore(latitude: number, longitude: number) {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    if (!shift || !shift.breaks.some((item) => item.a && !item.e)) return;

    const place = await fromStore(ctx, shift.store_id, latitude, longitude);
    if (!place?.inside) return;

    const breaks = shift.breaks.map((item) => (item.e ? item : { ...item, e: Date.now() }));
    must(await ctx.db.from("pp_shifts").update({ breaks }).eq("id", shift.id));
  });
}

export async function toggleBreak() {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    if (!shift) return;

    const breaks = shift.breaks.map((item) => ({ ...item }));
    const running = breaks.find((item) => !item.e);
    if (running) running.e = Date.now();
    else breaks.push({ s: Date.now(), e: null });

    must(await ctx.db.from("pp_shifts").update({ breaks }).eq("id", shift.id));
  });
}

export async function addSale(productId: string, qty: number) {
  return mine(async (ctx) => {
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw fail("Choose a quantity.");
    const shift = await openShift(ctx);
    if (!shift) throw fail("Check in before you add sales.");

    const product = must(
      await ctx.db
        .from("pp_products")
        .select("id, name, price, rate")
        .eq("id", productId)
        .eq("tenant_id", ctx.tenantId)
        .is("deleted_at", null)
        .maybeSingle()
    ) as { id: string; name: string; price: number; rate: number } | null;
    if (!product) throw fail("That product is no longer available.");

    must(
      await ctx.db.from("pp_sales").insert({
        tenant_id: ctx.tenantId,
        user_id: ctx.userId,
        shift_id: shift.id,
        product_id: product.id,
        work_date: appDayKey(new Date()),
        name: product.name,
        price: product.price,
        rate: product.rate,
        qty
      })
    );
  });
}

export async function removeSale(id: string) {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    if (!shift) throw fail("This sale can no longer be removed.");
    must(
      await ctx.db
        .from("pp_sales")
        .delete()
        .eq("id", id)
        .eq("user_id", ctx.userId)
        .eq("shift_id", shift.id)
        .eq("status", "pending")
    );
  });
}

export async function submitDsr(shiftId: string) {
  return mine(async (ctx) => {
    const data = await loadApp(ctx);
    const shift = data.shifts.find((item) => item.id === shiftId);
    if (!shift || !shift.checkOutAt) throw fail("Check out before you submit the DSR.");
    if (shift.dsr) return;

    const sales = counted(data.sales.filter((item) => item.shiftId === shift.id));
    const total = totals(sales);
    const grouped = new Map<string, { q: number; v: number }>();
    for (const sale of sales) {
      const row = grouped.get(sale.name) ?? { q: 0, v: 0 };
      grouped.set(sale.name, { q: row.q + sale.qty, v: row.v + sale.qty * sale.price });
    }
    const notes = data.notes.filter((item) => item.shiftId === shift.id).length;
    const lines = [
      `*DSR · ${dayLabel(shift.date)} ${shift.date.slice(0, 4)}*`,
      shift.storeName,
      `Promoter: ${ctx.name}`,
      `Shift: ${span(shift)} (${hours(workedSeconds(shift, shift.checkOutAt))})`,
      "",
      ...[...grouped].map(([name, row]) => `${name} × ${row.q} = ${money(row.v)}`),
      ...(sales.length === 0 ? ["No sales logged"] : []),
      "",
      `*Total: ${total.units} ${total.units === 1 ? "unit" : "units"}, ${money(total.value)}*`,
      ...(notes ? [`Voice notes: ${notes} (in the app)`] : []),
      ...(shift.auto ? [`Checked out automatically at ${hm(shift.checkOutAt)}`] : [])
    ];

    must(
      await ctx.db
        .from("pp_shifts")
        .update({
          dsr_submitted_at: new Date().toISOString(),
          dsr_text: lines.join("\n"),
          dsr_units: total.units,
          dsr_value: total.value
        })
        .eq("id", shift.id)
        .eq("user_id", ctx.userId)
        .is("dsr_submitted_at", null)
    );
  });
}

export async function addVoiceNote(form: FormData) {
  return mine(async (ctx) => {
    const shift = await openShift(ctx);
    const file = form.get("file");
    if (!shift) throw fail("Check in before you record.");
    if (!(file instanceof File)) throw fail("No recording found.");

    const path = await upload(
      ctx,
      NOTE_BUCKET,
      file,
      ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/x-m4a"],
      file.type.includes("mp4") || file.type.includes("m4a") ? "m4a" : "webm"
    );
    must(
      await ctx.db.from("pp_voice_notes").insert({
        tenant_id: ctx.tenantId,
        user_id: ctx.userId,
        shift_id: shift.id,
        work_date: appDayKey(new Date()),
        seconds: Math.min(600, Math.max(0, Math.round(Number(form.get("seconds")) || 0))),
        path
      })
    );
  });
}

/* ---------- manager ---------- */

async function companyUser(ctx: Context, userId: string) {
  const user = must(
    await ctx.db
      .from("users")
      .select("id")
      .eq("id", userId)
      .eq("tenant_id", ctx.tenantId)
      .maybeSingle()
  );
  if (!user) throw fail("That person is not in your company.");
}

const time = (value: string, fallback: string) => (/^\d{2}:\d{2}$/.test(value) ? value : fallback);
const amount = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

async function assign(ctx: Context, userId: string, storeIds: string[], target: Target) {
  await companyUser(ctx, userId);
  const company = (await loadStores(ctx)).map((store) => store.id);
  const wanted = company.filter((id) => storeIds.includes(id));

  // Only this company's stores are touched.
  if (company.length > 0) {
    must(
      await ctx.db
        .from("place_promoter_assignments")
        .delete()
        .eq("user_id", userId)
        .in("store_id", company)
    );
  }
  if (wanted.length > 0) {
    must(
      await ctx.db
        .from("place_promoter_assignments")
        .insert(wanted.map((storeId) => ({ store_id: storeId, user_id: userId })))
    );
  }
  must(
    await ctx.db.from("pp_promoter_targets").upsert({
      user_id: userId,
      shift_start: time(target.shiftStart, "10:00"),
      shift_end: time(target.shiftEnd, "19:00"),
      daily_target: Math.round(amount(target.dailyTarget)),
      monthly_target: Math.round(amount(target.monthlyTarget))
    })
  );
}

async function writeStore(ctx: Context, input: StoreInput) {
  const name = input.name.trim();
  if (!name) throw fail("Give the store a name.");

  const row = {
    name,
    address: input.address.trim() || null,
    latitude: input.latitude,
    longitude: input.longitude,
    allowed_radius_meters: Math.round(amount(input.radius)) || 150
  };
  let id = input.id;

  if (id) {
    const updated = must(
      await ctx.db
        .from("retail_stores")
        .update(row)
        .eq("id", id)
        .eq("tenant_id", ctx.tenantId)
        .select("id")
    ) as unknown[];
    if (updated.length === 0) throw fail("Store not found.");
  } else {
    const created = must(
      await ctx.db
        .from("retail_stores")
        .insert({ ...row, tenant_id: ctx.tenantId })
        .select("id")
        .single()
    ) as { id: string };
    id = created.id;
  }

  must(
    await ctx.db.from("pp_store_targets").upsert({
      store_id: id,
      revenue_target: amount(input.revenueTarget),
      bonus: amount(input.bonus)
    })
  );
}

async function writeProduct(ctx: Context, input: ProductInput) {
  const name = input.name.trim();
  if (!name) throw fail("Give the product a name.");
  const row = { name, price: amount(input.price), rate: amount(input.rate) };

  must(
    input.id
      ? await ctx.db
          .from("pp_products")
          .update(row)
          .eq("id", input.id)
          .eq("tenant_id", ctx.tenantId)
      : await ctx.db.from("pp_products").insert({ ...row, tenant_id: ctx.tenantId })
  );
}

export async function saveAssignment(userId: string, storeIds: string[], target: Target) {
  return managed((ctx) => assign(ctx, userId, storeIds, target));
}

export async function saveStore(input: StoreInput) {
  return managed((ctx) => writeStore(ctx, input));
}

export async function deleteStore(id: string) {
  return managed(async (ctx) => {
    must(
      await ctx.db
        .from("retail_stores")
        .update({ deleted_at: new Date().toISOString(), is_active: false })
        .eq("id", id)
        .eq("tenant_id", ctx.tenantId)
    );
  });
}

export async function saveProduct(input: ProductInput) {
  return managed((ctx) => writeProduct(ctx, input));
}

export async function deleteProduct(id: string) {
  return managed(async (ctx) => {
    must(
      await ctx.db
        .from("pp_products")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("tenant_id", ctx.tenantId)
    );
  });
}

export async function setGate(on: boolean) {
  return managed(async (ctx) => {
    must(await ctx.db.from("pp_settings").upsert({ tenant_id: ctx.tenantId, incentive_gate: on }));
  });
}

/** Sets or clears the check on sales. `status` "pending" clears it. */
export async function verifySales(ids: string[], status: "pending" | "verified" | "rejected") {
  return managed(async (ctx) => {
    if (ids.length === 0) return;
    const clear = status === "pending";
    must(
      await ctx.db
        .from("pp_sales")
        .update({
          status,
          verified_by: clear ? null : ctx.userId,
          verified_at: clear ? null : new Date().toISOString()
        })
        .in("id", ids)
        .eq("tenant_id", ctx.tenantId)
    );
  });
}

export async function applyImport(plan: ImportPlan) {
  return managed(async (ctx) => {
    for (const product of plan.products) await writeProduct(ctx, product);
    for (const store of plan.stores) await writeStore(ctx, store);

    const [stores, team] = await Promise.all([loadStores(ctx), loadTeam(ctx)]);
    for (const row of plan.team) {
      const person = team.find((item) => item.id === row.userId);
      const named = stores
        .filter((store) =>
          row.storeNames.some((name) => name.toLowerCase() === store.name.toLowerCase())
        )
        .map((store) => store.id);

      await assign(ctx, row.userId, named.length ? named : (person?.storeIds ?? []), {
        ...(person?.target ?? {
          dailyTarget: 0,
          monthlyTarget: 0,
          shiftEnd: "19:00",
          shiftStart: "10:00"
        }),
        ...row.target
      });
    }
  });
}

/** Every promoter's approved sales between two dates, for one store or all. */
export async function salesReport(from: string, to: string, storeId: string) {
  return run<ReportSale[]>(async () => {
    const ctx = await manager();
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!day.test(from) || !day.test(to) || from > to) throw fail("Choose a start and end date.");

    const users = await everyRow<{ email: string; full_name: string | null; id: string }>((a, b) =>
      ctx.db
        .from("users")
        .select("id, email, full_name")
        .eq("tenant_id", ctx.tenantId)
        .order("id")
        .range(a, b)
    );
    const names = new Map(users.map((user) => [user.id, user.full_name || user.email]));

    const rows = await everyRow<{
      name: string;
      price: number;
      pp_shifts: { store_id: string; store_name: string };
      qty: number;
      user_id: string;
      work_date: string;
    }>((a, b) => {
      let query = ctx.db
        .from("pp_sales")
        .select("work_date, user_id, name, qty, price, pp_shifts!inner(store_id, store_name)")
        .eq("tenant_id", ctx.tenantId)
        .eq("status", "verified")
        .gte("work_date", from)
        .lte("work_date", to);
      if (storeId) query = query.eq("pp_shifts.store_id", storeId);
      return query.order("work_date").order("id").range(a, b);
    });

    return rows.map((row) => ({
      date: row.work_date,
      price: Number(row.price),
      product: row.name,
      promoter: names.get(row.user_id) ?? "Unknown",
      promoterId: row.user_id,
      qty: row.qty,
      store: row.pp_shifts.store_name,
      storeId: row.pp_shifts.store_id
    }));
  });
}

/** A promoter's shifts since the start of last month, newest first, to add a missed sale to. */
export async function shiftsFor(promoterId: string) {
  return run<ShiftChoice[]>(async () => {
    const ctx = await manager();
    const [year, month] = appDayKey(new Date()).split("-").map(Number) as [number, number];
    const since = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
    const rows = must(
      await ctx.db
        .from("pp_shifts")
        .select("id, work_date, store_name, check_in_at, check_out_at")
        .eq("tenant_id", ctx.tenantId)
        .eq("user_id", promoterId)
        .gte("work_date", since)
        .order("check_in_at", { ascending: false })
    ) as Array<{
      check_in_at: string;
      check_out_at: string | null;
      id: string;
      store_name: string;
      work_date: string;
    }>;

    return rows.map((row) => ({
      date: row.work_date,
      from: Date.parse(row.check_in_at),
      id: row.id,
      store: row.store_name,
      to: row.check_out_at ? Date.parse(row.check_out_at) : null
    }));
  });
}

/**
 * A sale the promoter missed, added by a manager. It is approved at once, at the product's price
 * and rate today, and counts for the month of the shift.
 */
export async function addMissedSale(input: MissedSale) {
  return managed(async (ctx) => {
    const { productId, promoterId, qty, reason, shiftId } = input;
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw fail("Choose a quantity.");
    if (!(MISSED_SALE_REASONS as readonly string[]).includes(reason))
      throw fail("Choose a reason.");

    const shift = must(
      await ctx.db
        .from("pp_shifts")
        .select("id, work_date")
        .eq("id", shiftId)
        .eq("user_id", promoterId)
        .eq("tenant_id", ctx.tenantId)
        .maybeSingle()
    ) as { id: string; work_date: string } | null;
    if (!shift) throw fail("That shift is not this promoter's.");

    const product = must(
      await ctx.db
        .from("pp_products")
        .select("id, name, price, rate")
        .eq("id", productId)
        .eq("tenant_id", ctx.tenantId)
        .is("deleted_at", null)
        .maybeSingle()
    ) as { id: string; name: string; price: number; rate: number } | null;
    if (!product) throw fail("That product is no longer available.");

    must(
      await ctx.db.from("pp_sales").insert({
        tenant_id: ctx.tenantId,
        user_id: promoterId,
        shift_id: shift.id,
        product_id: product.id,
        work_date: shift.work_date,
        name: product.name,
        price: product.price,
        rate: product.rate,
        qty,
        status: "verified",
        verified_by: ctx.userId,
        verified_at: new Date().toISOString(),
        added_by: ctx.userId,
        added_reason: reason
      })
    );
  });
}

"use client";

import { parseGoogleMapsCoordinates } from "@/features/places/lib/google-maps-coordinates";

import type { AppData, ImportPlan, Person, ProductInput, StoreInput, Target } from "../types";

export type Preview = { plan: ImportPlan; problems: string[] };

type Cell = unknown;

const text = (value: Cell) => String(value ?? "").trim();
const key = (value: Cell) =>
  text(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

function number(value: Cell) {
  if (typeof value === "number") return value;
  const parsed = Number(text(value).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Excel stores a time as a fraction of a day, or as a date in UTC. */
function clockTime(value: Cell) {
  const two = (n: number) => String(n).padStart(2, "0");
  if (value instanceof Date) return `${two(value.getUTCHours())}:${two(value.getUTCMinutes())}`;
  if (typeof value === "number" && value >= 0 && value < 1) {
    const minutes = Math.round(value * 1440);
    return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
  }
  const match = /(\d{1,2})[:.](\d{2})\s*(am|pm)?/i.exec(text(value));
  if (!match) return "";
  let hour = Number(match[1]);
  if (match[3]?.toLowerCase() === "pm" && hour < 12) hour += 12;
  if (match[3]?.toLowerCase() === "am" && hour === 12) hour = 0;
  return hour < 24 ? `${two(hour)}:${match[2]}` : "";
}

export async function readImport(file: File, data: AppData, team: Person[]): Promise<Preview> {
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file);
  const plan: ImportPlan = { products: [], stores: [], team: [] };
  const problems: string[] = [];
  const teamRows: Array<{ row: number; values: Map<string, Cell> }> = [];

  for (const sheet of sheets) {
    const [header, ...rows] = sheet.data as Cell[][];
    if (!header) continue;
    const titles = header.map(key);
    const records = rows.map((row, index) => ({
      row: index + 2,
      values: new Map(titles.map((title, column) => [title, row[column]]))
    }));
    const column = (pattern: RegExp) => titles.find((title) => pattern.test(title));
    const who = column(/promoter|email|member|person/);
    const product = column(/product|sku|item/);
    const storeName = column(/^storename$|^store$/);

    if (who) {
      teamRows.push(...records);
    } else if (product) {
      const price = column(/price/);
      const rate = column(/incentive|rate|commission/);
      for (const { values } of records) {
        const name = text(values.get(product));
        if (!name) continue;
        const existing = data.products.find((item) => key(item.name) === key(name));
        const next: ProductInput = {
          id: existing?.id ?? null,
          name,
          price:
            price && text(values.get(price)) ? number(values.get(price)) : (existing?.price ?? 0),
          rate: rate && text(values.get(rate)) ? number(values.get(rate)) : (existing?.rate ?? 0)
        };
        plan.products.push(next);
      }
    } else if (storeName) {
      const find = {
        address: column(/address/),
        link: column(/map|coordinate|location/),
        target: column(/target/),
        toDate: column(/todate|actual|achieved/),
        bonus: column(/bonus/),
        radius: column(/radius|geofence/)
      };
      for (const { row, values } of records) {
        const name = text(values.get(storeName));
        if (!name) continue;
        const existing = data.stores.find((item) => key(item.name) === key(name));
        const raw = (title: string | undefined) => (title ? text(values.get(title)) : "");
        const point = raw(find.link) ? parseGoogleMapsCoordinates(raw(find.link)) : null;
        if (raw(find.link) && !point) problems.push(`Store row ${row}: location not understood.`);
        const amount = (title: string | undefined, fallback: number) =>
          raw(title) ? number(values.get(title!)) : fallback;
        const next: StoreInput = {
          id: existing?.id ?? null,
          name,
          address: raw(find.address) || existing?.address || "",
          latitude: point?.latitude ?? existing?.latitude ?? null,
          longitude: point?.longitude ?? existing?.longitude ?? null,
          radius: amount(find.radius, existing?.radius ?? 150),
          revenueTarget: amount(find.target, existing?.revenueTarget ?? 0),
          revenueToDate: amount(find.toDate, existing?.revenueToDate ?? 0),
          bonus: amount(find.bonus, existing?.bonus ?? 0)
        };
        plan.stores.push(next);
      }
    }
  }

  const known = [...data.stores, ...plan.stores].map((store) => key(store.name));
  for (const { row, values } of teamRows) {
    const titles = [...values.keys()];
    const get = (pattern: RegExp) => {
      const title = titles.find((item) => pattern.test(item));
      return title ? values.get(title) : undefined;
    };
    const who = text(get(/promoter|email|member|person/));
    if (!who) continue;
    const matches = team.filter(
      (person) => key(person.email) === key(who) || key(person.name) === key(who)
    );
    if (matches.length !== 1) {
      problems.push(`Team row ${row}: no single promoter matches "${who}".`);
      continue;
    }

    const names = text(get(/store/))
      .split(";")
      .map((name) => name.trim())
      .filter(Boolean);
    for (const name of names.filter((item) => !known.includes(key(item)))) {
      problems.push(`Team row ${row}: store "${name}" is not in the sheet or the app.`);
    }

    const target: Partial<Target> = {};
    if (clockTime(get(/start/))) target.shiftStart = clockTime(get(/start/));
    if (clockTime(get(/end/))) target.shiftEnd = clockTime(get(/end/));
    if (text(get(/daily/))) target.dailyTarget = number(get(/daily/));
    if (text(get(/month/))) target.monthlyTarget = number(get(/month/));
    plan.team.push({ userId: matches[0]!.id, storeNames: names, target });
  }

  return { plan, problems };
}

export async function downloadTemplate(data: AppData, team: Person[]) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const heading = (titles: string[]) =>
    titles.map((value) => ({ value, fontWeight: "bold" as const }));
  const cell = (value: string | number) =>
    typeof value === "number" ? { value, type: Number } : { value, type: String };

  await writeXlsxFile([
    {
      sheet: "Products",
      data: [
        heading(["Product name", "Price", "Incentive per unit"]),
        ...data.products.map((p) => [p.name, p.price, p.rate].map(cell))
      ]
    },
    {
      sheet: "Stores",
      data: [
        heading([
          "Store name",
          "Address",
          "Map location (link or lat, long)",
          "Month revenue target",
          "Revenue to date",
          "Store bonus",
          "Check-in area radius (m)"
        ]),
        ...data.stores.map((s) =>
          [
            s.name,
            s.address,
            s.latitude == null ? "" : `${s.latitude}, ${s.longitude}`,
            s.revenueTarget,
            s.revenueToDate,
            s.bonus,
            s.radius
          ].map(cell)
        )
      ]
    },
    {
      sheet: "Team",
      data: [
        heading([
          "Promoter (name or email)",
          "Store name",
          "Shift start",
          "Shift end",
          "Daily sales target (AED)",
          "Monthly sales target (AED)"
        ]),
        ...team.map((person) =>
          [
            person.email,
            data.stores
              .filter((store) => person.storeIds.includes(store.id))
              .map((store) => store.name)
              .join("; "),
            person.target.shiftStart,
            person.target.shiftEnd,
            person.target.dailyTarget,
            person.target.monthlyTarget
          ].map(cell)
        )
      ]
    }
  ]).toFile("promoter-pulse-setup.xlsx");
}

"use client";

import { useState } from "react";

import { type ReportSale, summarise } from "../report";
import { salesReport } from "../server/actions";
import type { Store } from "../types";
import { DotsButton } from "./progress";

async function download(sales: ReportSale[], name: string) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const { byPromoter, byStore } = summarise(sales);
  const heading = (titles: string[]) =>
    titles.map((value) => ({ value, fontWeight: "bold" as const }));
  const cell = (value: string | number) =>
    typeof value === "number" ? { value, type: Number } : { value, type: String };

  const columns = (...widths: number[]) => widths.map((width) => ({ width }));

  await writeXlsxFile([
    {
      sheet: "By store",
      columns: columns(28, 10, 16),
      data: [
        heading(["Store", "Units", "Sales (AED)"]),
        ...byStore.map((row) => [row.store, row.units, row.value].map(cell))
      ]
    },
    {
      sheet: "By promoter",
      columns: columns(28, 28, 10, 16),
      data: [
        heading(["Store", "Promoter", "Units", "Sales (AED)"]),
        ...byPromoter.map((row) => [row.store, row.promoter, row.units, row.value].map(cell))
      ]
    },
    {
      sheet: "Sales",
      columns: columns(12, 28, 28, 32, 8, 12, 12),
      data: [
        heading(["Date", "Store", "Promoter", "Product", "Qty", "Price", "Amount"]),
        ...sales.map((sale) =>
          [
            sale.date,
            sale.store,
            sale.promoter,
            sale.product,
            sale.qty,
            sale.price,
            Math.round(sale.qty * sale.price * 100) / 100
          ].map(cell)
        )
      ]
    }
  ]).toFile(name);
}

/** Lets a manager download approved sales for any dates, for one store or all of them. */
export function SalesReport({
  stores,
  toast,
  today
}: {
  stores: Store[];
  toast: (message: string) => void;
  today: string;
}) {
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [storeId, setStoreId] = useState("");

  const ranges = [
    ["Today", today],
    ["This month", `${today.slice(0, 7)}-01`],
    ["This year", `${today.slice(0, 4)}-01-01`]
  ] as const;

  return (
    <section className="t stack">
      <h2 className="lbl">Sales report</h2>
      <div className="sub">Approved sales only.</div>
      <div className="seg" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        {ranges.map(([label, start]) => (
          <button
            aria-pressed={from === start && to === today}
            className={from === start && to === today ? "on" : ""}
            key={label}
            onClick={() => {
              setFrom(start);
              setTo(today);
            }}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="g2" style={{ gap: 8 }}>
        <label className="sub">
          From
          <input max={to} onChange={(e) => setFrom(e.target.value)} type="date" value={from} />
        </label>
        <label className="sub">
          To
          <input min={from} onChange={(e) => setTo(e.target.value)} type="date" value={to} />
        </label>
      </div>
      <select
        aria-label="Report store"
        onChange={(e) => setStoreId(e.target.value)}
        value={storeId}
      >
        <option value="">All stores</option>
        {stores.map((store) => (
          <option key={store.id} value={store.id}>
            {store.name}
          </option>
        ))}
      </select>
      <DotsButton
        className="pri"
        onClick={async () => {
          try {
            const result = await salesReport(from, to, storeId);
            if (result.error !== null) toast(result.error);
            else if (result.data.length === 0) toast("No approved sales for those dates.");
            else await download(result.data, `sales-${from}-to-${to}.xlsx`);
          } catch {
            toast("Could not make the report. Check your connection.");
          }
        }}
      >
        Download sales report
      </DotsButton>
    </section>
  );
}

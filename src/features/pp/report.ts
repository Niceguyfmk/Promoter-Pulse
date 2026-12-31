/** One approved sale in the manager's report. */
export type ReportSale = {
  date: string;
  price: number;
  product: string;
  promoter: string;
  promoterId: string;
  qty: number;
  store: string;
  storeId: string;
};

export type Total = {
  promoter: string;
  store: string;
  units: number;
  value: number;
};

const cents = (value: number) => Math.round(value * 100) / 100;

function group(sales: ReportSale[], key: (sale: ReportSale) => string) {
  const totals = new Map<string, Total>();
  for (const sale of sales) {
    const row = totals.get(key(sale)) ?? {
      promoter: sale.promoter,
      store: sale.store,
      units: 0,
      value: 0
    };
    const value = sale.qty * sale.price;
    totals.set(key(sale), {
      ...row,
      units: row.units + sale.qty,
      value: cents(row.value + value)
    });
  }
  return [...totals.values()].sort(
    (a, b) => a.store.localeCompare(b.store) || a.promoter.localeCompare(b.promoter)
  );
}

/** Totals per store, and per promoter within each store. */
export const summarise = (sales: ReportSale[]) => ({
  byStore: group(sales, (sale) => sale.storeId),
  byPromoter: group(sales, (sale) => `${sale.storeId}|${sale.promoterId}`)
});

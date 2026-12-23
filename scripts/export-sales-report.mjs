// Writes the daily and weekly sales reports to a new Google Sheet with the GWS CLI.
// Usage: node scripts/export-sales-report.mjs <data.json> <YYYY-MM-DD> [--dry-run]
// data.json holds the raw rows: reports, forms, stores, users, roles, assignments.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { buildSalesReport, expectedPromoters } from "../src/features/reports/lib/sales-report.ts";

const [file, date, flag] = process.argv.slice(2);
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) {
  console.error("Usage: node scripts/export-sales-report.mjs <data.json> <YYYY-MM-DD> [--dry-run]");
  process.exit(1);
}

const data = JSON.parse(readFileSync(file, "utf8"));
const input = {
  reports: data.reports.map((report) => ({ ...report, labels: data.forms[report.formId] ?? {} })),
  stores: data.stores,
  promoters: data.users.map((user) => ({ id: user.id, name: user.name })),
  expected: expectedPromoters(data.users, data.roles, data.assignments, data.stores)
};

const figures = (row) =>
  ["core", "accessories", "units"].flatMap((key) => [
    row.current[key],
    row.previous[key],
    row.current[key] - row.previous[key]
  ]);
const headings = ["Core products", "Accessories", "Units by product"].flatMap((name) => [
  name,
  `${name}, week earlier`,
  `${name}, change`
]);

function rows(report) {
  return [
    [
      `${report.period === "day" ? "Daily" : "Weekly"} sales`,
      report.start,
      ...(report.period === "week" ? [report.end] : [])
    ],
    [
      "Compared with",
      report.previousStart,
      ...(report.period === "week" ? [report.previousEnd] : [])
    ],
    [],
    ["Totals", ...headings],
    ["All stores", ...figures(report.totals)],
    ["Visits counted", report.visits.current, report.visits.previous],
    [],
    ["Promoter", ...headings],
    ...report.byPromoter.map((row) => [row.name, ...figures(row)]),
    [],
    ["Store", ...headings],
    ...report.byStore.map((row) => [row.name, ...figures(row)]),
    [],
    ["Product", "Units", "Week earlier", "Change"],
    ...report.byProduct.map((row) => [
      row.name,
      row.current,
      row.previous,
      row.current - row.previous
    ]),
    [],
    ["Not submitted", "Assigned stores", "Rejected visits"],
    ...report.missing.map((row) => [row.name, row.stores.join(", "), row.rejected])
  ];
}

const reports = ["day", "week"].map((period) => buildSalesReport(input, period, date));
const tabs = [
  { title: "Daily", values: rows(reports[0]) },
  { title: "Weekly", values: rows(reports[1]) }
];

if (flag === "--dry-run") {
  console.log(JSON.stringify(tabs));
  process.exit(0);
}

function gws(args) {
  return JSON.parse(
    execFileSync("gws", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  );
}

const sheet = gws([
  "sheets",
  "spreadsheets",
  "create",
  "--json",
  JSON.stringify({
    properties: { title: `Promoter Pulse sales, ${date}` },
    sheets: tabs.map((tab) => ({ properties: { title: tab.title } }))
  })
]);

// RAW keeps names that start with "=" as text rather than formulas.
gws([
  "sheets",
  "spreadsheets",
  "values",
  "batchUpdate",
  "--params",
  JSON.stringify({ spreadsheetId: sheet.spreadsheetId }),
  "--json",
  JSON.stringify({
    valueInputOption: "RAW",
    data: tabs.map((tab) => ({ range: `${tab.title}!A1`, values: tab.values }))
  })
]);

console.log(JSON.stringify({ spreadsheetId: sheet.spreadsheetId, url: sheet.spreadsheetUrl }));

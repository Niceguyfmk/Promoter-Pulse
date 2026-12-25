"use client";

import { useCallback, useEffect, useState } from "react";

import { dayLabel, hm, money, monthLabel, plain, span, stats, totals } from "../lib";
import { loadTeamMonth, verifySales } from "../server/actions";
import type { Person, Shift } from "../types";
import { Head, NoteLines, type ScreenProps, Tile } from "./shared";

/** This month and the five before it, as YYYY-MM. */
function months(today: string) {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: 6 }, (_, back) =>
    new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7)
  );
}

function useTeam(month: string, toast: ScreenProps["toast"]) {
  const [loaded, setLoaded] = useState<{ month: string; team: Person[] } | null>(null);

  const load = useCallback(async () => {
    const result = await loadTeamMonth(month).catch(() => null);
    if (result?.data) setLoaded({ month, team: result.data });
    else toast(result?.error ?? "Could not load the team. Check your connection.");
  }, [month, toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request
    void load();
  }, [load]);

  return { team: loaded?.month === month ? loaded.team : null, reload: load };
}

function MonthSelect({
  month,
  onChange,
  today
}: {
  month: string;
  onChange: (month: string) => void;
  today: string;
}) {
  return (
    <select aria-label="Month" onChange={(event) => onChange(event.target.value)} value={month}>
      {months(today).map((item) => (
        <option key={item} value={item}>
          {monthLabel(`${item}-01`)}
        </option>
      ))}
    </select>
  );
}

function badge(person: Person, shift: Shift) {
  const sales = person.sales.filter((sale) => sale.shiftId === shift.id);
  const rejected = sales.filter((sale) => sale.status === "rejected").length;

  if (!shift.dsr) return { label: "No DSR", bg: "var(--grey)", color: "var(--ink)" };
  if (sales.length === 0) return { label: "No sales", bg: "var(--grey)", color: "var(--ink)" };
  if (rejected) return { label: `Rejected ${rejected}`, bg: "var(--red)", color: "#fff" };
  if (sales.some((sale) => sale.status === "pending")) {
    return { label: "To verify", bg: "var(--amber)", color: "var(--ink)" };
  }
  return { label: "Verified", bg: "var(--green)", color: "#fff" };
}

function ReportDetail({
  act,
  onVerified,
  person,
  shift
}: {
  act: ScreenProps["act"];
  onVerified: () => Promise<void>;
  person: Person;
  shift: Shift;
}) {
  const sales = person.sales.filter((sale) => sale.shiftId === shift.id);
  const notes = person.notes.filter((note) => note.shiftId === shift.id);

  async function verify(id: string, status: "pending" | "verified" | "rejected") {
    const ok = await act(async () => {
      const result = await verifySales([id], status);
      return result.error === null ? { data: result.data.app, error: null } : result;
    });
    if (ok) await onVerified();
  }

  return (
    <div className="t stack">
      {shift.selfieUrl ? (
        <a href={shift.selfieUrl} rel="noopener noreferrer" target="_blank">
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
          <img alt="Check-in selfie" className="thumb" src={shift.selfieUrl} />
        </a>
      ) : null}
      {shift.auto ? <div className="sub">Checked out automatically: {shift.autoReason}</div> : null}
      {shift.dsr ? <div className="msg">{shift.dsr.text}</div> : null}
      {sales.map((sale) => (
        <div className="line" key={sale.id}>
          <div className="grow">
            {sale.name}{" "}
            <span className="sub">
              × {sale.qty} · {money(sale.qty * sale.price)}
            </span>
          </div>
          {(["verified", "rejected"] as const).map((status) => (
            <button
              aria-pressed={sale.status === status}
              className={sale.status !== status ? "out" : status === "verified" ? "pri" : "out red"}
              key={status}
              onClick={() => verify(sale.id, sale.status === status ? "pending" : status)}
              type="button"
            >
              {status === "verified" ? "Verify" : "Reject"}
            </button>
          ))}
        </div>
      ))}
      <NoteLines notes={notes} />
    </div>
  );
}

export function TeamReports({
  act,
  onVerified,
  team
}: {
  act: ScreenProps["act"];
  onVerified: () => Promise<void>;
  team: Person[];
}) {
  const [who, setWho] = useState("");
  const [store, setStore] = useState("");
  const [date, setDate] = useState("");
  const [open, setOpen] = useState("");
  const all = team.flatMap((person) => person.reports.map((shift) => ({ person, shift })));
  const stores = [...new Map(all.map(({ shift }) => [shift.storeId, shift.storeName]))];
  const shown = all
    .filter(
      ({ person, shift }) =>
        (!who || person.id === who) &&
        (!store || shift.storeId === store) &&
        (!date || shift.date === date)
    )
    .sort((a, b) => b.shift.checkInAt - a.shift.checkInAt);

  return (
    <>
      <div className="t stack">
        <select aria-label="Promoter" onChange={(e) => setWho(e.target.value)} value={who}>
          <option value="">All promoters</option>
          {team.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
        <div className="g2" style={{ gap: 8 }}>
          <select aria-label="Store" onChange={(e) => setStore(e.target.value)} value={store}>
            <option value="">All stores</option>
            {stores.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <input
            aria-label="Date"
            onChange={(e) => setDate(e.target.value)}
            type="date"
            value={date}
          />
        </div>
      </div>
      <h2 className="sec">
        {shown.length} shift{shown.length === 1 ? "" : "s"}
      </h2>
      {shown.length === 0 ? <div className="t sub14">Nothing matches.</div> : null}
      {shown.map(({ person, shift }) => {
        const status = badge(person, shift);
        const total = totals(person.sales.filter((sale) => sale.shiftId === shift.id));
        const notes = person.notes.filter((note) => note.shiftId === shift.id).length;

        return (
          <div className="col" key={shift.id}>
            <button
              aria-expanded={open === shift.id}
              className="side"
              onClick={() => setOpen(open === shift.id ? "" : shift.id)}
              style={{ padding: 0, background: "none", textAlign: "left", alignItems: "stretch" }}
              type="button"
            >
              <span className="t" style={{ display: "block", padding: "10px 16px" }}>
                <span style={{ display: "block", fontWeight: 700 }}>{person.name}</span>
                <span className="sub" style={{ display: "block" }}>
                  {dayLabel(shift.date)} · {span(shift)} · {shift.storeName}
                </span>
                <span className="sub" style={{ display: "block" }}>
                  {plain(total.units)} units · {money(total.value)}
                  {shift.dsr ? ` · DSR ${hm(shift.dsr.submittedAt)}` : ""}
                  {notes ? ` · ${notes} voice note${notes > 1 ? "s" : ""}` : ""}
                </span>
              </span>
              <span className="stat" style={{ background: status.bg, color: status.color }}>
                {status.label}
              </span>
            </button>
            {open === shift.id ? (
              <ReportDetail act={act} onVerified={onVerified} person={person} shift={shift} />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** What each promoter is owed. With the target rule on, nothing is owed below the target. */
export function payouts(team: Person[], gate: boolean) {
  return team.map((person) => {
    const month = stats(person.sales);
    const target = person.target.monthlyTarget;
    const held = gate && target > 0 && month.verifiedUnits < target;

    return {
      name: person.name,
      email: person.email,
      id: person.id,
      verified: month.verifiedUnits,
      pending: month.pendingUnits,
      target,
      accrued: month.accrued,
      owed: held ? 0 : month.accrued,
      pendingIncentive: month.pending
    };
  });
}

async function download(rows: ReturnType<typeof payouts>, month: string) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const titles = [
    "Promoter",
    "Email",
    "Verified units",
    "Pending units",
    "Monthly target",
    "Accrued incentive (AED)",
    "Owed (AED)",
    "Pending incentive (AED)"
  ];

  await writeXlsxFile([
    {
      sheet: "Incentives",
      data: [
        titles.map((value) => ({ value, fontWeight: "bold" as const })),
        ...rows.map((row) => [
          { value: row.name, type: String },
          { value: row.email, type: String },
          ...[
            row.verified,
            row.pending,
            row.target,
            row.accrued,
            row.owed,
            row.pendingIncentive
          ].map((value) => ({ value, type: Number }))
        ])
      ]
    }
  ]).toFile(`incentives-${month}.xlsx`);
}

export function TeamPay({
  gate,
  month,
  team,
  toast
}: {
  gate: boolean;
  month: string;
  team: Person[];
  toast: ScreenProps["toast"];
}) {
  const rows = payouts(team, gate);
  const sum = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  if (rows.length === 0)
    return <Tile body="No promoters worked this month." title="Nothing to pay" />;

  return (
    <>
      <div className="g32">
        <section className="t deep">
          <h2 className="lbl">Team incentive owed</h2>
          <div className="big n34">{money(sum((row) => row.owed))}</div>
          <div className="sub">{plain(sum((row) => row.verified))} verified units</div>
        </section>
        <section className="t amber">
          <h2 className="lbl">Pending</h2>
          <div className="big n24">{money(sum((row) => row.pendingIncentive))}</div>
          <div className="sub">{plain(sum((row) => row.pending))} units to verify</div>
        </section>
      </div>
      {rows.map((row) => {
        const done = row.target > 0 ? Math.min(100, (row.verified / row.target) * 100) : 0;
        const waiting = row.target > 0 ? Math.min(100 - done, (row.pending / row.target) * 100) : 0;

        return (
          <section className="t stack" key={row.id}>
            <div className="between">
              <h2 style={{ fontSize: 16 }}>{row.name}</h2>
              <div className="big n20">{money(row.owed)}</div>
            </div>
            <div className="sub">
              {plain(row.verified)} verified, {plain(row.pending)} pending
              {row.target > 0 ? ` · target ${plain(row.target)}` : " · no target set"}
              {row.owed < row.accrued ? ` · ${money(row.accrued)} held until target` : ""}
            </div>
            {row.target > 0 ? (
              <div className="bar">
                <i style={{ width: `${done}%` }} />
                <i className="p" style={{ width: `${waiting}%` }} />
              </div>
            ) : null}
          </section>
        );
      })}
      <button
        className="pri wide60"
        onClick={() => download(rows, month).catch(() => toast("Could not make the file."))}
        type="button"
      >
        Download Excel
      </button>
    </>
  );
}

export function ManagerScreen({ view, ...props }: ScreenProps & { view: "history" | "earnings" }) {
  const { act, data, toast } = props;
  const [month, setMonth] = useState(() => data.today.slice(0, 7));
  const { team, reload } = useTeam(month, toast);

  return (
    <>
      <Head sub="Your team" title={view === "history" ? "History" : "Earnings"} />
      <main>
        <div className="t">
          <MonthSelect month={month} onChange={setMonth} today={data.today} />
        </div>
        {team === null ? (
          <div className="t sub14">Loading team data.</div>
        ) : view === "history" ? (
          <TeamReports act={act} key={month} onVerified={reload} team={team} />
        ) : (
          <TeamPay gate={data.gate} month={month} team={team} toast={toast} />
        )}
      </main>
    </>
  );
}

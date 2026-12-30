"use client";

import { useState } from "react";

import {
  dayLabel,
  distanceLabel,
  hm,
  hours,
  money,
  monthLabel,
  plain,
  span,
  totals,
  workedSeconds
} from "../lib";
import { submitDsr } from "../server/actions";
import type { AppData, Shift } from "../types";
import { ArrowIcon, CheckIcon, ClockIcon, CrossIcon } from "./icons";
import { LogOutButton } from "./logout";
import { Fill, useFill } from "./progress";
import { BackHead, NoteLines, type ScreenProps, Tile } from "./shared";

function state(data: AppData, shift: Shift) {
  const sales = data.sales.filter((sale) => sale.shiftId === shift.id);
  const rejected = sales.filter((sale) => sale.status === "rejected").length;

  if (sales.length === 0)
    return { label: "No sales", bg: "var(--grey)", color: "var(--ink)", icon: null };
  if (rejected)
    return { label: `Rejected ${rejected}`, bg: "var(--red)", color: "#fff", icon: <CrossIcon /> };
  if (sales.some((sale) => sale.status === "pending")) {
    return { label: "Pending", bg: "var(--amber)", color: "var(--ink)", icon: <ClockIcon /> };
  }
  return { label: "Verified", bg: "var(--green)", color: "#fff", icon: <CheckIcon /> };
}

export function Dsr(props: ScreenProps & { back: "today" | "history"; shiftId: string | null }) {
  const send = useFill();
  const { act, busy, data, go, now, shiftId, toast } = props;
  const shift = data.shifts.find((item) => item.id === shiftId) ?? data.shifts.at(-1);
  const header = <BackHead onBack={() => go(props.back)} title="Daily sales report" />;

  if (!shift) {
    return (
      <>
        {header}
        <main>
          <Tile
            body="Check in first. Your report is built from the shift."
            title="No shift to report"
          />
        </main>
      </>
    );
  }

  const total = totals(data.sales.filter((sale) => sale.shiftId === shift.id));
  const notes = data.notes.filter((note) => note.shiftId === shift.id);
  const status = shift.dsr ? state(data, shift) : null;
  const text = shift.dsr?.text ?? "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Message copied.");
    } catch {
      toast("Copy is blocked here. Select the message and copy it.");
    }
  }

  return (
    <>
      {header}
      <main>
        <section className="t deep">
          <div style={{ fontSize: 17, fontWeight: 700 }}>{shift.storeName}</div>
          <div className="sub14" style={{ color: "var(--soft)" }}>
            {dayLabel(shift.date)} · {span(shift)}
            {shift.auto ? ` (auto: ${shift.autoReason})` : ""}
          </div>
          {shift.distance != null ? (
            <div className="sub">Checked in {distanceLabel(shift.distance)} from the store</div>
          ) : null}
        </section>
        {shift.dsr && status ? (
          <div className="side" style={{ minHeight: 52 }}>
            <div className="t">
              <b>
                Submitted {dayLabel(shift.date)} at {hm(shift.dsr.submittedAt)}
              </b>
            </div>
            <div className="stat" style={{ background: status.bg, color: status.color }}>
              {status.icon}
              {status.label}
            </div>
          </div>
        ) : null}
        <div className="g3">
          <div className="t">
            <div className="lbl">Units</div>
            <div className="big n20">{plain(total.units)}</div>
          </div>
          <div className="t">
            <div className="lbl">Sales, AED</div>
            <div className="big n20">{plain(total.value)}</div>
          </div>
          <div className="t">
            <div className="lbl">On shift</div>
            <div className="big n20">{hours(workedSeconds(shift, now))}</div>
          </div>
        </div>
        {text ? (
          <section className="t stack">
            <h2 className="lbl">WhatsApp message</h2>
            <div className="msg">{text}</div>
          </section>
        ) : null}
        {notes.length > 0 ? (
          <section className="t" style={{ paddingBottom: 4 }}>
            <h2 className="lbl" style={{ paddingBottom: 8 }}>
              Voice notes from this shift
            </h2>
            <NoteLines notes={notes} />
          </section>
        ) : null}
      </main>
      {shift.dsr ? (
        <>
          <a
            className="btn pri wide60"
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            rel="noopener noreferrer"
            target="_blank"
          >
            <span>Share on WhatsApp</span>
            <ArrowIcon />
          </a>
          <button className="out" onClick={copy} style={{ minHeight: 52, border: 0 }} type="button">
            Copy the message
          </button>
        </>
      ) : !shift.checkOutAt ? (
        <div className="btn off wide60">
          <span>Check out first to submit</span>
        </div>
      ) : (
        <>
          <button
            className={send.filling ? "pri wide60 filling" : "pri wide60"}
            disabled={busy || send.filling}
            onClick={() => send.track((held) => act(held(() => submitDsr(shift.id))))}
            type="button"
          >
            <Fill state={send.state} />
            <span>{send.filling ? "Submitting…" : "Submit DSR"}</span>
            <ArrowIcon />
          </button>
          <div className="note">
            Submitting locks this shift&apos;s sales. You share it on WhatsApp in the next step.
          </div>
        </>
      )}
    </>
  );
}

export function History({ data, openDsr }: ScreenProps) {
  const [filter, setFilter] = useState<"all" | "reports" | "notes">("all");
  const reports = data.shifts.filter((shift) => shift.dsr).reverse();

  return (
    <>
      <header className="t between mid">
        <div>
          <h1 className="big h1">History</h1>
          <div className="sub14">
            {monthLabel(data.today)} · {reports.length} report{reports.length === 1 ? "" : "s"}{" "}
            submitted
          </div>
        </div>
        <LogOutButton />
      </header>
      <main>
        <div className="seg" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          {(
            [
              ["all", "All"],
              ["reports", "Reports"],
              ["notes", "Voice notes"]
            ] as const
          ).map(([value, label]) => (
            <button
              aria-pressed={filter === value}
              className={filter === value ? "on" : ""}
              key={value}
              onClick={() => setFilter(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        {filter !== "notes" ? (
          <>
            <h2 className="sec">Reports · tap one to open it</h2>
            {reports.length === 0 ? (
              <div className="t sub14">No reports submitted this month.</div>
            ) : null}
            {reports.map((shift) => {
              const status = state(data, shift);
              // Worked out live: the figures saved with the DSR predate any rejection.
              const sold = totals(data.sales.filter((sale) => sale.shiftId === shift.id));
              const count = data.notes.filter((note) => note.shiftId === shift.id).length;
              return (
                <button
                  className="side"
                  key={shift.id}
                  onClick={() => openDsr(shift.id, "history")}
                  style={{
                    minHeight: 62,
                    padding: 0,
                    background: "none",
                    textAlign: "left",
                    alignItems: "stretch"
                  }}
                  type="button"
                >
                  <span className="t" style={{ display: "block", padding: "10px 16px" }}>
                    <span style={{ display: "block", fontWeight: 700 }}>
                      {dayLabel(shift.date)} · {money(sold.value)}
                    </span>
                    <span className="sub" style={{ display: "block" }}>
                      {shift.storeName} · {plain(sold.units)} units · sent{" "}
                      {hm(shift.dsr!.submittedAt)} ·{" "}
                      {count ? `${count} voice note${count > 1 ? "s" : ""}` : "no voice notes"}
                    </span>
                  </span>
                  <span className="stat" style={{ background: status.bg, color: status.color }}>
                    {status.icon}
                    {status.label}
                  </span>
                </button>
              );
            })}
          </>
        ) : null}
        {filter !== "reports" ? (
          <>
            <h2 className="sec">Voice notes</h2>
            {data.notes.length === 0 ? (
              <div className="t sub14">No voice notes this month.</div>
            ) : (
              <section className="t" style={{ paddingBlock: 0 }}>
                <NoteLines notes={data.notes} />
              </section>
            )}
          </>
        ) : null}
      </main>
    </>
  );
}

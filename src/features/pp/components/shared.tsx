"use client";

import type { ReactNode } from "react";

import { dayLabel, hm, mmss } from "../lib";
import type { AppData, Person, Result, VoiceNote } from "../types";
import { BackIcon } from "./icons";
import { LogOutButton } from "./logout";

export type Route = "today" | "history" | "earnings" | "how" | "dsr" | "manage";

/**
 * Runs a server change, then shows the fresh data or the error. With `optimistic`, the screen
 * changes at once and the server catches up behind it.
 */
export type Act = (
  work: () => Promise<Result>,
  optimistic?: (data: AppData) => AppData
) => Promise<boolean>;

export type Managed = Result<{ app: AppData; team: Person[] }>;

/** A manager's change. `data` and `team` update the screen before the server answers. */
export type Change = (
  work: () => Promise<Managed>,
  options?: {
    data?: ((data: AppData) => AppData) | undefined;
    done?: string;
    team?: (team: Person[]) => Person[];
  }
) => Promise<boolean>;

export type TeamProps = {
  change: Change;
  /** Undefined until that month has loaded. */
  loadTeam: (month: string, force?: boolean) => Promise<void>;
  teams: Record<string, { at: number; team: Person[] } | undefined>;
};

export const markSales =
  (ids: string[], status: "pending" | "verified" | "rejected") => (team: Person[]) =>
    team.map((person) => ({
      ...person,
      sales: person.sales.map((sale) => (ids.includes(sale.id) ? { ...sale, status } : sale))
    }));

export type ScreenProps = {
  act: Act;
  busy: boolean;
  data: AppData;
  go: (route: Route) => void;
  now: number;
  openDsr: (shiftId: string, from: "today" | "history") => void;
  toast: (message: string) => void;
};

export function Head({ right, sub, title }: { right?: ReactNode; sub?: string; title: string }) {
  return (
    <header className="t between mid">
      <div>
        <h1 className="big h1">{title}</h1>
        {sub ? <div className="sub14">{sub}</div> : null}
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {right}
        <LogOutButton />
      </div>
    </header>
  );
}

export function BackHead({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <header className="t" style={{ display: "flex", alignItems: "center", gap: 4, paddingLeft: 4 }}>
      <button aria-label="Back" className="icon" onClick={onBack} type="button">
        <BackIcon />
      </button>
      <h1 className="big n20 grow">{title}</h1>
      <LogOutButton />
    </header>
  );
}

export function Tile({
  body,
  children,
  title
}: {
  body: string;
  children?: ReactNode;
  title: string;
}) {
  return (
    <section className="t stack">
      <h2 className="n20 big">{title}</h2>
      <p className="sub14">{body}</p>
      {children}
    </section>
  );
}

export function NoteLines({ notes }: { notes: VoiceNote[] }) {
  return notes.map((note) => (
    <div className="line" key={note.id} style={{ flexWrap: "wrap", paddingBlock: 6 }}>
      <div className="grow">
        {dayLabel(note.date)} · {hm(note.time)}
      </div>
      <div className="sub14">{note.seconds ? mmss(note.seconds) : ""}</div>
      <audio controls preload="none" src={note.url} style={{ width: "100%", height: 40 }}>
        <track kind="captions" />
      </audio>
    </div>
  ));
}

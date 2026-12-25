"use client";

import type { ReactNode } from "react";

import { dayLabel, hm, mmss } from "../lib";
import type { AppData, Result, VoiceNote } from "../types";
import { BackIcon } from "./icons";

export type Route = "today" | "history" | "earnings" | "how" | "dsr" | "manage";

/** Runs a server change, then shows the fresh data or the error. */
export type Act = (work: () => Promise<Result>) => Promise<boolean>;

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
      {right}
    </header>
  );
}

export function BackHead({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <header className="t" style={{ display: "flex", alignItems: "center", gap: 4, paddingLeft: 4 }}>
      <button aria-label="Back" className="icon" onClick={onBack} type="button">
        <BackIcon />
      </button>
      <h1 className="big n20">{title}</h1>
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

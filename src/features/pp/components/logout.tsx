"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { signOut } from "@/features/auth/server/auth-actions";

import { LogOutIcon } from "./icons";

/** How long the button must be held. The fill in pp.css takes the same time. */
const HOLD_MS = 1200;

export function LogOutButton() {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const [leaving, start] = useTransition();
  const timer = useRef<number | null>(null);

  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };

  useEffect(() => stop, []);

  useEffect(() => {
    if (!hint) return;
    const hide = window.setTimeout(() => setHint(false), 1500);
    return () => window.clearTimeout(hide);
  }, [hint]);

  const logOut = () => start(() => signOut());

  const press = () => {
    if (leaving || timer.current !== null) return;
    setHint(false);
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      logOut();
    }, HOLD_MS);
  };

  /** Let go before the fill finished. */
  const release = () => {
    if (timer.current === null) return;
    stop();
    setHint(true);
  };

  return (
    <span className="logout-wrap">
      <button
        aria-label="Hold to log out"
        className={holding || leaving ? "logout holding" : "logout"}
        onBlur={stop}
        onClick={(event) => {
          // Screen readers click without holding, so ask them to confirm instead.
          if (event.detail === 0 && window.confirm("Log out?")) logOut();
        }}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          if (!event.repeat) press();
        }}
        onKeyUp={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          release();
        }}
        onPointerCancel={stop}
        onPointerDown={(event) => {
          if (event.button === 0) press();
        }}
        onPointerLeave={stop}
        onPointerUp={release}
        title="Hold to log out"
        type="button"
      >
        <i aria-hidden="true" />
        <LogOutIcon />
      </button>
      {hint ? (
        <span className="logout-hint" role="status">
          Hold to log out
        </span>
      ) : null}
    </span>
  );
}

"use client";

import "../pp.css";

import { useCallback, useEffect, useRef, useState } from "react";

import { signOut } from "@/features/auth/server/auth-actions";
import { calculateHaversineDistanceMeters } from "@/shared/location/distance";

import { onBreak } from "../lib";
import { leftStore, refresh } from "../server/actions";
import type { AppData } from "../types";
import { useNow, usePosition } from "./device";
import { Earnings, HowItWorks } from "./Earnings";
import { ClockIcon, GearIcon, ListIcon, WalletIcon } from "./icons";
import { Manage } from "./Manage";
import { Dsr, History } from "./Reports";
import { ManagerScreen } from "./Team";
import type { Act, Route, ScreenProps } from "./shared";
import { Today } from "./Today";

const ROUTES: Route[] = ["today", "history", "earnings", "how", "dsr", "manage"];
const FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap";

/** The whole app is one page: tabs switch in the browser, with no page loads. */
export function App({ initial }: { initial: AppData }) {
  const [data, setData] = useState(initial);
  const [route, setRoute] = useState<Route>("today");
  const [dsr, setDsr] = useState<{ back: "today" | "history"; id: string | null }>({
    back: "today",
    id: null
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const outsideSince = useRef<number | null>(null);
  const now = useNow();

  const open = data.shifts.find((shift) => !shift.checkOutAt);
  const gps = usePosition(
    data.consented && (Boolean(open) || (!data.canEdit && route === "today"))
  );

  const toast = useCallback((text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((current) => (current === text ? "" : current)), 4500);
  }, []);

  const act = useCallback<Act>(
    async (work) => {
      if (working.current) return false;
      working.current = true;
      setBusy(true);
      try {
        const result = await work();
        if (result.error !== null) {
          toast(result.error);
          return false;
        }
        setData(result.data);
        return true;
      } catch {
        toast("Could not save. Check your connection and try again.");
        return false;
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [toast]
  );

  const go = useCallback((next: Route) => {
    window.location.hash = next;
  }, []);

  useEffect(() => {
    const read = () => {
      const next = window.location.hash.slice(1) as Route;
      setRoute(ROUTES.includes(next) ? next : "today");
      window.scrollTo(0, 0);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  // Coming back to the app shows what changed meanwhile.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === "visible") void act(refresh);
    };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, [act]);

  // Check out after a minute outside the store area.
  useEffect(() => {
    const store = data.stores.find((item) => item.id === open?.storeId);
    const position = gps.position;
    const outside =
      open &&
      !onBreak(open) &&
      position &&
      position.accuracy <= 100 &&
      store?.latitude != null &&
      store.longitude != null &&
      calculateHaversineDistanceMeters(position, {
        latitude: store.latitude,
        longitude: store.longitude
      }) > store.radius;

    if (!outside || !position) {
      outsideSince.current = null;
      return;
    }
    outsideSince.current ??= now;
    if (now - outsideSince.current >= 60_000 && !working.current) {
      outsideSince.current = null;
      void act(() => leftStore(position.latitude, position.longitude));
    }
  }, [act, data.stores, gps.position, now, open]);

  const props: ScreenProps = {
    act,
    busy,
    data,
    go,
    now,
    toast,
    openDsr: (id, back) => {
      setDsr({ back, id });
      go("dsr");
    }
  };

  // Managers see the team, not a check-in screen. Today stays only while a shift of theirs is open.
  const showToday = !data.canEdit || Boolean(open);
  const view: Route =
    data.canEdit && !showToday && !["history", "earnings", "manage"].includes(route)
      ? "manage"
      : route === "manage" && !data.canEdit
        ? "today"
        : route;
  const manage = view === "manage";
  const tabs = [
    ...(showToday ? [["today", "Today", <ClockIcon key="i" />] as const] : []),
    ["history", "History", <ListIcon key="i" />] as const,
    ["earnings", "Earnings", <WalletIcon key="i" />] as const,
    ...(data.canEdit ? [["manage", "Manage", <GearIcon key="i" />] as const] : [])
  ];
  const current = view === "dsr" ? "today" : view === "how" ? "earnings" : view;
  const signOutLine = (
    <form action={signOut}>
      <button className="note" style={{ width: "100%", background: "none" }} type="submit">
        Signed in as {data.me.email}. <u>Sign out</u>
      </button>
    </form>
  );

  return (
    <div className={manage ? "pp wide" : "pp"}>
      <link href={FONTS} precedence="default" rel="stylesheet" />
      <div className="app">
        {manage ? (
          <>
            <Manage {...props} />
            {signOutLine}
          </>
        ) : data.canEdit && (view === "history" || view === "earnings") ? (
          <ManagerScreen {...props} key={view} view={view} />
        ) : view === "history" ? (
          <History {...props} />
        ) : view === "earnings" ? (
          <Earnings {...props} />
        ) : view === "how" ? (
          <HowItWorks {...props} />
        ) : view === "dsr" ? (
          <Dsr {...props} back={dsr.back} shiftId={dsr.id} />
        ) : (
          <>
            <Today {...props} gpsError={gps.error} position={gps.position} />
            {signOutLine}
          </>
        )}
        <nav
          aria-label="Main"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map(([value, label, icon]) => (
            <a
              aria-current={current === value ? "page" : undefined}
              className={current === value ? "on" : ""}
              href={`#${value}`}
              key={value}
            >
              {icon}
              {label}
            </a>
          ))}
        </nav>
      </div>
      {message ? (
        <div className="toast" role="status">
          {message}
        </div>
      ) : null}
    </div>
  );
}

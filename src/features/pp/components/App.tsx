"use client";

import "../pp.css";

import { useCallback, useEffect, useRef, useState } from "react";

import { signOut } from "@/features/auth/server/auth-actions";
import { calculateHaversineDistanceMeters } from "@/shared/location/distance";

import { onBreak } from "../lib";
import { backInStore, leftStore } from "../server/actions";
import type { AppData, Person } from "../types";
import { useNow, usePosition } from "./device";
import { Earnings, HowItWorks } from "./Earnings";
import { ClockIcon, GearIcon, ListIcon, WalletIcon } from "./icons";
import { Manage } from "./Manage";
import { Dsr, History } from "./Reports";
import { ManagerScreen } from "./Team";
import type { Act, Change, Route, ScreenProps, TeamProps } from "./shared";
import { Today } from "./Today";

const ROUTES: Route[] = ["today", "history", "earnings", "how", "dsr", "manage"];
const FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap";

/** The whole app is one page: tabs switch in the browser, with no page loads. */
export function App({ initial, initialTeam }: { initial: AppData; initialTeam: Person[] | null }) {
  const [data, setData] = useState(initial);
  const thisMonth = initial.today.slice(0, 7);
  const [teams, setTeams] = useState<TeamProps["teams"]>(() =>
    initialTeam ? { [thisMonth]: { at: Date.now(), team: initialTeam } } : {}
  );
  const [route, setRoute] = useState<Route>("today");
  const [dsr, setDsr] = useState<{ back: "today" | "history"; id: string | null }>({
    back: "today",
    id: null
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // Changes in flight, and a count that marks older reads as out of date.
  const pending = useRef(0);
  const version = useRef(0);
  const exclusive = useRef(false);
  const loading = useRef(new Map<string, Promise<void>>());
  const loadedAt = useRef<Record<string, number>>({});
  // The team that came with the page counts as just loaded.
  const seeded = useRef(Boolean(initialTeam));
  const dataAt = useRef(0);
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

  const reload = useCallback(async () => {
    const before = version.current;
    const response = await fetch("/api/app").catch(() => null);
    if (!response?.ok) return;
    const next = (await response.json()) as AppData;
    if (before === version.current && pending.current === 0) {
      dataAt.current = Date.now();
      setData(next);
    }
  }, []);

  /** Loads a month of team data, unless it was loaded in the last minute. */
  const loadTeam = useCallback<TeamProps["loadTeam"]>(
    (month, force = false) => {
      if (seeded.current) {
        seeded.current = false;
        loadedAt.current[thisMonth] = Date.now();
      }
      const running = loading.current.get(month);
      if (running) return running;
      if (!force && Date.now() - (loadedAt.current[month] ?? 0) < 60_000) return Promise.resolve();

      const before = version.current;
      const request = (async () => {
        const response = await fetch(`/api/app/team?month=${month}`).catch(() => null);
        if (!response?.ok) {
          toast("Could not load the team. Check your connection.");
          return;
        }
        const team = (await response.json()) as Person[];
        // Something changed while this was loading: do not replace newer data with it.
        const outdated = before !== version.current;
        if (!outdated) loadedAt.current[month] = Date.now();
        setTeams((current) =>
          outdated && current[month] ? current : { ...current, [month]: { at: Date.now(), team } }
        );
      })().finally(() => loading.current.delete(month));
      loading.current.set(month, request);
      return request;
    },
    [thisMonth, toast]
  );

  /** Shared by promoter and manager changes. */
  const perform = useCallback(
    async <T,>(
      work: () => Promise<{ data: T; error: null } | { data: null; error: string }>,
      instant: boolean,
      apply: (result: T) => void
    ) => {
      // A check-in or a new record must not be sent twice.
      if (!instant) {
        if (exclusive.current) {
          toast("Still saving. Try again in a moment.");
          return false;
        }
        exclusive.current = true;
        setBusy(true);
      }
      pending.current += 1;
      version.current += 1;
      let failed = false;

      try {
        const result = await work();
        if (result.error !== null) {
          failed = true;
          toast(result.error);
          return false;
        }
        // Only the last answer is shown, so earlier ones cannot undo newer taps.
        if (pending.current === 1) apply(result.data as T);
        return true;
      } catch {
        failed = true;
        toast("Could not save. Check your connection and try again.");
        return false;
      } finally {
        pending.current -= 1;
        if (!instant) {
          exclusive.current = false;
          setBusy(false);
        }
        if (failed && instant) {
          loadedAt.current = {};
          void reload();
        }
      }
    },
    [reload, toast]
  );

  const act = useCallback<Act>(
    (work, optimistic) => {
      if (optimistic) setData(optimistic);
      return perform(work, Boolean(optimistic), (next) => {
        dataAt.current = Date.now();
        setData(next);
      });
    },
    [perform]
  );

  const change = useCallback<Change>(
    async (work, options = {}) => {
      const instant = Boolean(options.data || options.team);
      if (options.data) setData(options.data);
      if (options.team) {
        const update = options.team;
        setTeams((current) =>
          Object.fromEntries(
            Object.entries(current).map(([month, entry]) => [
              month,
              entry && { at: entry.at, team: update(entry.team) }
            ])
          )
        );
      }
      if (options.done && instant) toast("Saving…");

      const ok = await perform(work, instant, (result) => {
        setData(result.app);
        loadedAt.current = { [thisMonth]: Date.now() };
        setTeams((current) => ({ ...current, [thisMonth]: { at: Date.now(), team: result.team } }));
      });
      if (!ok) void loadTeam(thisMonth, true);
      if (ok && options.done) toast(options.done);
      return ok;
    },
    [loadTeam, perform, thisMonth, toast]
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

  // Coming back after a while shows what changed meanwhile. It never blocks a tap.
  useEffect(() => {
    dataAt.current ||= Date.now();
    const wake = () => {
      if (document.visibilityState === "visible" && Date.now() - dataAt.current > 60_000) {
        void reload();
      }
    };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, [reload]);

  // Back inside the store area: an automatic break ends.
  const lastReturn = useRef(0);
  useEffect(() => {
    const store = data.stores.find((item) => item.id === open?.storeId);
    const position = gps.position;
    if (!open?.breaks.some((item) => item.a && !item.e)) return;
    if (!position || position.accuracy > 100) return;
    if (store?.latitude == null || store.longitude == null) return;
    const distance = calculateHaversineDistanceMeters(position, {
      latitude: store.latitude,
      longitude: store.longitude
    });
    // Waits before trying again, so a bad connection is not retried every second.
    if (distance > store.radius || pending.current > 0 || now - lastReturn.current < 30_000) return;
    lastReturn.current = now;
    void act(() => backInStore(position.latitude, position.longitude));
  }, [act, data.stores, gps.position, now, open]);

  // After a minute outside the store area: an automatic break, or check-out after a full shift.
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
    if (now - outsideSince.current >= 60_000 && pending.current === 0) {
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
            <Manage {...props} change={change} loadTeam={loadTeam} teams={teams} />
            {signOutLine}
          </>
        ) : data.canEdit && (view === "history" || view === "earnings") ? (
          <ManagerScreen
            {...props}
            change={change}
            key={view}
            loadTeam={loadTeam}
            teams={teams}
            view={view}
          />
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

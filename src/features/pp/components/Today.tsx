"use client";

import { useState } from "react";

import { calculateHaversineDistanceMeters } from "@/shared/location/distance";

import {
  breakSeconds,
  clock,
  dayLabel,
  FULL_SHIFT_SECONDS,
  distanceLabel,
  greeting,
  hm,
  longDay,
  mmss,
  money,
  onBreak,
  plain,
  span,
  stats,
  totals,
  workedSeconds
} from "../lib";
import {
  addSale,
  addVoiceNote,
  agree,
  checkIn,
  checkOut,
  removeSale,
  toggleBreak
} from "../server/actions";
import type { Sale, Shift } from "../types";
import { type Position, shrinkPhoto, useRecorder } from "./device";
import { ArrowIcon, CameraIcon, CrossIcon, MicIcon, PauseIcon } from "./icons";
import { LogOutButton } from "./logout";
import { ProductPicker } from "./product-picker";
import { DotsButton, Fill, useFill } from "./progress";
import { Head, NoteLines, type ScreenProps, Tile } from "./shared";

type GpsProps = { gpsError: string | null; position: Position | null };

export function MissedTiles({ data, openDsr }: Pick<ScreenProps, "data" | "openDsr">) {
  return data.shifts
    .filter((shift) => shift.checkOutAt && !shift.dsr)
    .reverse()
    .map((shift) => (
      <button
        className="amber wide60"
        key={shift.id}
        onClick={() => openDsr(shift.id, "today")}
        style={{ fontSize: 15, textAlign: "left" }}
        type="button"
      >
        <span>
          DSR not submitted · {dayLabel(shift.date)}, {span(shift)}
        </span>
        <ArrowIcon />
      </button>
    ));
}

export function Today(props: ScreenProps & GpsProps) {
  const { act, busy, data, now } = props;
  const open = data.shifts.find((shift) => !shift.checkOutAt);
  const first = data.me.name.split(/[ @]/)[0];
  const head = <Head sub={longDay(now)} title={`${greeting(now)}${first ? `, ${first}` : ""}`} />;

  if (!data.consented) {
    return (
      <>
        {head}
        <main>
          <Tile
            body="When you check in, we collect a selfie and your location. While a shift is open the app checks that you are still at the store. Your shift times, sales and voice notes are saved too. Your managers can see all of it. It is used to confirm attendance and work out your incentive. If you do not agree, speak to your manager."
            title="Before your first check-in"
          >
            <DotsButton className="pri" disabled={busy} onClick={() => act(agree)}>
              I agree
            </DotsButton>
          </Tile>
        </main>
      </>
    );
  }

  if (open) return <Working {...props} shift={open} />;

  return (
    <>
      {head}
      <main>
        {data.myStoreIds.length === 0 ? (
          <>
            <MissedTiles {...props} />
            <Tile
              body={
                data.canEdit
                  ? "Open Manage, add a store and products, then assign yourself under Team."
                  : "Your manager has not assigned you a store. Check back shortly."
              }
              title="No store assigned yet"
            >
              {data.canEdit ? (
                <button className="pri" onClick={() => props.go("manage")} type="button">
                  Open Manage
                </button>
              ) : (
                <button className="out" onClick={() => window.location.reload()} type="button">
                  Refresh
                </button>
              )}
            </Tile>
          </>
        ) : (
          <CheckIn {...props} />
        )}
      </main>
    </>
  );
}

function CheckIn(props: ScreenProps & GpsProps) {
  const arrive = useFill();
  const { act, busy, data, gpsError, position, toast } = props;
  const stores = data.stores.filter((store) => data.myStoreIds.includes(store.id));
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [selfie, setSelfie] = useState<{ file: File; url: string } | null>(null);
  const store = stores.find((item) => item.id === storeId) ?? stores[0]!;
  const done = data.shifts.filter((shift) => shift.date === data.today && shift.checkOutAt);
  const month = stats(data.sales);
  const total = totals(data.sales);

  const distance =
    position && store.latitude != null && store.longitude != null
      ? calculateHaversineDistanceMeters(position, {
          latitude: store.latitude,
          longitude: store.longitude
        })
      : null;
  const inside = distance != null && distance <= store.radius;
  const blocked = !selfie
    ? "Selfie needed first"
    : store.latitude == null
      ? "Store location not set"
      : distance == null
        ? "Finding your location"
        : !inside
          ? "You are outside the store area"
          : position!.accuracy > 100
            ? "GPS signal too weak"
            : null;

  async function takeSelfie(file: File | undefined) {
    if (!file) return;
    try {
      const small = await shrinkPhoto(file);
      setSelfie((previous) => {
        if (previous) URL.revokeObjectURL(previous.url);
        return { file: small, url: URL.createObjectURL(small) };
      });
    } catch {
      toast("Could not read the photo. Try again.");
    }
  }

  function submit() {
    if (!selfie || !position) return;
    const form = new FormData();
    form.set("storeId", store.id);
    form.set("latitude", String(position.latitude));
    form.set("longitude", String(position.longitude));
    form.set("accuracy", String(position.accuracy));
    form.set("selfie", selfie.file);
    void arrive.track((held) => act(held(() => checkIn(form))));
  }

  return (
    <>
      <MissedTiles {...props} />
      <div className="t greyb" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 10, height: 10, background: "var(--muted)" }} />
        <b>
          {done.length ? "Checked out. Start another shift when you are ready." : "Not checked in"}
        </b>
      </div>

      {stores.length > 1 ? (
        <section className="t deep stack">
          <label className="lbl" htmlFor="store">
            Choose your store for this shift
          </label>
          <select id="store" onChange={(event) => setStoreId(event.target.value)} value={store.id}>
            {stores.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <div className="sub14" style={{ color: "var(--soft)" }}>
            {store.address}
          </div>
        </section>
      ) : (
        <section className="t deep">
          <div className="lbl">Your store</div>
          <div className="big" style={{ fontSize: 21 }}>
            {store.name}
          </div>
          <div className="sub14" style={{ color: "var(--soft)" }}>
            {store.address}
          </div>
        </section>
      )}

      <div className="g2">
        <div className="t">
          <div className="lbl">Shift</div>
          <div className="big n20">
            {data.target.shiftStart} to {data.target.shiftEnd}
          </div>
        </div>
        <div className="t">
          <div className="lbl" style={{ color: inside ? "var(--green)" : "var(--red)" }}>
            Distance to store
          </div>
          <div className="big n20">{distance == null ? "…" : distanceLabel(distance)}</div>
          <div className="sub">
            {gpsError ??
              (distance == null
                ? "Reading GPS"
                : `${inside ? "Inside" : "Outside"} the ${plain(store.radius)} m area`)}
          </div>
        </div>
      </div>

      {selfie ? (
        <div className="t" style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          <img alt="Your selfie" className="thumb" src={selfie.url} />
          <div className="grow" style={{ fontWeight: 700 }}>
            Selfie taken
          </div>
          <label className="btn out">
            Retake
            <input
              accept="image/*"
              capture="user"
              className="vh"
              onChange={(event) => takeSelfie(event.target.files?.[0])}
              type="file"
            />
          </label>
        </div>
      ) : (
        <label
          className="btn dk"
          style={{ minHeight: 72, justifyContent: "flex-start", gap: 14, padding: "0 16px" }}
        >
          <CameraIcon />
          <span>
            <span style={{ display: "block", fontSize: 17 }}>Take check-in selfie</span>
            <span style={{ display: "block", fontSize: 13, fontWeight: 400, color: "#C9D3CE" }}>
              Step 1 of 2
            </span>
          </span>
          <input
            accept="image/*"
            capture="user"
            className="vh"
            onChange={(event) => takeSelfie(event.target.files?.[0])}
            type="file"
          />
        </label>
      )}

      {blocked ? (
        <div className="btn off big tall">
          <span>Check in</span>
          <span style={{ font: "600 13px Inter, sans-serif" }}>{blocked}</span>
        </div>
      ) : (
        <button
          className={arrive.filling ? "pri big tall filling" : "pri big tall"}
          disabled={busy || arrive.filling}
          onClick={submit}
          type="button"
        >
          <Fill state={arrive.state} />
          <span>{arrive.filling ? "Checking in…" : "Check in"}</span>
          <ArrowIcon />
        </button>
      )}
      <div className="note">
        Check-in needs a selfie and you inside the store area. Leaving the area while the app is
        open starts a break, or checks you out after 6 hours of work. Shifts also close 30 minutes
        after they end.
      </div>

      {done.length > 0 ? (
        <>
          <h2 className="sec">Today&apos;s shifts</h2>
          {done.map((shift) => {
            const sold = totals(data.sales.filter((sale) => sale.shiftId === shift.id));
            return (
              <button
                className="t"
                key={shift.id}
                onClick={() => props.openDsr(shift.id, "today")}
                style={{ justifyContent: "space-between", textAlign: "left", minHeight: 62 }}
                type="button"
              >
                <span>
                  <span style={{ display: "block", fontWeight: 700 }}>
                    {span(shift)} · {shift.storeName}
                  </span>
                  <span className="sub" style={{ display: "block" }}>
                    {plain(sold.units)} units · {money(sold.value)} ·{" "}
                    {shift.dsr ? `DSR sent ${hm(shift.dsr.submittedAt)}` : "DSR not sent"}
                  </span>
                </span>
                <ArrowIcon />
              </button>
            );
          })}
        </>
      ) : null}

      <h2 className="sec">This month</h2>
      <div className="g2">
        <div className="t">
          <div className="lbl">Units</div>
          <div className="big n24">{plain(total.units)}</div>
        </div>
        <div className="t">
          <div className="lbl">Sales, AED</div>
          <div className="big n24">{plain(total.value)}</div>
        </div>
      </div>
      <div className="t sub14">
        {plain(month.verifiedUnits)} verified, {plain(month.pendingUnits)} awaiting verification
      </div>
    </>
  );
}

export function SaleLines({
  act,
  locked,
  sales
}: {
  act?: ScreenProps["act"];
  locked: boolean;
  sales: Sale[];
}) {
  if (sales.length === 0) return <div className="line sub14">Nothing added yet.</div>;

  return sales.map((sale) => (
    <div className="line" key={sale.id}>
      <div className="grow">
        {sale.name}
        {sale.addedReason ? <div className="sub">Added by manager</div> : null}
      </div>
      <div className="sub14">× {sale.qty}</div>
      <div className="r" style={{ width: 84, fontWeight: 600 }}>
        {money(sale.qty * sale.price)}
      </div>
      {locked || sale.status !== "pending" || !act || sale.id.startsWith("new-") ? (
        <span style={{ width: 32 }} />
      ) : (
        <button
          aria-label={`Remove ${sale.name}`}
          className="icon x"
          onClick={() =>
            act(
              () => removeSale(sale.id),
              (data) => ({ ...data, sales: data.sales.filter((item) => item.id !== sale.id) })
            )
          }
          style={{ marginRight: -12 }}
          type="button"
        >
          <CrossIcon />
        </button>
      )}
    </div>
  ));
}

function Working(props: ScreenProps & GpsProps & { shift: Shift }) {
  const { act, busy, data, gpsError, now, position, shift, toast } = props;
  const [pick, setPick] = useState("");
  const [qty, setQty] = useState(1);
  const [confirming, setConfirming] = useState(false);
  const leave = useFill();
  const sales = data.sales.filter((sale) => sale.shiftId === shift.id);
  const notes = data.notes.filter((note) => note.shiftId === shift.id);
  const total = totals(sales);
  const resting = onBreak(shift);
  const running = shift.breaks.find((item) => !item.e);
  const rested = breakSeconds(shift, now);
  const product = data.products.find((item) => item.id === pick) ?? null;
  const store = data.stores.find((item) => item.id === shift.storeId);
  const recorder = useRecorder(
    (file, seconds) => {
      const form = new FormData();
      form.set("file", file);
      form.set("seconds", String(seconds));
      void act(() => addVoiceNote(form));
    },
    () => toast("The microphone is unavailable. Allow it in your browser settings.")
  );

  const distance =
    position && store?.latitude != null && store.longitude != null
      ? calculateHaversineDistanceMeters(position, {
          latitude: store.latitude,
          longitude: store.longitude
        })
      : null;
  const outside = !resting && distance != null && store != null && distance > store.radius;

  const short = workedSeconds(shift, now) < FULL_SHIFT_SECONDS;

  async function finish() {
    if (!confirming) {
      setConfirming(true);
      window.setTimeout(() => setConfirming(false), 4000);
      return;
    }
    setConfirming(false);
    const done = await leave.track((held) => act(held(checkOut)));
    if (done) props.openDsr(shift.id, "today");
  }

  return (
    <>
      <header className="col">
        <div className="t between mid">
          <h1 className="big h1">On shift</h1>
          <LogOutButton />
        </div>
        <div className="side">
          <div className="t deep" style={{ padding: "12px 16px" }}>
            <h2 style={{ fontSize: 15, fontWeight: 600 }}>{shift.storeName}</h2>
            <div className="sub">
              Checked in {hm(shift.checkInAt)} · {dayLabel(shift.date)}
            </div>
          </div>
          <button
            className={leave.filling ? "danger filling" : undefined}
            disabled={busy || leave.filling}
            onClick={finish}
            style={{ background: "var(--mid)", color: "#fff", fontWeight: 700, fontSize: 14 }}
            type="button"
          >
            <Fill state={leave.state} />
            <span aria-live="polite">
              {leave.filling ? "Checking out" : confirming ? "Tap again" : "Check out"}
            </span>
          </button>
        </div>
        <div className="side">
          <div className="t deep" style={{ padding: "12px 16px" }}>
            <div className="sub">
              {running
                ? `Paused · ${running.a ? "away from store" : "on break"} ${mmss((now - running.s) / 1000)}`
                : rested > 0
                  ? `Time on shift · breaks ${mmss(rested)}`
                  : "Time on shift"}
            </div>
            <div className="big n40">{clock(workedSeconds(shift, now))}</div>
          </div>
          <button
            aria-pressed={resting}
            onClick={() =>
              act(toggleBreak, (current) => ({
                ...current,
                shifts: current.shifts.map((item) => {
                  if (item.id !== shift.id) return item;
                  const at = Date.now();
                  return {
                    ...item,
                    breaks: onBreak(item)
                      ? item.breaks.map((b) => (b.e ? b : { ...b, e: at }))
                      : [...item.breaks, { s: at, e: null }]
                  };
                })
              }))
            }
            style={{
              flexDirection: "column",
              gap: 6,
              fontWeight: 700,
              fontSize: 14,
              background: resting ? "var(--amber)" : "var(--mid)",
              color: resting ? "var(--ink)" : "#fff"
            }}
            type="button"
          >
            <PauseIcon />
            {resting ? "End break" : "Start break"}
          </button>
        </div>
        <div
          className="t sub"
          style={{
            padding: "11px 16px",
            fontWeight: 600,
            background: outside ? "var(--red)" : "var(--grey)",
            color: outside ? "#fff" : "var(--ink)"
          }}
        >
          {running?.a
            ? "You left the store, so a break started. It ends when you are back."
            : resting
              ? "On break. Auto check-out is paused."
              : outside
                ? `Outside the store area · ${short ? "a break will start" : "you will be checked out"}`
                : distance == null
                  ? (gpsError ?? "Reading your location")
                  : `In the store area · ${distanceLabel(distance)} from the store. Leaving it ${short ? "starts a break" : "checks you out"}.`}
        </div>
      </header>
      <main>
        <MissedTiles {...props} />
        {data.products.length === 0 ? (
          <section className="t sub14">No products have been set up yet. Ask your manager.</section>
        ) : (
          <section className="t stack">
            <label className="lbl" htmlFor="pick">
              Add a sale
            </label>
            <ProductPicker onPick={setPick} picked={product} products={data.products} />
            <div style={{ display: "flex", gap: 2 }}>
              <button
                aria-label="Decrease quantity"
                className="greyb"
                onClick={() => setQty(Math.max(1, qty - 1))}
                style={{ width: 48, height: 48, fontSize: 22 }}
                type="button"
              >
                −
              </button>
              <div
                aria-live="polite"
                className="greyb"
                style={{
                  width: 48,
                  height: 48,
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700
                }}
              >
                {qty}
              </div>
              <button
                aria-label="Increase quantity"
                className="greyb"
                onClick={() => setQty(Math.min(99, qty + 1))}
                style={{ width: 48, height: 48, fontSize: 22 }}
                type="button"
              >
                +
              </button>
              <button
                className="pri add"
                disabled={!product}
                onClick={() => {
                  if (!product) return;
                  const amount = qty;
                  setQty(1);
                  setPick("");
                  void act(
                    () => addSale(product.id, amount),
                    (current) => ({
                      ...current,
                      sales: [
                        ...current.sales,
                        {
                          date: current.today,
                          id: `new-${crypto.randomUUID()}`,
                          name: product.name,
                          price: product.price,
                          qty: amount,
                          rate: product.rate,
                          shiftId: shift.id,
                          status: "pending",
                          time: Date.now()
                        }
                      ]
                    })
                  );
                }}
                style={{ flex: "1 1 0", marginLeft: 6, height: 48 }}
                type="button"
              >
                Add to this shift
              </button>
            </div>
          </section>
        )}
        <section className="t" style={{ paddingBottom: 0 }}>
          <h2 className="lbl" style={{ paddingBottom: 8 }}>
            Sold this shift
          </h2>
          <SaleLines act={act} locked={false} sales={sales} />
        </section>
        <div className="t deep between mid" style={{ minHeight: 52 }}>
          <b>
            Total · {plain(total.units)} {total.units === 1 ? "unit" : "units"}
          </b>
          <span className="big" style={{ fontSize: 22 }}>
            {money(total.value)}
          </span>
        </div>
        <section className="t" style={{ paddingBottom: 4 }}>
          <div className="between mid" style={{ paddingBottom: 8 }}>
            <h2 className="lbl">Voice notes</h2>
            <button
              className={recorder.startedAt ? "out red" : "out"}
              onClick={recorder.toggle}
              type="button"
            >
              <MicIcon />
              {recorder.startedAt ? `Stop · ${mmss((now - recorder.startedAt) / 1000)}` : "Record"}
            </button>
          </div>
          <NoteLines notes={notes} />
        </section>
      </main>
    </>
  );
}

"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";

import { parseGoogleMapsCoordinates } from "@/features/places/lib/google-maps-coordinates";

import {
  dayLabel,
  distanceLabel,
  hm,
  money,
  monthLabel,
  onBreak,
  plain,
  stats,
  totals
} from "../lib";
import {
  applyImport,
  deleteProduct,
  deleteStore,
  loadManage,
  saveAssignment,
  saveProduct,
  saveStore,
  setGate,
  verifySales
} from "../server/actions";
import type { AppData, Person, Product, Result, Store } from "../types";
import { downloadTemplate, type Preview, readImport } from "./excel";
import { Head, type ScreenProps, Tile } from "./shared";

type Managed = Result<{ app: AppData; team: Person[] }>;
type Change = (work: () => Promise<Managed>, done?: string) => Promise<boolean>;

export function Manage(props: ScreenProps) {
  const { act, busy, data, toast } = props;
  const [tab, setTab] = useState<"team" | "verify" | "setup">("team");
  const [team, setTeam] = useState<Person[] | null>(null);

  const change = useCallback<Change>(
    (work, done) =>
      act(async () => {
        const result = await work();
        if (result.error !== null) return result;
        setTeam(result.data.team);
        if (done) toast(done);
        return { data: result.data.app, error: null };
      }),
    [act, toast]
  );

  useEffect(() => {
    void change(loadManage);
  }, [change]);

  return (
    <>
      <Head
        right={
          <button className="out" disabled={busy} onClick={() => change(loadManage)} type="button">
            {busy ? "Loading" : "Refresh"}
          </button>
        }
        sub={monthLabel(data.today)}
        title="Manage"
      />
      <main>
        <div className="seg" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          {(
            [
              ["team", "Team"],
              ["verify", "Verify sales"],
              ["setup", "Setup"]
            ] as const
          ).map(([value, label]) => (
            <button
              aria-pressed={tab === value}
              className={tab === value ? "on" : ""}
              key={value}
              onClick={() => setTab(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        {team === null ? (
          <div className="t sub14">Loading team data.</div>
        ) : tab === "setup" ? (
          <Setup change={change} data={data} team={team} toast={toast} />
        ) : team.length === 0 ? (
          <Tile
            body="Invite your promoters from Users. They appear here once they have an account."
            title="No promoters yet"
          />
        ) : tab === "verify" ? (
          <Verify change={change} team={team} />
        ) : (
          team.map((person) => (
            <Member change={change} data={data} key={person.id} person={person} />
          ))
        )}
      </main>
    </>
  );
}

function Field({
  label,
  ...input
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      {label}
      <input {...input} />
    </label>
  );
}

const read = (form: HTMLFormElement) => {
  const values = new FormData(form);
  return {
    text: (name: string) => String(values.get(name) ?? "").trim(),
    number: (name: string) => Number(values.get(name) ?? 0) || 0,
    all: (name: string) => values.getAll(name).map(String)
  };
};

function Member({ change, data, person }: { change: Change; data: AppData; person: Person }) {
  const shift = person.todayShifts.at(-1);
  const month = stats(person.sales);
  const todayUnits = totals(person.sales.filter((sale) => sale.date === data.today)).units;
  const status = !shift
    ? "Not checked in today"
    : shift.checkOutAt
      ? `Checked out ${hm(shift.checkOutAt)}${shift.auto ? ` (auto: ${shift.autoReason})` : ""} from ${shift.storeName}`
      : `Checked in ${hm(shift.checkInAt)} at ${shift.storeName}${shift.distance != null ? ` · ${distanceLabel(shift.distance)} from store` : ""}${onBreak(shift) ? " · on break" : ""}`;

  return (
    <section className="t stack">
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        {shift?.selfieUrl ? (
          <a href={shift.selfieUrl} rel="noopener noreferrer" target="_blank">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
            <img alt="Check-in selfie" className="thumb" src={shift.selfieUrl} />
          </a>
        ) : (
          <div className="thumb" style={{ display: "grid", placeItems: "center", fontSize: 11 }}>
            No selfie
          </div>
        )}
        <div className="grow">
          <h2 style={{ fontSize: 17 }}>{person.name}</h2>
          <div className="sub14">
            {status}
            {person.todayShifts.length > 1 ? ` · ${person.todayShifts.length} shifts today` : ""}
          </div>
          <div className="sub">
            Today {plain(todayUnits)} units · month {plain(month.verifiedUnits)} verified,{" "}
            {plain(month.pendingUnits)} pending · accrued {money(month.accrued)}
          </div>
        </div>
      </div>
      <form
        className="frm"
        // Remounts with saved values after each change.
        key={JSON.stringify([person.storeIds, person.target])}
        onSubmit={(event) => {
          event.preventDefault();
          const form = read(event.currentTarget);
          void change(
            () =>
              saveAssignment(person.id, form.all("store"), {
                shiftStart: form.text("shiftStart"),
                shiftEnd: form.text("shiftEnd"),
                dailyTarget: form.number("dailyTarget"),
                monthlyTarget: form.number("monthlyTarget")
              }),
            "Saved."
          );
        }}
      >
        <fieldset style={{ gridColumn: "1 / -1", border: 0, padding: 0, margin: 0 }}>
          <legend className="sub">Stores this promoter can check in to</legend>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0 20px" }}>
            {data.stores.length === 0 ? <span className="sub">Add stores under Setup.</span> : null}
            {data.stores.map((store) => (
              <label
                key={store.id}
                style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
              >
                <input
                  defaultChecked={person.storeIds.includes(store.id)}
                  name="store"
                  type="checkbox"
                  value={store.id}
                />
                {store.name}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          defaultValue={person.target.shiftStart}
          label="Shift start"
          name="shiftStart"
          type="time"
        />
        <Field
          defaultValue={person.target.shiftEnd}
          label="Shift end"
          name="shiftEnd"
          type="time"
        />
        <Field
          defaultValue={person.target.dailyTarget || ""}
          label="Daily unit target"
          min={0}
          name="dailyTarget"
          type="number"
        />
        <Field
          defaultValue={person.target.monthlyTarget || ""}
          label="Monthly unit target"
          min={0}
          name="monthlyTarget"
          type="number"
        />
        <button className="pri" type="submit">
          Save
        </button>
      </form>
    </section>
  );
}

function Verify({ change, team }: { change: Change; team: Person[] }) {
  const people = team.filter((person) => person.sales.length > 0);
  if (people.length === 0) return <div className="t sub14">No sales logged this month.</div>;

  return people.map((person) => (
    <div className="col" key={person.id}>
      <h2 className="sec">{person.name}</h2>
      {[...new Set(person.sales.map((sale) => sale.date))]
        .sort()
        .reverse()
        .map((date) => {
          const sales = person.sales.filter((sale) => sale.date === date);
          const pending = sales.filter((sale) => sale.status === "pending").map((sale) => sale.id);
          const total = totals(sales);
          const sent = person.dsrDates.filter((item) => item === date).length;

          return (
            <section className="t" key={date} style={{ paddingBottom: 6 }}>
              <div className="between mid" style={{ paddingBottom: 8 }}>
                <div>
                  <b>{dayLabel(date)}</b>{" "}
                  <span className="sub">
                    {plain(total.units)} units · {money(total.value)} ·{" "}
                    {sent ? `${sent} DSR${sent > 1 ? "s" : ""} sent` : "DSR not sent"}
                  </span>
                </div>
                {pending.length ? (
                  <button
                    className="out"
                    onClick={() => change(() => verifySales(pending, "verified"))}
                    type="button"
                  >
                    Verify all {pending.length}
                  </button>
                ) : null}
              </div>
              {sales.map((sale) => (
                <div className="line" key={sale.id}>
                  <div className="grow">
                    {sale.name}{" "}
                    <span className="sub">
                      × {sale.qty} · {money(sale.qty * sale.price)} · {hm(sale.time)}
                    </span>
                  </div>
                  {(["verified", "rejected"] as const).map((status) => (
                    <button
                      aria-pressed={sale.status === status}
                      className={
                        sale.status !== status ? "out" : status === "verified" ? "pri" : "out red"
                      }
                      key={status}
                      onClick={() =>
                        change(() =>
                          verifySales([sale.id], sale.status === status ? "pending" : status)
                        )
                      }
                      type="button"
                    >
                      {status === "verified" ? "Verify" : "Reject"}
                    </button>
                  ))}
                </div>
              ))}
            </section>
          );
        })}
    </div>
  ));
}

function DeleteButton({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);

  return (
    <button
      className={armed ? "out red" : "out"}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
      type="button"
    >
      {armed ? "Tap again to delete" : "Delete"}
    </button>
  );
}

function StoreForm({
  change,
  done,
  store,
  toast
}: {
  change: Change;
  done: () => void;
  store: Store | null;
  toast: (message: string) => void;
}) {
  const saved = store?.latitude != null ? `${store.latitude}, ${store.longitude}` : "";
  const [location, setLocation] = useState(saved);

  function useHere() {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setLocation(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`),
      () => toast("Could not read your location."),
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  }

  return (
    <form
      className="frm"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = read(event.currentTarget);
        const point = location.trim() ? parseGoogleMapsCoordinates(location) : null;
        if (location.trim() && !point) {
          toast("Location not understood. Paste a Google Maps link or coordinates.");
          return;
        }
        const ok = await change(
          () =>
            saveStore({
              id: store?.id ?? null,
              name: form.text("name"),
              address: form.text("address"),
              latitude: point?.latitude ?? null,
              longitude: point?.longitude ?? null,
              radius: form.number("radius"),
              revenueTarget: form.number("revenueTarget"),
              revenueToDate: form.number("revenueToDate"),
              bonus: form.number("bonus")
            }),
          "Saved."
        );
        if (ok) done();
      }}
    >
      <Field defaultValue={store?.name} label="Store name" name="name" required />
      <Field defaultValue={store?.address} label="Address" name="address" />
      <Field
        label="Location (Maps link or lat, long)"
        onChange={(event) => setLocation(event.target.value)}
        value={location}
      />
      <button className="out" onClick={useHere} type="button">
        Use my location
      </button>
      <Field
        defaultValue={store?.radius ?? 150}
        label="Check-in area radius, m"
        min={10}
        name="radius"
        type="number"
      />
      <Field
        defaultValue={store?.revenueTarget || ""}
        label="Month revenue target, AED"
        min={0}
        name="revenueTarget"
        type="number"
      />
      <Field
        defaultValue={store?.revenueToDate || ""}
        label="Revenue to date, AED"
        min={0}
        name="revenueToDate"
        type="number"
      />
      <Field
        defaultValue={store?.bonus || ""}
        label="Store bonus, AED"
        min={0}
        name="bonus"
        type="number"
      />
      <button className="pri" type="submit">
        Save
      </button>
      {store ? <DeleteButton onConfirm={() => change(() => deleteStore(store.id))} /> : null}
    </form>
  );
}

function ProductForm({
  change,
  done,
  product
}: {
  change: Change;
  done: () => void;
  product: Product | null;
}) {
  return (
    <form
      className="frm"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = read(event.currentTarget);
        const ok = await change(
          () =>
            saveProduct({
              id: product?.id ?? null,
              name: form.text("name"),
              price: form.number("price"),
              rate: form.number("rate")
            }),
          "Saved."
        );
        if (ok) done();
      }}
    >
      <Field defaultValue={product?.name} label="Product name" name="name" required />
      <Field
        defaultValue={product?.price || ""}
        label="Price, AED"
        min={0}
        name="price"
        step="0.01"
        type="number"
      />
      <Field
        defaultValue={product?.rate || ""}
        label="Incentive per unit, AED"
        min={0}
        name="rate"
        step="0.01"
        type="number"
      />
      <button className="pri" type="submit">
        Save
      </button>
      {product ? <DeleteButton onConfirm={() => change(() => deleteProduct(product.id))} /> : null}
    </form>
  );
}

function Adder({ children, label }: { children: (done: () => void) => ReactNode; label: string }) {
  const [open, setOpen] = useState(false);

  return open ? (
    <section className="t">{children(() => setOpen(false))}</section>
  ) : (
    <button
      className="out"
      onClick={() => setOpen(true)}
      style={{ minHeight: 52, border: 0 }}
      type="button"
    >
      {label}
    </button>
  );
}

function Setup({
  change,
  data,
  team,
  toast
}: {
  change: Change;
  data: AppData;
  team: Person[];
  toast: (message: string) => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const count = (items: Array<{ id: string | null }>) => {
    const added = items.filter((item) => !item.id).length;
    return `${added} new, ${items.length - added} updated`;
  };
  const size = preview
    ? preview.plan.products.length + preview.plan.stores.length + preview.plan.team.length
    : 0;

  return (
    <>
      <h2 className="sec">Import from a sheet</h2>
      <section className="t stack">
        <div className="sub">
          One Excel file with up to three tabs: Products, Stores and Team. Download the template to
          see the columns. Rows are matched by name: existing ones are updated, new ones are added,
          nothing is deleted.
        </div>
        <div className="g2" style={{ gap: 8 }}>
          <button
            className="out"
            onClick={() =>
              downloadTemplate(data, team).catch(() => toast("Could not make the template."))
            }
            type="button"
          >
            Download template
          </button>
          <label className="btn pri">
            Upload sheet
            <input
              accept=".xlsx"
              className="vh"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                try {
                  setPreview(await readImport(file, data, team));
                } catch {
                  toast("That file could not be read. Use the template as a guide.");
                }
              }}
              type="file"
            />
          </label>
        </div>
      </section>
      {preview ? (
        <section className="t stack">
          <h2 style={{ fontSize: 16 }}>{size ? "Ready to import" : "Nothing to import"}</h2>
          <div className="sub14">Products: {count(preview.plan.products)}</div>
          <div className="sub14">Stores: {count(preview.plan.stores)}</div>
          <div className="sub14">Team: {preview.plan.team.length} assigned</div>
          {preview.problems.map((problem) => (
            <div className="sub14" key={problem} style={{ color: "var(--red)" }}>
              {problem}
            </div>
          ))}
          <div className="g2" style={{ gap: 8 }}>
            <button className="out" onClick={() => setPreview(null)} type="button">
              Cancel
            </button>
            {size ? (
              <button
                className="pri"
                onClick={async () => {
                  if (await change(() => applyImport(preview.plan), "Import applied."))
                    setPreview(null);
                }}
                type="button"
              >
                Apply import
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <h2 className="sec">Incentive rule</h2>
      <label className="t" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <input
          checked={data.gate}
          onChange={(event) => {
            const on = event.target.checked;
            void change(() => setGate(on), "Saved.");
          }}
          type="checkbox"
        />
        <span>
          Per piece incentive pays out only after the promoter reaches the monthly unit target
        </span>
      </label>

      <h2 className="sec">Stores</h2>
      {data.stores.map((store) => (
        <section className="t" key={JSON.stringify(store)}>
          <StoreForm change={change} done={() => {}} store={store} toast={toast} />
        </section>
      ))}
      <Adder label="Add a store">
        {(done) => <StoreForm change={change} done={done} store={null} toast={toast} />}
      </Adder>

      <h2 className="sec">Products</h2>
      {data.products.map((product) => (
        <section className="t" key={JSON.stringify(product)}>
          <ProductForm change={change} done={() => {}} product={product} />
        </section>
      ))}
      <Adder label="Add a product">
        {(done) => <ProductForm change={change} done={done} product={null} />}
      </Adder>

      {data.isAdmin ? (
        <>
          <h2 className="sec">Accounts</h2>
          <div className="g2">
            <a className="btn out" href="/users" style={{ border: 0 }}>
              Users and invites
            </a>
            <a className="btn out" href="/companies" style={{ border: 0 }}>
              Companies
            </a>
          </div>
        </>
      ) : null}
    </>
  );
}

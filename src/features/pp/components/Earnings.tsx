"use client";

import { type ReactNode, useState } from "react";

import { dayLabel, money, monthLabel, plain, stats } from "../lib";
import { LogOutButton } from "./logout";
import { BackHead, type ScreenProps } from "./shared";

const percent = (part: number, whole: number) =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

function TargetTile({
  bar,
  foot,
  label,
  main,
  right,
  side
}: {
  bar: ReactNode;
  foot?: string;
  label: string;
  main: string;
  right: string;
  side: string;
}) {
  return (
    <section className="t stack">
      <div className="between">
        <h2 className="lbl">{label}</h2>
        <div className="sub">{right}</div>
      </div>
      <div className="between">
        <div className="big n24">{main}</div>
        <div className="sub14">{side}</div>
      </div>
      {bar}
      {foot ? <div className="sub">{foot}</div> : null}
    </section>
  );
}

export function Earnings({ data, go }: ScreenProps) {
  const [tab, setTab] = useState<"progress" | "sales">("progress");
  const month = stats(data.sales);
  const { dailyTarget, monthlyTarget } = data.target;
  const gate = data.gate && monthlyTarget > 0;
  const reached = month.verifiedValue >= monthlyTarget;
  // Only approved sales count towards a target.
  const todayValue = stats(data.sales.filter((sale) => sale.date === data.today)).verifiedValue;
  const salesValue = month.verifiedValue + month.pendingValue;

  return (
    <>
      <header className="t between mid">
        <div>
          <h1 className="big h1">Earnings</h1>
          <div className="sub14">
            1 to {dayLabel(data.today).split(" ")[1]} {monthLabel(data.today)}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className="out" onClick={() => go("how")} type="button">
            How it&apos;s calculated
          </button>
          <LogOutButton />
        </div>
      </header>
      <main>
        <div className="g32">
          <section className="t deep">
            <h2 className="lbl">{gate && !reached ? "Incentive accrued" : "Incentive earned"}</h2>
            <div className="big n34">{money(month.accrued)}</div>
            <div className="sub">
              {!gate
                ? "Verified and payable"
                : reached
                  ? "Target reached. Payable."
                  : `Pays out at ${money(monthlyTarget)} verified sales`}
            </div>
          </section>
          <section className="t amber">
            <h2 className="lbl">Pending</h2>
            <div className="big n24">{money(month.pending)}</div>
            <div className="sub">To be verified</div>
          </section>
        </div>
        <div className="seg" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
          {(["progress", "sales"] as const).map((value) => (
            <button
              aria-pressed={tab === value}
              className={tab === value ? "on" : ""}
              key={value}
              onClick={() => setTab(value)}
              type="button"
            >
              {value === "progress" ? "Progress" : "Sales"}
            </button>
          ))}
        </div>

        {tab === "sales" ? (
          <>
            <section className="t stack">
              <h2 className="lbl">Sales to date</h2>
              <div className="between">
                <div className="big" style={{ fontSize: 26 }}>
                  {money(salesValue)}
                </div>
                <div className="sub14">{plain(month.verifiedUnits + month.pendingUnits)} units</div>
              </div>
              <div className="bar" style={{ height: 16 }}>
                <i style={{ width: `${percent(month.verifiedValue, salesValue)}%` }} />
                <i className="p" style={{ width: `${percent(month.pendingValue, salesValue)}%` }} />
              </div>
            </section>
            <div className="g2">
              <div className="t greenb">
                <div className="lbl">Verified · {plain(month.verifiedUnits)} units</div>
                <div className="big n20">{money(month.verifiedValue)}</div>
              </div>
              <div className="t amber">
                <div className="lbl">Unverified · {plain(month.pendingUnits)} units</div>
                <div className="big n20">{money(month.pendingValue)}</div>
              </div>
            </div>
            {month.rejectedUnits ? (
              <div className="t sub14">
                {plain(month.rejectedUnits)} rejected, which do not count.
              </div>
            ) : null}
            <div className="between sec">
              <h2>Incentive by product</h2>
              <div>Units verified + pending</div>
            </div>
            {Object.keys(month.byProduct).length === 0 ? (
              <div className="t sub14">No sales logged this month.</div>
            ) : (
              Object.entries(month.byProduct).map(([key, row]) => (
                <div
                  className="t"
                  key={key}
                  style={{ display: "flex", gap: 8, alignItems: "center" }}
                >
                  <div className="grow">
                    <div>{row.name}</div>
                    <div className="sub">{money(row.rate)} per unit</div>
                  </div>
                  <div className="sub14">
                    {plain(row.v)} + {plain(row.p)}
                  </div>
                  <div className="r" style={{ width: 80, fontWeight: 600 }}>
                    {money(row.v * row.rate)}
                  </div>
                </div>
              ))
            )}
          </>
        ) : (
          <>
            {dailyTarget > 0 ? (
              <TargetTile
                bar={
                  <div className="bar">
                    <i style={{ width: `${percent(todayValue, dailyTarget)}%` }} />
                  </div>
                }
                label="Today · your sales"
                main={`${money(todayValue)} of ${plain(dailyTarget)}`}
                right={`Target ${money(dailyTarget)}`}
                side={
                  todayValue >= dailyTarget
                    ? "Target met"
                    : `${money(dailyTarget - todayValue)} to go`
                }
              />
            ) : (
              <div className="t sub14">No daily target set.</div>
            )}
            {monthlyTarget > 0 ? (
              <TargetTile
                bar={
                  <div className="bar">
                    <i style={{ width: `${percent(month.verifiedValue, monthlyTarget)}%` }} />
                    <i
                      className="p"
                      style={{
                        width: `${Math.min(100 - percent(month.verifiedValue, monthlyTarget), percent(month.pendingValue, monthlyTarget))}%`
                      }}
                    />
                  </div>
                }
                foot={
                  reached
                    ? "Monthly target reached."
                    : `${money(monthlyTarget - month.verifiedValue)} more in verified sales${gate ? " and your incentive pays out." : " to reach your target."}`
                }
                label="This month · your sales"
                main={`${money(month.verifiedValue)} of ${plain(monthlyTarget)} verified`}
                right={`Target ${money(monthlyTarget)}`}
                side={`+ ${money(month.pendingValue)} pending`}
              />
            ) : (
              <div className="t sub14">No monthly target set.</div>
            )}
            {data.stores
              .filter((store) => data.myStoreIds.includes(store.id) && store.revenueTarget > 0)
              .map((store) => (
                <TargetTile
                  bar={
                    <div className="bar">
                      <i
                        style={{ width: `${percent(store.revenueToDate, store.revenueTarget)}%` }}
                      />
                    </div>
                  }
                  foot={
                    store.revenueToDate >= store.revenueTarget
                      ? `Store target reached.${store.bonus ? ` Bonus: ${money(store.bonus)}.` : ""}`
                      : `${money(store.revenueTarget - store.revenueToDate)} to go${store.bonus ? ` for the ${money(store.bonus)} store bonus.` : "."}`
                  }
                  key={store.id}
                  label={`This month · ${store.name}`}
                  main={money(store.revenueToDate)}
                  right={`Target ${money(store.revenueTarget)}`}
                  side={`${Math.round(percent(store.revenueToDate, store.revenueTarget))}%`}
                />
              ))}
          </>
        )}
      </main>
    </>
  );
}

function Step({
  amber,
  body,
  children,
  n,
  title
}: {
  amber?: boolean;
  body: string;
  children?: ReactNode;
  n: string;
  title: string;
}) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "48px minmax(0, 1fr)", gap: 2 }}>
      <div
        className={amber ? "big amber" : "big ink"}
        style={{ display: "flex", justifyContent: "center", paddingTop: 14, fontSize: 22 }}
      >
        {n}
      </div>
      <section className="t stack" style={{ gap: 6 }}>
        <h2 style={{ fontSize: 16 }}>{title}</h2>
        <div className="sub14">{body}</div>
        {children}
      </section>
    </div>
  );
}

export function HowItWorks({ data, go }: ScreenProps) {
  const month = stats(data.sales);
  const target = data.target.monthlyTarget;
  const gate = data.gate && target > 0;
  const bonuses = data.stores.filter(
    (store) => data.myStoreIds.includes(store.id) && store.revenueTarget > 0 && store.bonus > 0
  );
  let number = 1;

  return (
    <>
      <BackHead onBack={() => go("earnings")} title="How your incentive works" />
      <main>
        <Step
          body="A fixed amount for every verified unit you sell."
          n={String(number++)}
          title="You earn per piece"
        >
          <div>
            {data.products.map((product) => (
              <div className="line between" key={product.id}>
                <span>{product.name}</span>
                <b>{money(product.rate)}</b>
              </div>
            ))}
          </div>
        </Step>
        {target > 0 ? (
          <Step
            body={
              gate
                ? `Your per piece incentive pays out once you reach ${money(target)} in verified sales in the month.`
                : `Your target is ${money(target)} in verified sales. Your incentive is paid on every verified unit.`
            }
            n={String(number++)}
            title={gate ? "Hit your monthly sales target" : "Your monthly sales target"}
          />
        ) : null}
        {bonuses.map((store) => (
          <Step
            body={`${money(store.bonus)} extra if this store reaches ${money(store.revenueTarget)} in revenue for the month.`}
            key={store.id}
            n={String(number++)}
            title={`Store bonus · ${store.name}`}
          />
        ))}
        <Step
          amber
          body="Each sale you log is matched to the store's sales data. Until then it shows as pending."
          n="!"
          title="Only verified sales count"
        />
        <section className="t deep stack" style={{ gap: 6 }}>
          <h2 className="lbl">Your month so far</h2>
          <div className="big n20">
            {plain(month.verifiedUnits)} verified units = {money(month.accrued)}
          </div>
        </section>
      </main>
    </>
  );
}

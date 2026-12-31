"use client";

import { useRef, useState } from "react";

import { dayLabel, hm, money } from "../lib";
import { addMissedSale, shiftsFor } from "../server/actions";
import { MISSED_SALE_REASONS, type Person, type Product, type ShiftChoice } from "../types";
import { ProductPicker } from "./product-picker";
import { Fill, useFill } from "./progress";
import type { Change } from "./shared";

const shiftLabel = (shift: ShiftChoice) =>
  `${dayLabel(shift.date)} · ${shift.store} · ${hm(shift.from)} to ${shift.to ? hm(shift.to) : "now"}`;

/** Lets a manager add a sale a promoter missed, after checking it once. */
export function MissedSale({
  change,
  products,
  team,
  toast
}: {
  change: Change;
  products: Product[];
  team: Person[];
  toast: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [promoterId, setPromoterId] = useState("");
  const [shifts, setShifts] = useState<ShiftChoice[] | null>(null);
  const [shiftId, setShiftId] = useState("");
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const adding = useFill();

  const promoter = team.find((person) => person.id === promoterId) ?? null;
  const shift = shifts?.find((item) => item.id === shiftId) ?? null;
  const product = products.find((item) => item.id === productId) ?? null;
  const count = Number(qty);
  const ready =
    promoter && shift && product && Number.isInteger(count) && count >= 1 && count <= 99 && reason;

  const clear = () => {
    setOpen(false);
    setReview(false);
    setPromoterId("");
    setShifts(null);
    setShiftId("");
    setProductId("");
    setQty("1");
    setReason("");
  };

  // The shifts of whoever was picked last. A slower answer for someone else is dropped.
  const wanted = useRef("");
  async function choosePromoter(id: string) {
    wanted.current = id;
    setPromoterId(id);
    setShifts(null);
    setShiftId("");
    if (!id) return;
    const result = await shiftsFor(id).catch(() => null);
    if (wanted.current !== id) return;
    if (!result || result.error !== null) {
      toast(result?.error ?? "Could not load the shifts. Check your connection.");
      return;
    }
    setShifts(result.data);
  }

  if (!open) {
    return (
      <button className="out" onClick={() => setOpen(true)} type="button">
        + Add a missed sale
      </button>
    );
  }

  if (review && ready) {
    const lines = [
      ["Credit to", promoter.name],
      ["Shift", shiftLabel(shift)],
      ["Product", `${product.name} × ${count}`],
      ["Sales value", money(product.price * count)],
      ["Incentive", money(product.rate * count)],
      ["Reason", reason]
    ];
    return (
      <section className="t stack">
        <h2 style={{ fontSize: 16 }}>Check before adding</h2>
        {lines.map(([label, value]) => (
          <div className="line between" key={label}>
            <span className="sub">{label}</span>
            <b>{value}</b>
          </div>
        ))}
        <div className="g2" style={{ gap: 8 }}>
          <button
            className="out"
            disabled={adding.filling}
            onClick={() => setReview(false)}
            type="button"
          >
            Back
          </button>
          <button
            className={adding.filling ? "pri filling" : "pri"}
            disabled={adding.filling}
            onClick={async () => {
              const added = await adding.track((held) =>
                change(
                  held(() => addMissedSale({ productId, promoterId, qty: count, reason, shiftId })),
                  { done: `Sale added for ${promoter.name}.` }
                )
              );
              if (added) clear();
            }}
            type="button"
          >
            <Fill state={adding.state} />
            <span>{adding.filling ? "Adding…" : "Add sale"}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="t stack">
      <h2 style={{ fontSize: 16 }}>Add a missed sale</h2>
      <label className="sub" htmlFor="missed-who">
        Promoter
      </label>
      <ProductPicker
        id="missed-who"
        noMatch="No promoter matches."
        onPick={choosePromoter}
        picked={promoter}
        placeholder="Type a promoter name"
        products={team.map((person) => ({ id: person.id, name: person.name }))}
      />
      <label className="sub" htmlFor="missed-shift">
        Shift
      </label>
      <select
        disabled={!shifts?.length}
        id="missed-shift"
        onChange={(event) => setShiftId(event.target.value)}
        value={shiftId}
      >
        <option value="">
          {!promoterId
            ? "Choose a promoter first"
            : !shifts
              ? "Loading shifts"
              : shifts.length
                ? "Choose a shift"
                : "No shifts since last month"}
        </option>
        {shifts?.map((item) => (
          <option key={item.id} value={item.id}>
            {shiftLabel(item)}
          </option>
        ))}
      </select>
      <label className="sub" htmlFor="missed-product">
        Product
      </label>
      <ProductPicker
        id="missed-product"
        onPick={setProductId}
        picked={product}
        products={products}
      />
      <label className="sub" htmlFor="missed-qty">
        Quantity
      </label>
      <input
        id="missed-qty"
        inputMode="numeric"
        max={99}
        min={1}
        onChange={(event) => setQty(event.target.value)}
        type="number"
        value={qty}
      />
      <label className="sub" htmlFor="missed-reason">
        Reason
      </label>
      <select id="missed-reason" onChange={(event) => setReason(event.target.value)} value={reason}>
        <option value="">Choose a reason</option>
        {MISSED_SALE_REASONS.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <div className="g2" style={{ gap: 8 }}>
        <button className="out" onClick={clear} type="button">
          Cancel
        </button>
        <button className="pri add" disabled={!ready} onClick={() => setReview(true)} type="button">
          Review
        </button>
      </div>
    </section>
  );
}

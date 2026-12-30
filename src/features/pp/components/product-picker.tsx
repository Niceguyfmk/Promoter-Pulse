"use client";

import { useState } from "react";

import { money } from "../lib";
import type { Product } from "../types";

/** A box to type in, with the matching products listed under it. */
export function ProductPicker({
  onPick,
  picked,
  products
}: {
  onPick: (id: string) => void;
  picked: Product | null;
  products: Product[];
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const wanted = query.trim().toLowerCase();
  const matches = products.filter((item) => item.name.toLowerCase().includes(wanted));

  const show = () => {
    setActive(0);
    setOpen(true);
  };

  const choose = (item: Product) => {
    onPick(item.id);
    setQuery("");
    setOpen(false);
  };

  return (
    <div>
      <input
        aria-activedescendant={open && matches[active] ? `pick-${matches[active].id}` : undefined}
        aria-autocomplete="list"
        aria-controls="pick-list"
        aria-expanded={open}
        autoComplete="off"
        id="pick"
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(event) => {
          // Typing drops the earlier choice, so only a listed product can be added.
          onPick("");
          setQuery(event.target.value);
          show();
        }}
        onClick={show}
        onFocus={(event) => {
          event.target.select();
          show();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (!open || matches.length === 0) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : matches.length - 1;
            const next = (active + step) % matches.length;
            setActive(next);
            document
              .getElementById(`pick-${matches[next]!.id}`)
              ?.scrollIntoView({ block: "nearest" });
          }
          if (event.key === "Enter") {
            event.preventDefault();
            choose(matches[active]!);
          }
        }}
        placeholder="Type a product name"
        role="combobox"
        value={picked ? picked.name : query}
      />
      {open ? (
        <div className="options" id="pick-list" role="listbox">
          {matches.map((item, index) => (
            <div
              aria-selected={index === active}
              className="option"
              id={`pick-${item.id}`}
              key={item.id}
              onClick={() => choose(item)}
              // Keeps the focus in the box, so the list is still there when the tap lands.
              onMouseDown={(event) => event.preventDefault()}
              role="option"
            >
              <span>{item.name}</span>
              <span>{money(item.price)}</span>
            </div>
          ))}
          {matches.length === 0 ? <div className="option">No product matches.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

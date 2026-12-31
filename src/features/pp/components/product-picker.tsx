"use client";

import { useState } from "react";

import { money } from "../lib";

type Item = { id: string; name: string; price?: number };

/** A box to type in, with the matching products listed under it. */
export function ProductPicker({
  id = "pick",
  noMatch = "No product matches.",
  onPick,
  picked,
  placeholder = "Type a product name",
  products
}: {
  id?: string;
  noMatch?: string;
  onPick: (id: string) => void;
  picked: Item | null;
  placeholder?: string;
  products: Item[];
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

  const choose = (item: Item) => {
    onPick(item.id);
    setQuery("");
    setOpen(false);
  };

  return (
    <div>
      <input
        aria-activedescendant={open && matches[active] ? `${id}-${matches[active].id}` : undefined}
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        aria-expanded={open}
        autoComplete="off"
        id={id}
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
              .getElementById(`${id}-${matches[next]!.id}`)
              ?.scrollIntoView({ block: "nearest" });
          }
          if (event.key === "Enter") {
            event.preventDefault();
            choose(matches[active]!);
          }
        }}
        placeholder={placeholder}
        role="combobox"
        value={picked ? picked.name : query}
      />
      {open ? (
        <div className="options" id={`${id}-list`} role="listbox">
          {matches.map((item, index) => (
            <div
              aria-selected={index === active}
              className="option"
              id={`${id}-${item.id}`}
              key={item.id}
              onClick={() => choose(item)}
              // Keeps the focus in the box, so the list is still there when the tap lands.
              onMouseDown={(event) => event.preventDefault()}
              role="option"
            >
              <span>{item.name}</span>
              {item.price === undefined ? null : <span>{money(item.price)}</span>}
            </div>
          ))}
          {matches.length === 0 ? <div className="option">{noMatch}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

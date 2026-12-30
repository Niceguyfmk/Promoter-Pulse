"use client";

import { useState } from "react";

/** Fill, pause and fade together, matching the animations in pp.css. */
const RUN_MS = 1050;

// The forms are redrawn when a save lands, so the click time is kept outside the button.
const clicked = new Map<string, number>();

/** A form's Save button. Colour fills it from left to right when clicked. */
export function SaveButton({ id }: { id: string }) {
  const [run, setRun] = useState(() => {
    const at = clicked.get(id);
    const elapsed = at === undefined ? RUN_MS : Date.now() - at;
    return at !== undefined && elapsed < RUN_MS ? { at, elapsed } : null;
  });

  return (
    <button
      className="pri save-btn"
      onClick={(event) => {
        // A form with a missing field is not saved, so nothing fills.
        if (!event.currentTarget.form?.checkValidity()) return;
        const at = Date.now();
        clicked.set(id, at);
        setRun({ at, elapsed: 0 });
      }}
      type="submit"
    >
      {run ? (
        <i
          aria-hidden="true"
          key={run.at}
          style={{ animationDelay: `${-run.elapsed}ms, ${750 - run.elapsed}ms` }}
        />
      ) : null}
      <span>Save</span>
    </button>
  );
}

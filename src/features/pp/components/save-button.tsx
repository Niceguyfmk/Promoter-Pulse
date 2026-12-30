"use client";

import { useState, useSyncExternalStore } from "react";

type Run = { at: number; done: number | null };

// The forms are redrawn while saving, so progress is kept outside the button.
const runs = new Map<string, Run>();
const listeners = new Set<() => void>();

function set(id: string, run: Run | null) {
  if (run) runs.set(id, run);
  else runs.delete(id);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Drives the fill of the Save button with this id until `saving` settles. */
export async function trackSave(id: string, saving: Promise<boolean>) {
  const at = Date.now();
  set(id, { at, done: null });
  const ok = await saving;
  // A later click has its own fill. A failed save clears it, and the error is shown.
  if (runs.get(id)?.at === at) set(id, ok ? { at, done: Date.now() } : null);
  return ok;
}

/** A form's Save button. Colour creeps across while saving and completes once saved. */
export function SaveButton({ id }: { id: string }) {
  const run = useSyncExternalStore(
    subscribe,
    () => runs.get(id),
    () => undefined
  );
  const [drawnAt] = useState(() => Date.now());
  // A redrawn button carries on from where the last one was.
  const since = (time: number) => `${Math.min(0, time - drawnAt)}ms`;

  return (
    <button className="pri save-btn" type="submit">
      {run ? (
        <i
          aria-hidden="true"
          className={run.done ? "done" : undefined}
          key={run.at}
          style={{
            animationDelay: run.done
              ? `${since(run.at)}, ${since(run.done)}, calc(${since(run.done)} + 0.55s)`
              : since(run.at)
          }}
        />
      ) : null}
      <span>Save</span>
    </button>
  );
}

"use client";

import { type ReactNode, useState } from "react";

type State = "idle" | "wait" | "done";
type Answer = { error: string | null };

/** Long enough to see the fill reach the end before the screen changes. */
const FINISH_MS = 300;

/**
 * Progress for a button that waits on the server. Pass the server action through `held`, so the
 * fill completes before its result redraws the screen.
 */
export function useFill() {
  const [state, setState] = useState<State>("idle");

  const held =
    <T extends Answer>(work: () => Promise<T>) =>
    async () => {
      const result = await work();
      if (result.error === null) {
        setState("done");
        await new Promise((resolve) => window.setTimeout(resolve, FINISH_MS));
      }
      return result;
    };

  async function track<T>(run: (hold: typeof held) => Promise<T>) {
    setState("wait");
    try {
      return await run(held);
    } finally {
      setState("idle");
    }
  }

  return { filling: state !== "idle", state, track };
}

/** The colour inside a button with the `filling` class. */
export function Fill({ state }: { state: State }) {
  if (state === "idle") return null;
  return <i aria-hidden="true" className={state === "done" ? "fill done" : "fill"} />;
}

/** A button that shows three moving dots until its work is finished. */
export function DotsButton({
  children,
  className,
  disabled,
  onClick
}: {
  children: ReactNode;
  className: string;
  disabled?: boolean;
  onClick: () => Promise<unknown>;
}) {
  const [loading, setLoading] = useState(false);

  return (
    <button
      aria-busy={loading}
      className={loading ? `${className} dotted loading` : `${className} dotted`}
      disabled={disabled || loading}
      onClick={async () => {
        setLoading(true);
        try {
          await onClick();
        } finally {
          setLoading(false);
        }
      }}
      type="button"
    >
      <span>{children}</span>
      {loading ? (
        <span aria-hidden="true" className="dots">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </button>
  );
}

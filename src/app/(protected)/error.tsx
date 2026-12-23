"use client";

export default function ProtectedError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-8 py-16 text-center shadow-sm">
      <h3 className="text-xl font-semibold text-text">That did not work</h3>
      <p className="mt-2 text-sm text-text-2">
        The record may have changed since you opened it. Reload and try again.
      </p>
      <button
        className="mt-5 h-11 rounded-xl bg-ink px-5 text-sm font-bold text-white"
        onClick={reset}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}

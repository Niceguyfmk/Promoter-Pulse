"use client";

import { useEffect, useState } from "react";

function format(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** Time since check-in. Stops at `endedAt` once the shift is closed. */
export function ShiftTimer({
  endedAt = null,
  startedAt
}: {
  endedAt?: string | null;
  startedAt: string;
}) {
  const [elapsed, setElapsed] = useState<number | null>(null);

  useEffect(() => {
    const update = () => {
      const end = endedAt ? new Date(endedAt).getTime() : Date.now();
      setElapsed(Math.max(0, Math.floor((end - new Date(startedAt).getTime()) / 1000)));
    };

    update();
    if (endedAt) return;

    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [endedAt, startedAt]);

  return (
    <span className="font-[family-name:var(--font-pp-display)] text-[40px] font-bold leading-none tabular-nums">
      {elapsed == null ? "--:--:--" : format(elapsed)}
    </span>
  );
}

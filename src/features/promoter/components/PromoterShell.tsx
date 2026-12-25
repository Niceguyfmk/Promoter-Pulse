import type { CSSProperties, ReactNode } from "react";

import { PromoterNav } from "./PromoterNav";

// Loaded by the browser: next/font/google failed the production build on Vercel.
const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap";

const fonts = {
  fontFamily: "Inter, system-ui, sans-serif",
  "--font-pp-display": "'Space Grotesk', Inter, system-ui, sans-serif"
} as CSSProperties;

export function PromoterShell({
  children,
  email,
  name
}: {
  children: ReactNode;
  email: string;
  name: string;
}) {
  return (
    <div className="promo min-h-dvh bg-pp-ground text-pp-ink" style={fonts}>
      <link href={FONTS_URL} precedence="default" rel="stylesheet" />
      <div className="mx-auto min-h-dvh max-w-[480px] pb-[calc(env(safe-area-inset-bottom)+4.5rem)]">
        {children}
      </div>
      <PromoterNav email={email} name={name} />
    </div>
  );
}

import type { ReactNode } from "react";
import { Inter, Space_Grotesk } from "next/font/google";

import { PromoterNav } from "./PromoterNav";

const body = Inter({ subsets: ["latin"] });
const display = Space_Grotesk({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-pp-display"
});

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
    <div
      className={`promo min-h-dvh bg-pp-ground text-pp-ink ${body.className} ${display.variable}`}
    >
      <div className="mx-auto min-h-dvh max-w-[480px] pb-[calc(env(safe-area-inset-bottom)+4.5rem)]">
        {children}
      </div>
      <PromoterNav email={email} name={name} />
    </div>
  );
}

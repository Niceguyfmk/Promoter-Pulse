"use client";

import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { signOut } from "@/features/auth/server/auth-actions";
import { FormSubmitButton, LoadingLink } from "@/shared/loading";

const tabClass = "flex h-16 flex-col items-center justify-center gap-1 text-xs font-semibold";

export function PromoterNav({ email, name }: { email: string; name: string }) {
  const pathname = usePathname();
  const [accountOpen, setAccountOpen] = useState(false);
  const isHistory = pathname.startsWith("/reports");
  const close = () => setAccountOpen(false);

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[480px]">
      {accountOpen ? (
        <div className="space-y-3 border-t-2 border-pp-ink bg-white p-4">
          <div className="min-w-0">
            <p className="truncate font-bold">{name}</p>
            <p className="truncate text-sm text-pp-muted">{email}</p>
          </div>
          <form action={signOut}>
            <FormSubmitButton
              className="h-12 w-full bg-pp-ink text-sm font-bold text-white"
              loadingLabel="Signing out..."
              type="submit"
            >
              Sign out
            </FormSubmitButton>
          </form>
        </div>
      ) : null}
      <nav
        aria-label="Main"
        className="grid grid-cols-3 border-t border-pp-ground bg-white pb-[env(safe-area-inset-bottom)]"
      >
        <Tab active={!isHistory && !accountOpen} href="/activities" label="Today" onSelect={close}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </Tab>
        <Tab active={isHistory && !accountOpen} href="/reports" label="History" onSelect={close}>
          <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
        </Tab>
        <button
          aria-expanded={accountOpen}
          className={`${tabClass} ${accountOpen ? "text-pp-green" : "text-pp-muted"}`}
          onClick={() => setAccountOpen((open) => !open)}
          type="button"
        >
          <Icon>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
          </Icon>
          Account
        </button>
      </nav>
    </div>
  );
}

function Tab({
  active,
  children,
  href,
  label,
  onSelect
}: {
  active: boolean;
  children: ReactNode;
  href: "/activities" | "/reports";
  label: string;
  onSelect: () => void;
}) {
  return (
    <LoadingLink
      aria-current={active ? "page" : undefined}
      className={`${tabClass} ${active ? "text-pp-green" : "text-pp-muted"}`}
      href={href}
      onClick={onSelect}
    >
      <Icon>{children}</Icon>
      {label}
    </LoadingLink>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="h-[22px] w-[22px]"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      {children}
    </svg>
  );
}

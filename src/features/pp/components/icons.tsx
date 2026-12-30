import type { ReactNode } from "react";

function Svg({ children, size = 22 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width={size}
    >
      {children}
    </svg>
  );
}

export const ClockIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const ListIcon = () => (
  <Svg>
    <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
  </Svg>
);
export const WalletIcon = () => (
  <Svg>
    <rect height="13" width="18" x="3" y="6" />
    <path d="M3 10h18M15.5 14.5h2" />
  </Svg>
);
export const GearIcon = () => (
  <Svg>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
    <rect height="4" width="4" x="14" y="5" />
    <rect height="4" width="4" x="6" y="15" />
  </Svg>
);
export const ArrowIcon = () => (
  <Svg size={24}>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </Svg>
);
export const BackIcon = () => (
  <Svg size={24}>
    <path d="M20 12H5M11 6l-6 6 6 6" />
  </Svg>
);
export const CrossIcon = () => (
  <Svg size={18}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const CheckIcon = () => (
  <Svg size={18}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const PauseIcon = () => (
  <Svg>
    <path d="M8 5v14M16 5v14" />
  </Svg>
);
export const MicIcon = () => (
  <Svg size={18}>
    <rect height="11" rx="3" width="6" x="9" y="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </Svg>
);
export const CameraIcon = () => (
  <Svg size={30}>
    <path d="M4 8h3.5l1.5-2h6l1.5 2H20v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </Svg>
);
export const LogOutIcon = () => (
  <Svg>
    <path d="M10 4H4v16h6M9 12h11M15 7l5 5-5 5" />
  </Svg>
);

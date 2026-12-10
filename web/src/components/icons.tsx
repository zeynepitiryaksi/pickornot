import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function LogoMark(p: P) {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" {...p}>
      <path d="M16 2.5 5 6.6v8.2c0 6.6 4.5 11.9 11 14.7 6.5-2.8 11-8.1 11-14.7V6.6z" fill="var(--accent)" />
      <path
        d="M12.2 10.2c.5-.5 1.3-.5 1.7.1l1.3 1.8c.3.5.3 1.1-.1 1.5l-.8.8c.8 1.5 2 2.7 3.5 3.5l.8-.8c.4-.4 1-.4 1.5-.1l1.8 1.3c.6.4.6 1.2.1 1.7l-.9.9c-.8.8-2 1-3 .6-3.4-1.4-6-4-7.4-7.4-.4-1-.2-2.2.6-3z"
        fill="var(--on-accent)"
      />
    </svg>
  );
}
export const Dialpad = (p: P) => (
  <svg {...base} {...p} fill="currentColor" stroke="none">
    {[5, 12, 19].flatMap((x) => [4, 9.5, 15, 20.5].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" />))}
  </svg>
);
export const Lock = (p: P) => (
  <svg {...base} {...p}>
    <rect x="5" y="11" width="14" height="9" rx="2.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
export const ShieldCheck = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3 5 5.8v5.4c0 4.4 3 7.9 7 9.8 4-1.9 7-5.4 7-9.8V5.8z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </svg>
);
export const Warning = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 4 2.8 19.5h18.4z" />
    <path d="M12 10v4.5M12 17.4v.1" />
  </svg>
);
export const Check = (p: P) => (
  <svg {...base} {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const SearchMinus = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4M8.5 11h5" />
  </svg>
);
export const Card = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="6" width="18" height="12" rx="2.5" />
    <path d="M3 10.5h18M7 14.5h3" />
  </svg>
);
export const Clock = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const WalletIcon = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" />
    <rect x="4" y="8" width="16" height="11" rx="2.5" />
    <path d="M15.5 13.5h.1" />
  </svg>
);
export const Chevron = (p: P) => (
  <svg {...base} width={14} height={14} {...p}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const Sun = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </svg>
);
export const Moon = (p: P) => (
  <svg {...base} {...p}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
  </svg>
);

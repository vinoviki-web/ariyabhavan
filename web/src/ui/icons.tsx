import type { ReactNode, SVGProps } from 'react';

/** Stroke icons from the approved design boards (24×24 grid, 1.8 stroke). Decorative unless labelled. */
function Icon({ size = 20, strokeWidth = 1.8, children, ...rest }: SVGProps<SVGSVGElement> & { size?: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

type P = { size?: number; strokeWidth?: number };

export const BrandIcon = (p: P) => (
  <Icon size={22} {...p}>
    <rect x="4" y="9" width="16" height="6" rx="2" />
    <path d="M7 5.5h3M14 5.5h3M7 18.5h3M14 18.5h3" />
  </Icon>
);
export const DashboardIcon = (p: P) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </Icon>
);
export const QueueIcon = (p: P) => (
  <Icon {...p}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r="1" />
    <circle cx="4.5" cy="12" r="1" />
    <circle cx="4.5" cy="18" r="1" />
  </Icon>
);
export const FloorIcon = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="8" width="8" height="8" rx="2" />
    <rect x="14" y="6" width="7" height="12" rx="2" />
    <path d="M5 5.5h4M5 18.5h4" />
  </Icon>
);
export const PaperIcon = (p: P) => (
  <Icon {...p}>
    <path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z" />
    <path d="M14 3.5V8h4.5" />
    <path d="M9 13h6M9 16.5h4" />
  </Icon>
);
export const ChatIcon = (p: P) => (
  <Icon {...p}>
    <path d="M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 21l1.4-4.6A8.5 8.5 0 1 1 20.5 12z" />
  </Icon>
);
export const AdminIcon = (p: P) => (
  <Icon {...p}>
    <path d="M12 3.5 19.5 7v5c0 4.5-3.2 7.6-7.5 8.5-4.3-.9-7.5-4-7.5-8.5V7z" />
    <path d="m9 12 2 2 4-4" />
  </Icon>
);
export const SignOutIcon = (p: P) => (
  <Icon size={18} {...p}>
    <path d="M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5" />
    <path d="M10 16l-4-4 4-4M6 12h9.5" />
  </Icon>
);
export const MenuIcon = (p: P) => (
  <Icon size={22} {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);
export const PlusIcon = (p: P) => (
  <Icon size={18} strokeWidth={2.2} {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);
export const MailIcon = (p: P) => (
  <Icon {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m3.5 6.5 8.5 6 8.5-6" />
  </Icon>
);
export const LockIcon = (p: P) => (
  <Icon {...p}>
    <rect x="5" y="11" width="14" height="10" rx="2.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Icon>
);
export const EyeIcon = (p: P) => (
  <Icon {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);
export const EyeOffIcon = (p: P) => (
  <Icon {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
    <path d="M4 20 20 4" />
  </Icon>
);
export const ArrowRightIcon = (p: P) => (
  <Icon size={18} strokeWidth={2.2} {...p}>
    <path d="M5 12h13M13 6l6 6-6 6" />
  </Icon>
);
export const AlertIcon = (p: P) => (
  <Icon size={18} strokeWidth={2} {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16h.01" />
  </Icon>
);
export const ClockIcon = (p: P) => (
  <Icon size={18} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Icon>
);
export const PeopleIcon = (p: P) => (
  <Icon size={18} {...p}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20v-.5A5.5 5.5 0 0 1 8 14h2a5.5 5.5 0 0 1 5.5 5.5v.5" />
    <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20v-.5a5.5 5.5 0 0 0-3.5-5.1" />
  </Icon>
);
export const ChevronRightIcon = (p: P) => (
  <Icon size={16} strokeWidth={2} {...p}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);
export const CheckIcon = (p: P) => (
  <Icon size={20} strokeWidth={2.4} {...p}>
    <path d="M5 12.5 10 17l9-10" />
  </Icon>
);

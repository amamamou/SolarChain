export function LogoMark({ size = 30 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="logo-mark"
    >
      <rect width="64" height="64" rx="17" fill="currentColor" />
      <circle cx="32" cy="32" r="8.5" fill="#F2C66D" />
      <g stroke="#F2C66D" strokeWidth="3" strokeLinecap="round">
        <path d="M32 12v7" />
        <path d="M32 45v7" />
        <path d="M12 32h7" />
        <path d="M45 32h7" />
        <path d="M18.1 18.1l4.9 4.9" />
        <path d="M41 41l4.9 4.9" />
        <path d="M45.9 18.1 41 23" />
        <path d="M23 41l-4.9 4.9" />
      </g>
    </svg>
  );
}

export function Brand({ compact = false }) {
  return (
    <span className="brand-lockup">
      <LogoMark />
      <span className="brand-text">
        <span className="brand-name">SolarChain</span>
        {!compact && <span className="brand-tagline">Local energy network</span>}
      </span>
    </span>
  );
}

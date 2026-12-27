export const MicIcon = ({ on, className }: { on: boolean; className: string }) => (
  <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
    {on ? (
      <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
    ) : (
      <path
        d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3"
        strokeLinecap="round"
      />
    )}
  </svg>
);

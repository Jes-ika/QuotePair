/** Two overlapping cards: what you said, and what your notes say. */
export function Wordmark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2" y="4" width="13" height="16" rx="3" fill="#fdf1e3" stroke="#b4530a" strokeWidth="1.6" />
      <rect x="9" y="4" width="13" height="16" rx="3" fill="#e9f1fb" stroke="#1d5fa8" strokeWidth="1.6" />
    </svg>
  );
}

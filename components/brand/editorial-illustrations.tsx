import { cn } from "@/lib/utils";

/**
 * Two-tone editorial SVG illustration depicting a shared table plate and split receipt.
 */
export function TableShareSpotIllustration({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 180 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-auto w-36 shrink-0", className)}
    >
      {/* Shared table plate */}
      <circle cx="62" cy="64" r="40" fill="#EDE5D6" stroke="#1A2744" strokeWidth="2" />
      <circle
        cx="62"
        cy="64"
        r="27"
        fill="#FFFDF9"
        stroke="#1A2744"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />
      {/* Divided portions */}
      <path d="M62 37V91M35 64H89" stroke="#1A2744" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M62 64L89 64A27 27 0 0 0 62 37Z" fill="#D1381F" fillOpacity="0.18" />
      <circle cx="48" cy="50" r="4" fill="#D1381F" />
      <circle cx="76" cy="77" r="4" fill="#2E6B3E" />

      {/* Overlapping ticket slip */}
      <g transform="rotate(6 124 58)">
        <path
          d="M98 18H154V100L147 95L140 100L133 95L126 100L119 95L112 100L105 95L98 100V18Z"
          fill="#FFFDF9"
          stroke="#1A2744"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <line
          x1="107"
          y1="32"
          x2="145"
          y2="32"
          stroke="#1A2744"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="107"
          y1="44"
          x2="132"
          y2="44"
          stroke="#525B6E"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="107"
          y1="54"
          x2="138"
          y2="54"
          stroke="#525B6E"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="107"
          y1="66"
          x2="145"
          y2="66"
          stroke="#CFC4B0"
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />
        <rect x="107" y="75" width="38" height="10" rx="2" fill="#D1381F" />
      </g>
    </svg>
  );
}

import Link from "next/link";
import { cn } from "@/lib/utils";

interface LogoProps {
  href?: string;
  compact?: boolean;
  inverted?: boolean;
  className?: string;
}

export function Logo({ href = "/", compact = false, inverted = false, className }: LogoProps) {
  const content = (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      {/* Perforated two-tone split ticket emblem */}
      <span
        aria-hidden="true"
        className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg"
      >
        <svg
          width="36"
          height="36"
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Left half: Rojo Tomate */}
          <path
            d="M4 6C4 4.89543 4.89543 4 6 4H17.2V32L14 29.8L10.8 32L7.6 29.8L4 32V6Z"
            fill="#D1381F"
          />
          {/* Right half: Azul Tinta */}
          <path
            d="M18.8 4H30C31.1046 4 32 4.89543 32 6V32L28.4 29.8L25.2 32L22 29.8L18.8 32V4Z"
            fill={inverted ? "#F6F1E7" : "#1A2744"}
          />
          {/* Receipt lines */}
          <rect x="7.5" y="10" width="6.5" height="2" rx="1" fill="#FFFDF9" />
          <rect x="7.5" y="15" width="5" height="2" rx="1" fill="#FFFDF9" fillOpacity="0.85" />
          <rect
            x="22"
            y="10"
            width="6.5"
            height="2"
            rx="1"
            fill={inverted ? "#1A2744" : "#FFFDF9"}
          />
          <circle cx="25.25" cy="18.5" r="2.2" fill="#D1381F" />
        </svg>
      </span>

      {!compact && (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "font-display text-[17px] font-bold tracking-tight",
              inverted ? "text-ink-foreground" : "text-foreground",
            )}
          >
            TicketShare
          </span>
          <span
            className={cn(
              "mt-0.5 font-mono text-[10px] font-medium tracking-wider uppercase",
              inverted ? "text-ink-foreground/75" : "text-muted-foreground",
            )}
          >
            Cuenta por consumo
          </span>
        </span>
      )}
    </span>
  );

  if (!href) {
    return content;
  }

  return (
    <Link
      href={href}
      className="focus-visible:ring-ring inline-flex rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
    >
      {content}
    </Link>
  );
}

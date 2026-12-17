"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export type OAuthProviderStrategy = "oauth_google" | "oauth_apple";

interface OAuthProviderButtonsProps {
  disabled?: boolean;
  onSelectProvider: (strategy: OAuthProviderStrategy) => Promise<void>;
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.4c-.2 1.3-.9 2.4-2 3.1l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2H12z"
      />
      <path
        fill="#34A853"
        d="M6.5 14.3l-.7.6-2.5 2C5 20.1 8.2 22 12 22c2.9 0 5.3-1 7.1-2.6l-3.2-2.5c-.9.6-2.1 1-3.9 1-3 0-5.5-2-6.4-4.7z"
      />
      <path
        fill="#4A90E2"
        d="M3.3 7.1C2.5 8.6 2 10.2 2 12s.5 3.4 1.3 4.9l3.2-2.6c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3L3.3 7.1z"
      />
      <path
        fill="#FBBC05"
        d="M12 6c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 2.8 14.9 2 12 2 8.2 2 5 3.9 3.3 7.1l3.2 2.6C7.4 7.9 9.5 6 12 6z"
      />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-4 shrink-0">
      <path d="M16.4 12.7c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.7-1.3-.1-2.5.8-3.1.8-.6 0-1.6-.7-2.7-.7-1.4 0-2.7.8-3.4 2-.1.2-1.4 2.5-.4 6 .6 1.5 1.5 3.2 2.6 3.1 1-.1 1.4-.7 2.7-.7s1.6.7 2.7.7c1.1 0 1.9-1.4 2.5-2.9.8-1.6 1.1-3.1 1.1-3.2 0 0-2-.8-2-3.2zM14.3 6.5c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2z" />
    </svg>
  );
}

export function OAuthProviderButtons({
  disabled = false,
  onSelectProvider,
}: OAuthProviderButtonsProps) {
  const [activeProvider, setActiveProvider] = useState<OAuthProviderStrategy | null>(null);

  const handleClick = async (strategy: OAuthProviderStrategy) => {
    if (disabled || activeProvider !== null) return;
    setActiveProvider(strategy);
    try {
      await onSelectProvider(strategy);
    } finally {
      setActiveProvider(null);
    }
  };

  const isBusy = disabled || activeProvider !== null;

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      <Button
        type="button"
        variant="outline"
        disabled={isBusy}
        onClick={() => void handleClick("oauth_google")}
        className="bg-background hover:bg-secondary/60 border-border-strong/70 h-11 w-full cursor-pointer font-medium"
      >
        {activeProvider === "oauth_google" ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <GoogleMark />
        )}
        <span>Google</span>
      </Button>

      <Button
        type="button"
        variant="outline"
        disabled={isBusy}
        onClick={() => void handleClick("oauth_apple")}
        className="bg-background hover:bg-secondary/60 border-border-strong/70 h-11 w-full cursor-pointer font-medium"
      >
        {activeProvider === "oauth_apple" ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <AppleMark />
        )}
        <span>Apple</span>
      </Button>
    </div>
  );
}

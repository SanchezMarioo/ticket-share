"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getClientEnv } from "@/lib/env";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  resetKey?: number;
  onTokenChange: (token: string | null) => void;
}

const TURNSTILE_SCRIPT_ID = "cf-turnstile-api-script";

export function TurnstileWidget({ resetKey = 0, onTokenChange }: TurnstileWidgetProps) {
  const isDevelopment = process.env.NODE_ENV === "development";
  const siteKey = getClientEnv().NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const containerId = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [scriptError, setScriptError] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (isDevelopment || !siteKey) {
      return;
    }

    let cancelled = false;

    function mountWidget() {
      if (cancelled || !containerRef.current || !window.turnstile || !siteKey) {
        return;
      }

      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore already-removed widgets.
        }
        widgetIdRef.current = null;
      }

      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "light",
        callback: (token) => {
          onTokenChangeRef.current(token);
        },
        "expired-callback": () => {
          onTokenChangeRef.current(null);
        },
        "error-callback": () => {
          onTokenChangeRef.current(null);
        },
      });
    }

    if (window.turnstile) {
      mountWidget();
    } else {
      let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement("script");
        script.id = TURNSTILE_SCRIPT_ID;
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }

      const handleLoad = () => {
        mountWidget();
      };
      const handleError = () => {
        if (!cancelled) {
          setScriptError(true);
          onTokenChangeRef.current(null);
        }
      };

      script.addEventListener("load", handleLoad);
      script.addEventListener("error", handleError);

      return () => {
        cancelled = true;
        script?.removeEventListener("load", handleLoad);
        script?.removeEventListener("error", handleError);
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // Ignore cleanup errors.
          }
          widgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors.
        }
        widgetIdRef.current = null;
      }
    };
  }, [isDevelopment, siteKey]);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current && window.turnstile) {
      onTokenChangeRef.current(null);
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetKey]);

  if (isDevelopment) {
    return null;
  }

  if (!siteKey) {
    return (
      <Alert>
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>CAPTCHA Turnstile pendiente de configurar</AlertTitle>
        <AlertDescription className="text-xs">
          Define <code>NEXT_PUBLIC_TURNSTILE_SITE_KEY</code> y <code>TURNSTILE_SECRET_KEY</code> en
          tu entorno para habilitar el acceso de invitados sin cuenta.
        </AlertDescription>
      </Alert>
    );
  }

  if (scriptError) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" aria-hidden="true" />
        <AlertTitle>No pudimos cargar el CAPTCHA</AlertTitle>
        <AlertDescription className="text-xs">
          Comprueba tu conexión o recarga la página para completar la verificación anti-bots.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-1.5">
      <div id={containerId} ref={containerRef} className="min-h-[65px]" />
    </div>
  );
}

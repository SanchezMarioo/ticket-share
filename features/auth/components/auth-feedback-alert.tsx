"use client";

import { AlertCircle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

interface AuthFeedbackAlertProps {
  tone: "error" | "success" | "info";
  title?: string;
  message: string;
  className?: string;
}

export function AuthFeedbackAlert({ tone, title, message, className }: AuthFeedbackAlertProps) {
  const toneClasses = {
    error: "border-destructive-border bg-destructive-surface text-destructive",
    success: "border-success-border bg-success-surface text-success-foreground",
    info: "border-info-border bg-info-surface text-info-foreground",
  }[tone];

  return (
    <Alert
      variant={tone === "error" ? "destructive" : "default"}
      aria-live="polite"
      className={cn(toneClasses, className)}
    >
      {tone === "error" ? (
        <AlertCircle className="size-4" aria-hidden="true" />
      ) : tone === "success" ? (
        <CheckCircle2 className="size-4" aria-hidden="true" />
      ) : (
        <Info className="size-4" aria-hidden="true" />
      )}
      {title && <AlertTitle className="font-semibold">{title}</AlertTitle>}
      <AlertDescription className="text-current/95">{message}</AlertDescription>
    </Alert>
  );
}

export function AuthPendingInline({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

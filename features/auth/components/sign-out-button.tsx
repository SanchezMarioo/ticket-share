"use client";

import { useClerk } from "@clerk/nextjs";
import { type VariantProps } from "class-variance-authority";
import { Loader2, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button, type buttonVariants } from "@/components/ui/button";
import { mapAuthError } from "@/features/auth/services/auth-errors";
import { getClientEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

interface SignOutButtonProps {
  redirectTo?: string;
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
  className?: string;
  label?: string;
  onSignedOut?: () => void;
}

function ClerkSignOutButton({
  redirectTo = "/sign-in",
  variant = "outline",
  size = "default",
  className,
  label = "Cerrar sesión",
  onSignedOut,
}: SignOutButtonProps) {
  const clerk = useClerk();
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);

    try {
      await clerk.signOut({ redirectUrl: redirectTo });
      onSignedOut?.();
      router.replace(redirectTo);
      router.refresh();
    } catch (error) {
      const mapped = mapAuthError(error, "sign_out");
      toast.error(mapped.message);
      setIsSigningOut(false);
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={isSigningOut}
      onClick={() => void handleSignOut()}
      className={cn("cursor-pointer gap-2", className)}
    >
      {isSigningOut ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="size-4" aria-hidden="true" />
      )}
      <span>{isSigningOut ? "Cerrando sesión..." : label}</span>
    </Button>
  );
}

export function SignOutButton(props: SignOutButtonProps) {
  const hasClerkKey = Boolean(getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  if (!hasClerkKey) {
    return null;
  }

  return <ClerkSignOutButton {...props} />;
}

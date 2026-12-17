"use client";

import { Show } from "@clerk/nextjs";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getClientEnv } from "@/lib/env";

export function LandingAuthNav() {
  const hasClerkKey = Boolean(getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  if (!hasClerkKey) {
    return (
      <>
        <Button asChild variant="outline" size="sm" className="bg-card">
          <Link href="/sign-in">Entrar</Link>
        </Button>
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link href="/sign-up">Crear cuenta</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <Show when="signed-out">
        <Button asChild variant="outline" size="sm" className="bg-card">
          <Link href="/sign-in">Entrar</Link>
        </Button>
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link href="/sign-up">Crear cuenta</Link>
        </Button>
      </Show>

      <Show when="signed-in">
        <Button asChild variant="outline" size="sm" className="bg-card">
          <Link href="/dashboard">Dashboard</Link>
        </Button>
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link href="/rooms/new">Crear sala</Link>
        </Button>
      </Show>
    </>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BarChart3,
  FolderKanban,
  Home,
  KeyRound,
  LayoutDashboard,
  Plus,
  ReceiptText,
  Scale,
  Settings,
  SlidersHorizontal,
  User,
} from "lucide-react";
import {
  ProfileDialog,
  RoomsBrowserDialog,
  SettingsDialog,
} from "@/components/layout/workspace-dialogs";
import { ComandaStamp } from "@/components/brand/ticket-motifs";
import { JoinRoomDialog } from "@/components/shared/join-room-dialog";
import { Logo } from "@/components/shared/logo";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDemoWorkspace } from "@/features/rooms/context/demo-workspace-context";
import { cn } from "@/lib/utils";

interface WorkspaceShellProps {
  children: ReactNode;
}

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  const pathname = usePathname();
  const { user, rooms, uiMode, setUiMode } = useDemoWorkspace();

  const [joinOpen, setJoinOpen] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const roomPathMatch = /^\/rooms\/([^/]+)/.exec(pathname);
  const activeRoomIdFromUrl =
    roomPathMatch && roomPathMatch[1] && roomPathMatch[1] !== "new" ? roomPathMatch[1] : null;
  const fallbackRoomId = rooms[0]?.id ?? "cena-viernes";
  const balanceTargetHref = `/rooms/${activeRoomIdFromUrl ?? fallbackRoomId}/balance`;

  const isDashboard = pathname === "/dashboard";
  const isCreateRoom = pathname === "/rooms/new";
  const isInsideRoom = Boolean(activeRoomIdFromUrl) && !pathname.endsWith("/balance");
  const isBalance = pathname.endsWith("/balance");

  return (
    <div className="bg-background min-h-screen lg:flex">
      {/* Desktop Sidebar — Toasted Editorial Rail */}
      <aside className="border-border bg-secondary/75 hidden w-64 shrink-0 flex-col border-r lg:flex">
        <div className="border-border flex h-16 items-center border-b border-dashed px-5">
          <Logo href="/" />
        </div>

        <div className="flex flex-1 flex-col justify-between overflow-y-auto p-4">
          <div className="space-y-6">
            {/* Primary actions */}
            <div className="space-y-2">
              <Button asChild className="w-full justify-start gap-2 font-semibold shadow-xs">
                <Link href="/rooms/new">
                  <Plus className="size-4" aria-hidden="true" />
                  <span>Nueva sala</span>
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setJoinOpen(true)}
                className="bg-card border-border-strong/70 w-full justify-start gap-2"
              >
                <KeyRound className="size-4" aria-hidden="true" />
                <span>Unirse con código</span>
              </Button>
            </div>

            {/* Main navigation */}
            <nav aria-label="Navegación principal" className="space-y-1">
              <p className="text-muted-foreground px-2.5 pb-1 font-mono text-[10px] font-semibold tracking-widest uppercase">
                Archivo · Comandas
              </p>

              <Link
                href="/dashboard"
                className={cn(
                  "flex items-center gap-2.5 rounded-lg border border-transparent px-3 py-2 text-sm font-medium transition-colors",
                  isDashboard
                    ? "border-border bg-card text-foreground border-l-primary border-l-[3px] font-semibold shadow-[var(--shadow-subtle)]"
                    : "text-foreground/85 hover:bg-card/60 hover:text-foreground",
                )}
              >
                <LayoutDashboard
                  className={cn("size-4 shrink-0", isDashboard && "text-primary")}
                  aria-hidden="true"
                />
                <span>Dashboard</span>
              </Link>

              <button
                type="button"
                onClick={() => setRoomsOpen(true)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-transparent px-3 py-2 text-left text-sm font-medium transition-colors",
                  isInsideRoom || isBalance
                    ? "border-border bg-card text-foreground border-l-primary border-l-[3px] font-semibold shadow-[var(--shadow-subtle)]"
                    : "text-foreground/85 hover:bg-card/60 hover:text-foreground",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <FolderKanban
                    className={cn("size-4 shrink-0", (isInsideRoom || isBalance) && "text-primary")}
                    aria-hidden="true"
                  />
                  <span>Salas</span>
                </span>
                <span className="border-border bg-background text-ink tabular-amount rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                  {rooms.length}
                </span>
              </button>

              <Link
                href="/dashboard#estadisticas"
                className="text-foreground/85 hover:bg-card/60 hover:text-foreground flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors"
              >
                <BarChart3 className="size-4 shrink-0" aria-hidden="true" />
                <span>Resumen</span>
              </Link>
            </nav>

            {/* Quick rooms index styled like numbered stubs */}
            <div className="border-border space-y-2 border-t border-dashed pt-4">
              <p className="text-muted-foreground px-2.5 font-mono text-[10px] font-semibold tracking-widest uppercase">
                Mesas abiertas
              </p>
              <div className="space-y-1">
                {rooms.slice(0, 4).map((room) => {
                  const active = activeRoomIdFromUrl === room.id;
                  return (
                    <Link
                      key={room.id}
                      href={`/rooms/${room.id}`}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                        active
                          ? "bg-ink text-ink-foreground font-semibold"
                          : "text-foreground/80 hover:bg-card/70 hover:text-foreground font-medium",
                      )}
                    >
                      <span className="truncate">{room.name}</span>
                      <span
                        className={cn(
                          "shrink-0 font-mono text-[10px] whitespace-nowrap",
                          active ? "text-ink-foreground/80" : "text-muted-foreground",
                        )}
                      >
                        {room.code}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Account & Settings */}
          <div className="border-border mt-6 space-y-1 border-t border-dashed pt-4">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="text-foreground/85 hover:bg-card/70 hover:text-foreground flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors"
            >
              <User className="size-4 shrink-0" aria-hidden="true" />
              <span>Perfil</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="text-foreground/85 hover:bg-card/70 hover:text-foreground flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <Settings className="size-4 shrink-0" aria-hidden="true" />
                <span>Configuración</span>
              </span>
              {uiMode !== "normal" && <ComandaStamp label={uiMode} tone="warning" />}
            </button>

            <div className="border-border bg-card mt-3 flex items-center gap-2.5 rounded-xl border px-3 py-2.5 shadow-[var(--shadow-subtle)]">
              <ParticipantAvatar
                participant={{
                  name: user.name,
                  initials: user.initials,
                  color: user.color,
                  isFinished: false,
                }}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="text-foreground truncate text-xs font-semibold">{user.name}</p>
                <p className="text-muted-foreground truncate font-mono text-[10px]">
                  COMENSAL · DEMO
                </p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & Tablet Top Header */}
        <header className="border-border bg-card/95 sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 backdrop-blur-sm lg:hidden">
          <Logo href="/" />

          <div className="flex items-center gap-1.5">
            {uiMode !== "normal" && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setUiMode("normal")}
                className="border-warning-border bg-warning-surface text-warning-foreground font-mono uppercase"
              >
                {uiMode}
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setJoinOpen(true)}
              className="bg-background h-9 gap-1.5 px-2.5 font-mono text-xs"
            >
              <KeyRound className="size-3.5" aria-hidden="true" />
              <span>Código</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Abrir menú de perfil y ajustes"
                  className="focus-visible:ring-ring rounded-full outline-none focus-visible:ring-2"
                >
                  <ParticipantAvatar
                    participant={{
                      name: user.name,
                      initials: user.initials,
                      color: user.color,
                      isFinished: false,
                    }}
                    size="default"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <p className="text-sm font-semibold">{user.name}</p>
                  <p className="text-muted-foreground text-xs font-normal">{user.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setProfileOpen(true)}>
                  <User className="size-4" />
                  <span>Perfil</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                  <SlidersHorizontal className="size-4" />
                  <span>Configuración y estados</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/">
                    <Home className="size-4" />
                    <span>Volver a inicio público</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegación móvil"
        className="border-border-strong/70 bg-card/95 fixed right-0 bottom-0 left-0 z-40 border-t px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-center gap-1">
          <Link
            href="/dashboard"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
              isDashboard ? "text-primary font-semibold" : "text-muted-foreground",
            )}
          >
            <LayoutDashboard className="size-5" aria-hidden="true" />
            <span>Inicio</span>
          </Link>

          <button
            type="button"
            onClick={() => setRoomsOpen(true)}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
              isInsideRoom ? "text-primary font-semibold" : "text-muted-foreground",
            )}
          >
            <ReceiptText className="size-5" aria-hidden="true" />
            <span>Salas</span>
          </button>

          <Link
            href="/rooms/new"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-[11px] font-semibold transition-colors",
              isCreateRoom ? "text-primary" : "text-primary",
            )}
          >
            <span className="bg-primary text-primary-foreground flex size-9 items-center justify-center rounded-xl shadow-xs">
              <Plus className="size-5" aria-hidden="true" />
            </span>
            <span>Crear</span>
          </Link>

          <Link
            href={balanceTargetHref}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors",
              isBalance ? "text-primary font-semibold" : "text-muted-foreground",
            )}
          >
            <Scale className="size-5" aria-hidden="true" />
            <span>Balance</span>
          </Link>

          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="text-muted-foreground flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors"
          >
            <User className="size-5" aria-hidden="true" />
            <span>Perfil</span>
          </button>
        </div>
      </nav>

      {/* Interactive Modals */}
      <JoinRoomDialog open={joinOpen} onOpenChange={setJoinOpen} />
      <RoomsBrowserDialog
        open={roomsOpen}
        onOpenChange={setRoomsOpen}
        onOpenJoinByCode={() => setJoinOpen(true)}
      />
      <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

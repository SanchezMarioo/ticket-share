"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, KeyRound, ReceiptText, Scale, Utensils } from "lucide-react";
import { TableShareSpotIllustration } from "@/components/brand/editorial-illustrations";
import {
  ComandaStamp,
  ThermalLeader,
  TicketDivider,
  TicketShell,
} from "@/components/brand/ticket-motifs";
import { JoinRoomDialog } from "@/components/shared/join-room-dialog";
import { Logo } from "@/components/shared/logo";
import { ParticipantAvatar } from "@/components/shared/participant-avatar";
import { PendingUnitsBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { MOCK_ROOMS } from "@/features/rooms/fixtures/mock-rooms";
import {
  computeRoomBalancePreview,
  formatCents,
  formatQuantity,
  summarizeProductAllocation,
} from "@/features/rooms/services/room-preview";
import { cn } from "@/lib/utils";

const EDITORIAL_PROCESS = [
  {
    number: "01",
    title: "Abre la sala y reúne los tickets",
    body: "Crea una mesa compartida en segundos. Puedes juntar la cena, las copas y el taxi de vuelta bajo un único código compartible.",
  },
  {
    number: "02",
    title: "Cada comensal marca lo suyo",
    body: "Cada persona señala sus platos, bebidas o medias raciones. El propio ticket muestra cuántas unidades quedan todavía sin asignar.",
  },
  {
    number: "03",
    title: "Cuenta cuadrada al último céntimo",
    body: "El desglose atribuye impuestos, propinas, descuentos y ajustes de ±0,01 € con total claridad para que nadie pague de más.",
  },
];

export function LandingView() {
  const [joinOpen, setJoinOpen] = useState(false);

  const previewRoom = MOCK_ROOMS[0];
  const previewTicket = previewRoom?.tickets[0];
  const previewProducts = previewTicket?.products.slice(0, 5) ?? [];
  const previewParticipants = previewRoom?.participants.slice(0, 4) ?? [];
  const previewBalance = previewRoom ? computeRoomBalancePreview(previewRoom) : null;

  const [selectedParticipantId, setSelectedParticipantId] = useState<string>(
    previewParticipants[0]?.id ?? "part-mario",
  );

  const selectedParticipant =
    previewParticipants.find((p) => p.id === selectedParticipantId) ?? previewParticipants[0];
  const selectedBalanceEntry = previewBalance?.participants.find(
    (item) => item.participant.id === selectedParticipant?.id,
  );
  const selectedTicketShare = selectedBalanceEntry?.ticketBreakdown.find(
    (tb) => tb.ticketId === previewTicket?.id,
  );

  return (
    <div className="bg-background min-h-screen">
      {/* Editorial Header */}
      <header className="border-border bg-background/95 sticky top-0 z-30 border-b backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo href="/" />

          <nav
            aria-label="Secciones principales"
            className="text-muted-foreground hidden items-center gap-6 text-sm font-medium md:flex"
          >
            <a href="#como-funciona" className="hover:text-foreground transition-colors">
              Cómo funciona
            </a>
            <a href="#transparencia" className="hover:text-foreground transition-colors">
              Transparencia
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setJoinOpen(true)}
              className="hidden gap-1.5 font-mono text-xs sm:inline-flex"
            >
              <KeyRound className="size-3.5" aria-hidden="true" />
              <span>Unirse</span>
            </Button>
            <Button asChild variant="outline" size="sm" className="bg-card">
              <Link href="/dashboard">Dashboard</Link>
            </Button>
            <Button asChild size="sm" className="hidden sm:inline-flex">
              <Link href="/rooms/new">Crear sala</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero — Asymmetric Editorial Spread (7 / 5) */}
        <section className="mx-auto max-w-6xl px-4 pt-8 pb-12 sm:px-6 sm:pt-12 lg:pt-14 lg:pb-16">
          <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="space-y-6 pt-2 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2.5">
                <ComandaStamp label="Cuenta por consumo" tone="primary" />
                <span className="text-muted-foreground font-mono text-xs">
                  N.º 01 · Cenas, viajes y grupos
                </span>
              </div>

              <h1 className="font-display text-foreground text-4xl leading-[1.04] font-extrabold tracking-tight sm:text-5xl lg:text-[3.5rem]">
                Compartir la mesa no significa{" "}
                <span className="text-primary underline decoration-2 underline-offset-8">
                  dividir a ciegas
                </span>
                .
              </h1>

              <p className="text-muted-foreground max-w-[54ch] text-base leading-relaxed sm:text-lg">
                <strong className="text-foreground font-semibold">
                  Una cuenta. Cada uno con lo suyo.
                </strong>{" "}
                Crea una sala, incorpora los tickets y deja que cada persona marque los productos y
                cantidades que consumió realmente.
              </p>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Button asChild size="lg" className="h-12 gap-2 px-6 text-sm font-semibold">
                  <Link href="/rooms/new">
                    <span>Crear una sala</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => setJoinOpen(true)}
                  className="bg-card border-border-strong h-12 gap-2 px-5 text-sm font-semibold"
                >
                  <KeyRound className="size-4" aria-hidden="true" />
                  <span>Unirse con código</span>
                </Button>
              </div>

              {/* Editorial rule strip */}
              <div className="border-border grid grid-cols-1 gap-4 border-t border-dashed pt-5 sm:grid-cols-3">
                <div>
                  <p className="font-mono text-xs font-semibold uppercase">Sin deudas ni pagos</p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    Calcula cuánto asume cada comensal; nunca fuerza transferencias.
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xs font-semibold uppercase">Raciones y mitades</p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    Unidades completas o medias porciones para platos al centro.
                  </p>
                </div>
                <div>
                  <p className="font-mono text-xs font-semibold uppercase">Varios tickets</p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    Reúne restaurante, helados y transporte en una misma sala.
                  </p>
                </div>
              </div>
            </div>

            {/* Interactive Live Comanda Ticket */}
            <div className="lg:col-span-5">
              <TicketShell perforatedBottom contentClassName="p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] font-semibold tracking-wider uppercase">
                      Comanda en vivo · {previewRoom?.code}
                    </p>
                    <h2 className="font-display text-foreground mt-0.5 text-lg font-bold">
                      {previewTicket?.merchant}
                    </h2>
                    <p className="text-muted-foreground font-mono text-[11px]">
                      {previewTicket?.dateLabel} · Mesa 04
                    </p>
                  </div>
                  <ComandaStamp label="DEMO INTERACTIVA" tone="ink" tilted />
                </div>

                {/* Clickable comensales */}
                <div className="mt-4 space-y-1.5">
                  <p className="text-muted-foreground font-mono text-[10px] font-semibold tracking-wider uppercase">
                    Pulsa un comensal para ver su consumo en el ticket:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {previewParticipants.map((participant) => {
                      const active = selectedParticipant?.id === participant.id;
                      return (
                        <button
                          key={participant.id}
                          type="button"
                          onClick={() => setSelectedParticipantId(participant.id)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                            active
                              ? "border-ink bg-ink text-ink-foreground"
                              : "border-border bg-background hover:bg-secondary text-foreground",
                          )}
                        >
                          <ParticipantAvatar participant={participant} size="sm" />
                          <span>{participant.shortName.split(" ")[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <TicketDivider />

                {/* Receipt lines highlighting selected person's items */}
                <div className="space-y-2.5">
                  {previewProducts.map((product) => {
                    const summary = summarizeProductAllocation(product);
                    const personQty = selectedParticipant
                      ? (product.consumptions[selectedParticipant.id] ?? 0)
                      : 0;

                    return (
                      <div
                        key={product.id}
                        className={cn(
                          "rounded-lg px-2 py-1.5 transition-colors",
                          personQty > 0 ? "bg-primary-subtle/75" : "opacity-80",
                        )}
                      >
                        <ThermalLeader
                          label={
                            <span className="inline-flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold">
                                {formatQuantity(product.quantity)}×
                              </span>
                              <span className="max-w-[11rem] truncate sm:max-w-[14rem]">
                                {product.name}
                              </span>
                            </span>
                          }
                          value={formatCents(summary.lineTotalCents)}
                        />
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-muted-foreground font-mono text-[11px]">
                            {personQty > 0 ? (
                              <strong className="text-primary font-semibold">
                                {selectedParticipant?.shortName.split(" ")[0]}: ×
                                {formatQuantity(personQty)} (
                                {formatCents(Math.round(personQty * product.unitPriceCents))})
                              </strong>
                            ) : (
                              "Sin consumo propio en esta línea"
                            )}
                          </span>
                          <PendingUnitsBadge
                            pendingUnits={summary.pendingUnits}
                            excessUnits={summary.excessUnits}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <TicketDivider />

                {/* Bottom live stub total */}
                <div className="space-y-2">
                  <ThermalLeader
                    label={`Parte de ${selectedParticipant?.shortName.split(" ")[0] ?? "Mario"} en este ticket`}
                    value={formatCents(selectedTicketShare?.totalCents ?? 0)}
                    sublabel="Incluye su proporción de servicio, cupón y propina"
                    highlight
                  />

                  <div className="flex items-center justify-between gap-2 pt-2">
                    <Link
                      href="/rooms/cena-viernes"
                      className="text-primary hover:text-primary-hover inline-flex items-center gap-1 text-xs font-semibold transition-colors"
                    >
                      <span>Editar esta sala completa</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                    <Link
                      href="/rooms/cena-viernes/balance"
                      className="text-ink hover:text-primary font-mono text-xs font-semibold underline underline-offset-4 transition-colors"
                    >
                      Ver balance
                    </Link>
                  </div>
                </div>
              </TicketShell>
            </div>
          </div>
        </section>

        {/* Section 2: Deep Ink Editorial Spread — No white cookie-cutter boxes */}
        <section
          id="como-funciona"
          className="bg-ink text-ink-foreground scroll-mt-16 py-14 sm:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 border-b border-white/15 pb-8 md:flex-row md:items-end">
              <div className="max-w-xl space-y-2">
                <p className="text-primary font-mono text-xs font-semibold tracking-widest uppercase">
                  Cómo funciona la mesa
                </p>
                <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                  Del papel térmico al reparto exacto en tres gestos.
                </h2>
              </div>
              <p className="text-ink-foreground/75 max-w-sm text-sm">
                Diseñado para usarse entre varios en la propia sobremesa o al volver de un viaje,
                sin hojas de cálculo.
              </p>
            </div>

            <ol className="mt-8 grid divide-y divide-white/15 md:grid-cols-3 md:divide-x md:divide-y-0">
              {EDITORIAL_PROCESS.map((item) => (
                <li
                  key={item.number}
                  className="flex flex-col justify-between gap-4 py-6 md:px-7 md:py-2 md:first:pl-0 md:last:pr-0"
                >
                  <span className="font-display text-primary/90 text-5xl leading-none font-extrabold tracking-tighter">
                    {item.number}
                  </span>
                  <div className="space-y-2">
                    <h3 className="font-display text-xl font-bold">{item.title}</h3>
                    <p className="text-ink-foreground/75 text-sm leading-relaxed">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Section 3: Asymmetric Transparency Ledger */}
        <section
          id="transparencia"
          className="mx-auto max-w-6xl scroll-mt-16 px-4 py-14 sm:px-6 sm:py-16"
        >
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-5">
              <TableShareSpotIllustration className="w-40" />
              <h2 className="font-display text-foreground text-3xl leading-tight font-bold tracking-tight">
                Sabes de dónde sale hasta el último céntimo.
              </h2>
              <p className="text-muted-foreground text-sm leading-relaxed sm:text-base">
                Cuando un ticket incluye descuentos de grupo, suplementos de terraza o propinas,
                TicketShare los reparte en proporción al consumo real y muestra explícitamente si
                hizo falta un ajuste de <span className="font-mono font-semibold">±0,01 €</span>{" "}
                para cuadrar el total.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Button asChild variant="outline" className="bg-card border-border-strong gap-2">
                  <Link href="/rooms/cena-viernes/balance">
                    <Scale className="size-4" aria-hidden="true" />
                    <span>Ver ejemplo de balance</span>
                  </Link>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-7">
              <TicketShell perforatedTop perforatedBottom contentClassName="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ReceiptText className="text-primary size-4" aria-hidden="true" />
                    <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                      Desglose individual · Comprobante transparente
                    </span>
                  </div>
                  <ComandaStamp label="Cuadrado 100%" tone="success" />
                </div>

                <TicketDivider />

                <div className="space-y-3">
                  <ThermalLeader
                    label="0,5× Pizza Quattro Formaggi"
                    value="7,90 €"
                    sublabel="Compartida al centro (15,80 € / ud)"
                  />
                  <ThermalLeader label="1× Tagliatelle Carbonara Tartufata" value="16,90 €" />
                  <ThermalLeader label="2× Cerveza Alhambra Reserva 1925" value="7,60 €" />
                </div>

                <TicketDivider />

                <div className="space-y-2.5">
                  <ThermalLeader label="Suplemento terraza / IVA proporcional" value="+1,05 €" />
                  <ThermalLeader label="Cupón mesa grupo aplicado" value="-1,40 €" />
                  <ThermalLeader label="Propina mesa proporcional" value="+1,17 €" />
                  <ThermalLeader
                    label="Ajuste por redondeo de céntimos"
                    value="0,00 €"
                    sublabel="Garantiza que la suma de todos los comensales iguala el ticket"
                  />
                </div>

                <TicketDivider />

                <ThermalLeader label="Total asumido en este ticket" value="33,22 €" highlight />
              </TicketShell>
            </div>
          </div>
        </section>

        {/* Closing Action Strip */}
        <section className="border-border bg-secondary/70 border-t py-10 sm:py-12">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center">
            <div className="space-y-1">
              <div className="text-primary flex items-center gap-2 font-mono text-xs font-semibold uppercase">
                <Utensils className="size-3.5" aria-hidden="true" />
                <span>Prototipo visual · Sesión interactiva</span>
              </div>
              <h2 className="font-display text-foreground text-2xl font-bold tracking-tight">
                Prueba la mesa completa en el Dashboard o abre una sala nueva.
              </h2>
            </div>

            <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
              <Button asChild variant="outline" className="bg-card border-border-strong h-11 px-5">
                <Link href="/dashboard">Ir al Dashboard</Link>
              </Button>
              <Button asChild className="h-11 gap-2 px-5 font-semibold">
                <Link href="/rooms/new">
                  <span>Crear sala nueva</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-border bg-background border-t py-6">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 px-4 text-xs sm:flex-row sm:items-center sm:px-6">
          <span>TicketShare · Cada persona paga por lo que realmente consume</span>
          <div className="flex items-center gap-4 font-mono">
            <Link href="/dashboard" className="hover:text-foreground transition-colors">
              Dashboard
            </Link>
            <Link href="/rooms/cena-viernes" className="hover:text-foreground transition-colors">
              Sala demo
            </Link>
            <Link
              href="/rooms/cena-viernes/balance"
              className="hover:text-foreground transition-colors"
            >
              Balance demo
            </Link>
          </div>
        </div>
      </footer>

      <JoinRoomDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </div>
  );
}

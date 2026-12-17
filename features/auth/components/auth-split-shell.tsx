import type { ReactNode } from "react";
import { ComandaStamp, TicketDivider, TicketShell } from "@/components/brand/ticket-motifs";
import { Logo } from "@/components/shared/logo";

interface AuthSplitShellProps {
  title: string;
  subtitle: string;
  stampLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const VALUE_POINTS = [
  {
    code: "01",
    title: "Cada cual lo suyo",
    detail: "Marca exactamente tus platos, raciones y bebidas sin promedios injustos.",
  },
  {
    code: "02",
    title: "Cuentas cuadradas al céntimo",
    detail: "Propinas, descuentos y sobrantes compartidos calculados con precisión.",
  },
  {
    code: "03",
    title: "Colaboración al instante",
    detail: "Comparte sala con tu grupo para revisar cada ticket desde cualquier pantalla.",
  },
];

export function AuthSplitShell({
  title,
  subtitle,
  stampLabel = "Acceso seguro",
  children,
  footer,
}: AuthSplitShellProps) {
  return (
    <div className="bg-background min-h-screen overflow-x-hidden">
      <header className="border-border bg-background/95 border-b lg:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo href="/" />
          <ComandaStamp label={stampLabel} tone="ink" />
        </div>
      </header>

      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl grid-cols-1 lg:min-h-screen lg:grid-cols-12">
        {/* Desktop Editorial Brand Panel */}
        <aside className="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:py-10 lg:pr-8 lg:pl-6">
          <div>
            <Logo href="/" />
          </div>

          <div className="border-border bg-ink text-ink-foreground relative my-8 rounded-2xl border p-8 shadow-[var(--shadow-paper)]">
            <div className="flex items-center justify-between gap-2">
              <ComandaStamp
                label="La Mesa & La Comanda"
                tone="ink"
                className="border-ink-foreground/25 bg-ink-foreground/10 text-ink-foreground"
              />
              <span className="text-ink-foreground/65 font-mono text-[11px] uppercase">
                N.º Cuenta
              </span>
            </div>

            <h2 className="font-display mt-5 text-3xl leading-[1.08] font-bold tracking-tight">
              Una cuenta. Cada persona con lo que consumió.
            </h2>

            <p className="text-ink-foreground/80 mt-3 text-sm leading-relaxed">
              Accede a tus salas compartidas, sube tickets y revisa exactamente qué parte te
              corresponde sin hojas de cálculo.
            </p>

            <TicketDivider notchBgClass="bg-background" className="my-6 opacity-35" />

            <dl className="space-y-4">
              {VALUE_POINTS.map((item) => (
                <div key={item.code} className="flex items-start gap-3">
                  <dt className="border-ink-foreground/25 bg-ink-foreground/10 text-ink-foreground mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                    {item.code}
                  </dt>
                  <dd className="min-w-0">
                    <p className="text-ink-foreground text-sm font-semibold">{item.title}</p>
                    <p className="text-ink-foreground/75 mt-0.5 text-xs leading-relaxed">
                      {item.detail}
                    </p>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <p className="text-muted-foreground font-mono text-[11px]">
            TicketShare · Reparto transparente por consumo real
          </p>
        </aside>

        {/* Focused Auth Form Column */}
        <main className="flex flex-col justify-center px-4 py-8 sm:px-6 lg:col-span-7 lg:py-12 lg:pl-8">
          <div className="mx-auto w-full max-w-md min-w-0">
            <TicketShell contentClassName="p-6 sm:p-8">
              <div className="space-y-2">
                <div className="hidden lg:block">
                  <ComandaStamp label={stampLabel} tone="ink" />
                </div>
                <h1 className="font-display text-foreground text-2xl font-bold tracking-tight sm:text-[1.75rem]">
                  {title}
                </h1>
                <p className="text-muted-foreground text-sm leading-relaxed">{subtitle}</p>
              </div>

              <div className="mt-6">{children}</div>
            </TicketShell>

            {footer && <div className="mt-5 text-center text-sm">{footer}</div>}
          </div>
        </main>
      </div>
    </div>
  );
}

/**
 * Formats integer minor units (cents) as localized currency (e.g., 1580 -> "15,80 €").
 */
export function formatCents(cents: number, currency = "EUR", locale = "es-ES"): string {
  const normalizedCurrency = /^[A-Z]{3}$/.test(currency.toUpperCase())
    ? currency.toUpperCase()
    : "EUR";
  const amount = cents / 100;

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: normalizedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${normalizedCurrency}`;
  }
}

/**
 * Formats integer or fractional quantities (e.g., 1.5 -> "1,5").
 */
export function formatQuantity(quantity: number): string {
  return Number.isInteger(quantity)
    ? String(quantity)
    : quantity.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

/**
 * Formats an ISO timestamp into a concise Spanish relative date label.
 */
export function formatRelativeTimeEs(isoDate: string, now: Date = new Date()): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha reciente";
  }

  const diffMs = now.getTime() - parsed.getTime();
  if (diffMs < 60_000) {
    return "Ahora mismo";
  }

  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return `Hace ${diffMinutes} min`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `Hace ${diffHours} h`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return "Ayer";
  }
  if (diffDays < 7) {
    return `Hace ${diffDays} días`;
  }

  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
  }).format(parsed);
}

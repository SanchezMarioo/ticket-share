import { z } from "zod";

export const PARTICIPANT_COLOR_TOKENS = [
  "teal",
  "cobalt",
  "ochre",
  "plum",
  "rose",
  "cyan",
  "olive",
  "indigo",
] as const;

export type ParticipantColorToken = (typeof PARTICIPANT_COLOR_TOKENS)[number];

export const PARTICIPANT_COLOR_OPTIONS: Array<{
  token: ParticipantColorToken;
  label: string;
}> = [
  { token: "cobalt", label: "Azul tinta" },
  { token: "teal", label: "Rojo tomate" },
  { token: "olive", label: "Oliva" },
  { token: "ochre", label: "Ocre tostado" },
  { token: "cyan", label: "Cian pizarra" },
  { token: "plum", label: "Ciruela" },
  { token: "rose", label: "Burdeos" },
  { token: "indigo", label: "Musgo" },
];

export const SUPPORTED_CURRENCY_OPTIONS = [
  { code: "EUR", label: "EUR · Euro (€)" },
  { code: "USD", label: "USD · Dólar estadounidense ($)" },
  { code: "GBP", label: "GBP · Libra esterlina (£)" },
  { code: "CHF", label: "CHF · Franco suizo" },
  { code: "MXN", label: "MXN · Peso mexicano" },
] as const;

export const SUPPORTED_LOCALE_OPTIONS = [
  { code: "es-ES", label: "Español (España)" },
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "fr-FR", label: "Français" },
  { code: "pt-PT", label: "Português" },
] as const;

const avatarUrlSchema = z
  .string()
  .trim()
  .url("Introduce una URL válida para el avatar.")
  .refine((value) => value.startsWith("https://"), {
    message: "La URL del avatar debe utilizar HTTPS.",
  })
  .nullable();

/**
 * Strict schema for editable fields on `public.users`.
 * Uses `.strict()` so protected fields (`clerk_user_id`, `email`, `deleted_at`, `anonymized_at`) are rejected.
 */
export const updateProfileIdentitySchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1, "El nombre para mostrar es obligatorio.")
      .max(80, "El nombre para mostrar no puede superar los 80 caracteres."),
    shortName: z
      .string()
      .trim()
      .min(1, "El nombre corto es obligatorio.")
      .max(24, "El nombre corto no puede superar los 24 caracteres."),
    defaultColor: z.enum(PARTICIPANT_COLOR_TOKENS),
    avatarUrl: avatarUrlSchema.optional(),
  })
  .strict();

export type UpdateProfileIdentityInput = z.infer<typeof updateProfileIdentitySchema>;

export const updateUserPreferencesSchema = z
  .object({
    defaultCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Selecciona una divisa ISO 4217 válida (3 letras)."),
    locale: z
      .string()
      .trim()
      .min(2, "Selecciona un idioma válido.")
      .max(35, "Código de idioma demasiado largo."),
    notifyRoomActivity: z.boolean(),
    notifyParticipantChanges: z.boolean(),
    notifyRetentionWarnings: z.boolean(),
  })
  .strict();

export type UpdateUserPreferencesInput = z.infer<typeof updateUserPreferencesSchema>;

export const emailChangeVerifyCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Introduce el código numérico de 6 dígitos."),
});

export function buildProfileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "U";
  const second = parts[1]?.[0] ?? parts[0]?.[1] ?? "";
  return `${first}${second}`.toUpperCase();
}

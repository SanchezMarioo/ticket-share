import { z } from "zod";

/**
 * Normalizes empty strings (e.g. `KEY=` in `.env.local`) to `undefined`
 * so optional environment variables validate consistently.
 */
function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
}

const optionalUrlSchema = z.preprocess(emptyStringToUndefined, z.string().url().optional());
const optionalNonEmptyStringSchema = z.preprocess(
  emptyStringToUndefined,
  z.string().min(1).optional(),
);

/**
 * Public environment variables exposed to the browser (`NEXT_PUBLIC_*`).
 * Always read properties explicitly so Next.js can inline them in client bundles.
 */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(
    emptyStringToUndefined,
    z.string().url().default("http://localhost:3000"),
  ),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: optionalNonEmptyStringSchema,
  NEXT_PUBLIC_SUPABASE_URL: optionalUrlSchema,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalNonEmptyStringSchema,
  // Keep the legacy anon key accepted while Supabase projects migrate to publishable keys.
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalNonEmptyStringSchema,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: optionalNonEmptyStringSchema,
});

/**
 * Server-only environment variables. Never import or call `getServerEnv()` from Client Components.
 */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CLERK_SECRET_KEY: optionalNonEmptyStringSchema,
  CLERK_WEBHOOK_SIGNING_SECRET: optionalNonEmptyStringSchema,
  SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyStringSchema,
  DEEPSEEK_API_KEY: optionalNonEmptyStringSchema,
  DEEPSEEK_BASE_URL: optionalUrlSchema,
  TURNSTILE_SECRET_KEY: optionalNonEmptyStringSchema,
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

function formatEnvErrors(scope: string, error: z.ZodError): string {
  const details = error.issues
    .map((issue) => {
      const path = issue.path.join(".") || "root";
      return `- ${path}: ${issue.message}`;
    })
    .join("\n");

  return `Invalid ${scope} environment configuration:\n${details}`;
}

export function parseClientEnv(
  source: Record<string, string | undefined> = {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  },
): ClientEnv {
  const parsed = clientEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(formatEnvErrors("client", parsed.error));
  }
  return parsed.data;
}

export function parseServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() cannot be called in a browser environment.");
  }

  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: source.NODE_ENV,
    CLERK_SECRET_KEY: source.CLERK_SECRET_KEY,
    CLERK_WEBHOOK_SIGNING_SECRET: source.CLERK_WEBHOOK_SIGNING_SECRET,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
    DEEPSEEK_API_KEY: source.DEEPSEEK_API_KEY,
    DEEPSEEK_BASE_URL: source.DEEPSEEK_BASE_URL,
    TURNSTILE_SECRET_KEY: source.TURNSTILE_SECRET_KEY,
  });

  if (!parsed.success) {
    throw new Error(formatEnvErrors("server", parsed.error));
  }
  return parsed.data;
}

let cachedClientEnv: ClientEnv | undefined;
let cachedServerEnv: ServerEnv | undefined;

export function getClientEnv(): ClientEnv {
  cachedClientEnv ??= parseClientEnv();
  return cachedClientEnv;
}

export function getServerEnv(): ServerEnv {
  cachedServerEnv ??= parseServerEnv();
  return cachedServerEnv;
}

/**
 * Validates that a specific subset of server variables is present before activating
 * an external integration (e.g., Clerk, Supabase admin, OCR, DeepSeek).
 */
export function requireServerEnv<K extends keyof ServerEnv>(
  keys: readonly K[],
): {
  [P in K]: NonNullable<ServerEnv[P]>;
} {
  const env = getServerEnv();
  const missing = keys.filter((key) => !env[key]);

  if (missing.length > 0) {
    throw new Error(
      `Missing required server environment variable(s): ${missing.join(", ")}. Check .env.example.`,
    );
  }

  return env as { [P in K]: NonNullable<ServerEnv[P]> };
}

/**
 * Validates that a specific subset of public variables is present before initializing
 * a client-side integration.
 */
export function requireClientEnv<K extends keyof ClientEnv>(
  keys: readonly K[],
): {
  [P in K]: NonNullable<ClientEnv[P]>;
} {
  const env = getClientEnv();
  const missing = keys.filter((key) => !env[key]);

  if (missing.length > 0) {
    throw new Error(
      `Missing required client environment variable(s): ${missing.join(", ")}. Check .env.example.`,
    );
  }

  return env as { [P in K]: NonNullable<ClientEnv[P]> };
}

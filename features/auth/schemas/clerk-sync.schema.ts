import { z } from "zod";

export const clerkUserIdSchema = z
  .string()
  .regex(/^user_[A-Za-z0-9]+$/, "Identificador de usuario Clerk inválido");

export const syncedUserProfileSchema = z.object({
  email: z.string().trim().email("Correo electrónico inválido"),
  displayName: z.string().trim().min(1).max(80),
  shortName: z.string().trim().min(1).max(24),
  avatarUrl: z.string().trim().url().nullable(),
});

export type SyncedUserProfile = z.infer<typeof syncedUserProfileSchema>;

const clerkEmailAddressSchema = z.object({
  id: z.string().min(1).optional(),
  email_address: z.string().trim().email(),
});

export const clerkUserPayloadSchema = z.object({
  id: clerkUserIdSchema,
  email_addresses: z.array(clerkEmailAddressSchema).default([]),
  primary_email_address_id: z.string().nullable().optional(),
  first_name: z.string().nullable().optional(),
  last_name: z.string().nullable().optional(),
  username: z.string().nullable().optional(),
  image_url: z.string().nullable().optional(),
  created_at: z.number().int().nonnegative().optional(),
  updated_at: z.number().int().nonnegative().optional(),
});

export type ClerkUserPayload = z.infer<typeof clerkUserPayloadSchema>;

export const clerkUserDeletedPayloadSchema = z.object({
  id: clerkUserIdSchema,
  deleted: z.boolean().optional(),
});

export type ClerkUserDeletedPayload = z.infer<typeof clerkUserDeletedPayloadSchema>;

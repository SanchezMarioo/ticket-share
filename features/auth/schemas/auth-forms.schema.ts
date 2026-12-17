import { z } from "zod";

/**
 * Matches Clerk Development (`ins_3NZcudzxduXSNTCtbnygEMOW22Y`) password policy.
 */
export const PASSWORD_MIN_LENGTH = 15;

export const authEmailSchema = z
  .string()
  .trim()
  .min(1, "Introduce tu correo electrónico.")
  .email("Introduce un correo electrónico válido.");

export const authNewPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);

export const signInSchema = z.object({
  email: authEmailSchema,
  password: z.string().min(1, "Introduce tu contraseña."),
});

export const signUpSchema = z
  .object({
    email: authEmailSchema,
    password: authNewPasswordSchema,
    confirmPassword: z.string().min(1, "Confirma tu contraseña."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Las contraseñas no coinciden.",
    path: ["confirmPassword"],
  });

export const verifyCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Introduce el código numérico de 6 dígitos."),
});

export const forgotPasswordRequestSchema = z.object({
  email: authEmailSchema,
});

export const forgotPasswordResetSchema = z
  .object({
    code: verifyCodeSchema.shape.code,
    newPassword: authNewPasswordSchema,
    confirmPassword: z.string().min(1, "Confirma tu nueva contraseña."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Las contraseñas no coinciden.",
    path: ["confirmPassword"],
  });

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type VerifyCodeInput = z.infer<typeof verifyCodeSchema>;
export type ForgotPasswordRequestInput = z.infer<typeof forgotPasswordRequestSchema>;
export type ForgotPasswordResetInput = z.infer<typeof forgotPasswordResetSchema>;

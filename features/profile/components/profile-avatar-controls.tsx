"use client";

import { useUser } from "@clerk/nextjs";
import { Check, Loader2, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  PARTICIPANT_COLOR_OPTIONS,
  type ParticipantColorToken,
} from "@/features/profile/schemas/profile.schema";
import { getClientEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const COLOR_SWATCH_BG: Record<ParticipantColorToken, string> = {
  teal: "bg-[var(--participant-teal)]",
  cobalt: "bg-[var(--participant-cobalt)]",
  ochre: "bg-[var(--participant-ochre)]",
  plum: "bg-[var(--participant-plum)]",
  rose: "bg-[var(--participant-rose)]",
  cyan: "bg-[var(--participant-cyan)]",
  olive: "bg-[var(--participant-olive)]",
  indigo: "bg-[var(--participant-indigo)]",
};

interface AvatarUploadControlsProps {
  hasAvatar: boolean;
  disabled: boolean;
  onAvatarUpdated: (nextUrl: string | null) => Promise<void>;
}

function ClerkAvatarUploadButtons({
  hasAvatar,
  disabled,
  onAvatarUpdated,
}: AvatarUploadControlsProps) {
  const { user } = useUser();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !user || isUploading) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      toast.error("Formato no admitido. Usa una imagen JPG, PNG o WEBP.");
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("La imagen supera el límite de 5 MB.");
      return;
    }

    setIsUploading(true);
    try {
      const resource = await user.setProfileImage({ file });
      await user.reload();
      const nextUrl = resource.publicUrl ?? user.imageUrl ?? null;
      await onAvatarUpdated(nextUrl);
      toast.success("Avatar actualizado.");
    } catch {
      toast.error("No se pudo subir la imagen de perfil.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user || isUploading) return;
    setIsUploading(true);
    try {
      await user.setProfileImage({ file: null });
      await user.reload();
      await onAvatarUpdated(null);
      toast.success("Avatar restaurado a iniciales.");
    } catch {
      toast.error("No se pudo eliminar la imagen del perfil.");
    } finally {
      setIsUploading(false);
    }
  };

  const busy = disabled || isUploading;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Seleccionar imagen de avatar"
        onChange={(e) => void handleFileChange(e)}
      />

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="bg-card h-9 cursor-pointer gap-1.5"
      >
        {isUploading ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Upload className="size-3.5" aria-hidden="true" />
        )}
        <span>{isUploading ? "Subiendo..." : "Subir imagen"}</span>
      </Button>

      {hasAvatar && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void handleRemoveAvatar()}
          className="text-muted-foreground hover:text-destructive h-9 cursor-pointer gap-1.5"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          <span>Usar iniciales</span>
        </Button>
      )}
    </div>
  );
}

export function ProfileAvatarUploadControls(props: AvatarUploadControlsProps) {
  if (!getClientEnv().NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return null;
  }

  return <ClerkAvatarUploadButtons {...props} />;
}

export function ProfileColorPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: ParticipantColorToken;
  onChange: (next: ParticipantColorToken) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-foreground text-sm font-medium">Color identificativo</legend>
      <p className="text-muted-foreground text-xs">
        Se muestra en tus salas, participaciones y avatar cuando usas iniciales.
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PARTICIPANT_COLOR_OPTIONS.map((option) => {
          const selected = value === option.token;
          return (
            <button
              key={option.token}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(option.token)}
              className={cn(
                "border-border bg-card hover:bg-secondary/60 focus-visible:ring-ring flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors outline-none focus-visible:ring-2",
                selected &&
                  "border-primary bg-primary-subtle/50 text-foreground ring-primary/30 ring-1",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full text-white",
                  COLOR_SWATCH_BG[option.token],
                )}
              >
                {selected && <Check className="size-3 stroke-[3]" />}
              </span>
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

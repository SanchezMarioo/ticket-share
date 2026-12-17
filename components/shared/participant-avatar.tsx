"use client";

import { Check } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ParticipantColorToken } from "@/features/profile/schemas/profile.schema";
import { cn } from "@/lib/utils";

export interface ParticipantAvatarPerson {
  id?: string;
  name: string;
  initials: string;
  color: ParticipantColorToken;
  isFinished?: boolean;
  avatarUrl?: string | null;
}

const PARTICIPANT_FILL_CLASS: Record<ParticipantColorToken, string> = {
  teal: "bg-[var(--participant-teal)] text-white",
  cobalt: "bg-[var(--participant-cobalt)] text-white",
  ochre: "bg-[var(--participant-ochre)] text-white",
  plum: "bg-[var(--participant-plum)] text-white",
  rose: "bg-[var(--participant-rose)] text-white",
  cyan: "bg-[var(--participant-cyan)] text-white",
  olive: "bg-[var(--participant-olive)] text-white",
  indigo: "bg-[var(--participant-indigo)] text-white",
};

export const PARTICIPANT_SOFT_BADGE_CLASS: Record<ParticipantColorToken, string> = {
  teal: "bg-[var(--participant-teal-soft)] text-[var(--participant-teal)] border-[var(--participant-teal)]/25",
  cobalt:
    "bg-[var(--participant-cobalt-soft)] text-[var(--participant-cobalt)] border-[var(--participant-cobalt)]/25",
  ochre:
    "bg-[var(--participant-ochre-soft)] text-[var(--participant-ochre)] border-[var(--participant-ochre)]/25",
  plum: "bg-[var(--participant-plum-soft)] text-[var(--participant-plum)] border-[var(--participant-plum)]/25",
  rose: "bg-[var(--participant-rose-soft)] text-[var(--participant-rose)] border-[var(--participant-rose)]/25",
  cyan: "bg-[var(--participant-cyan-soft)] text-[var(--participant-cyan)] border-[var(--participant-cyan)]/25",
  olive:
    "bg-[var(--participant-olive-soft)] text-[var(--participant-olive)] border-[var(--participant-olive)]/25",
  indigo:
    "bg-[var(--participant-indigo-soft)] text-[var(--participant-indigo)] border-[var(--participant-indigo)]/25",
};

interface ParticipantAvatarProps {
  participant: ParticipantAvatarPerson;
  size?: "sm" | "default" | "lg";
  showFinishedBadge?: boolean;
  selected?: boolean;
  className?: string;
}

export function ParticipantAvatar({
  participant,
  size = "default",
  showFinishedBadge = false,
  selected = false,
  className,
}: ParticipantAvatarProps) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar
        size={size}
        className={cn(
          "transition-shadow",
          selected && "ring-primary ring-offset-background ring-2 ring-offset-2",
        )}
      >
        {participant.avatarUrl && (
          <AvatarImage
            src={participant.avatarUrl}
            alt={participant.name}
            className="object-cover"
          />
        )}
        <AvatarFallback
          className={cn("font-semibold tracking-tight", PARTICIPANT_FILL_CLASS[participant.color])}
        >
          {participant.initials}
        </AvatarFallback>
      </Avatar>
      {showFinishedBadge && participant.isFinished && (
        <span
          title={`${participant.name} ha terminado`}
          className={cn(
            "bg-success border-card absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full border-2 text-white",
            size === "sm" ? "size-3.5" : "size-4",
          )}
        >
          <Check
            className={cn("stroke-[3]", size === "sm" ? "size-2" : "size-2.5")}
            aria-hidden="true"
          />
        </span>
      )}
    </span>
  );
}

interface ParticipantAvatarGroupProps {
  participants: ParticipantAvatarPerson[];
  maxVisible?: number;
  showFinished?: boolean;
  size?: "sm" | "default";
}

export function ParticipantAvatarGroup({
  participants,
  maxVisible = 4,
  showFinished = false,
  size = "default",
}: ParticipantAvatarGroupProps) {
  const visible = participants.slice(0, maxVisible);
  const overflow = Math.max(0, participants.length - maxVisible);

  return (
    <div className={cn("flex items-center", size === "sm" ? "-space-x-1.5" : "-space-x-2")}>
      {visible.map((participant, index) => (
        <Tooltip key={participant.id ?? `${participant.name}-${index}`}>
          <TooltipTrigger asChild>
            <span className="ring-card inline-flex rounded-full ring-2">
              <ParticipantAvatar
                participant={participant}
                size={size}
                showFinishedBadge={showFinished}
              />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <span>
              {participant.name}
              {showFinished && (participant.isFinished ? " · Confirmado" : " · Pendiente")}
            </span>
          </TooltipContent>
        </Tooltip>
      ))}
      {overflow > 0 && (
        <span
          className={cn(
            "bg-secondary text-secondary-foreground ring-card inline-flex items-center justify-center rounded-full font-semibold ring-2",
            size === "sm" ? "size-6 text-[11px]" : "size-8 text-xs",
          )}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
}

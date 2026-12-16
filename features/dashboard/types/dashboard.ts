export interface PersonalStatItem {
  id: string;
  label: string;
  value: string;
  helper: string;
  tone: "primary" | "success" | "warning" | "neutral";
}

export interface ActivityFeedItem {
  id: string;
  roomId: string;
  roomName: string;
  actorName: string;
  actorInitials: string;
  actionText: string;
  timeAgo: string;
}

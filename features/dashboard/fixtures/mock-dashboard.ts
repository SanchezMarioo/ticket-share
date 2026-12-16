import type { ActivityFeedItem, PersonalStatItem } from "@/features/dashboard/types/dashboard";

export const MOCK_PERSONAL_STATS: PersonalStatItem[] = [
  {
    id: "stat-month-total",
    label: "Tu parte este mes",
    value: "118,45 €",
    helper: "Suma simulada en 3 salas",
    tone: "primary",
  },
  {
    id: "stat-active-rooms",
    label: "Salas abiertas",
    value: "2 activas",
    helper: "1 pendiente de tu revisión",
    tone: "warning",
  },
  {
    id: "stat-items-marked",
    label: "Productos marcados",
    value: "18 ítems",
    helper: "En 6 tickets compartidos",
    tone: "neutral",
  },
  {
    id: "stat-completed",
    label: "Repartos cuadrados",
    value: "94 %",
    helper: "Sin unidades sueltas",
    tone: "success",
  },
];

export const MOCK_RECENT_ACTIVITY: ActivityFeedItem[] = [
  {
    id: "act-1",
    roomId: "cena-viernes",
    roomName: "Cena viernes en La Tagliatella",
    actorName: "Laura Martín",
    actorInitials: "LM",
    actionText: "marcó sus consumos como listos",
    timeAgo: "Hace 8 min",
  },
  {
    id: "act-2",
    roomId: "cena-viernes",
    roomName: "Cena viernes en La Tagliatella",
    actorName: "Sofía Navarro",
    actorInitials: "SN",
    actionText: "añadió 1 Tiramisú casero y 1 Agua con gas",
    timeAgo: "Hace 22 min",
  },
  {
    id: "act-3",
    roomId: "casa-rural",
    roomName: "Finde Casa Rural Gredos",
    actorName: "Elena Vidal",
    actorInitials: "EV",
    actionText: "revisó el ticket de Gasolinera Repsol A-50",
    timeAgo: "Ayer, 19:20",
  },
];

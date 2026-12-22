import {
  CollectionStatus,
  WorkType,
  WorkStatus,
} from "@/features/catalog/types";

export const WORK_TYPE_LABELS: Record<string, string> = {
  MANHWA: "Manhwa",
  MANHUA: "Manhua",
  MANGA: "Manga",
  COMIC: "Cómic",
};

export const WORK_STATUS_LABELS: Record<string, string> = {
  ONGOING: "En curso",
  COMPLETED: "Terminado",
  HIATUS: "En pausa",
  CANCELLED: "Cancelado",
};

export const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  FOLLOWING: "Siguiendo",
  READING: "Leyendo",
  PENDING: "Pendiente",
  COMPLETED: "Terminado",
  ON_HOLD: "En pausa",
  DROPPED: "Abandonado",
};

export const COLLECTION_STATUS_OPTIONS: {
  value: CollectionStatus;
  label: string;
}[] = [
  { value: "FOLLOWING", label: "Siguiendo" },
  { value: "READING", label: "Leyendo" },
  { value: "PENDING", label: "Pendiente" },
  { value: "COMPLETED", label: "Terminado" },
  { value: "ON_HOLD", label: "En pausa" },
  { value: "DROPPED", label: "Abandonado" },
];

export const TYPE_PARAM_BY_FILTER: Record<string, WorkType> = {
  MANHWA: "MANHWA",
  Manhwa: "MANHWA",
  MANHUA: "MANHUA",
  Manhua: "MANHUA",
  MANGA: "MANGA",
  Manga: "MANGA",
  COMIC: "COMIC",
  Cómic: "COMIC",
};

export const WORK_STATUS_PARAM_BY_FILTER: Record<string, WorkStatus> = {
  ONGOING: "ONGOING",
  "En curso": "ONGOING",
  COMPLETED: "COMPLETED",
  Terminado: "COMPLETED",
  HIATUS: "HIATUS",
  "En pausa": "HIATUS",
  CANCELLED: "CANCELLED",
  Cancelado: "CANCELLED",
};

export const COLLECTION_STATUS_BY_FILTER: Record<string, CollectionStatus> = {
  FOLLOWING: "FOLLOWING",
  Siguiendo: "FOLLOWING",
  READING: "READING",
  Leyendo: "READING",
  PENDING: "PENDING",
  Pendiente: "PENDING",
  COMPLETED: "COMPLETED",
  Terminado: "COMPLETED",
  ON_HOLD: "ON_HOLD",
  "En pausa": "ON_HOLD",
  DROPPED: "DROPPED",
  Abandonado: "DROPPED",
};

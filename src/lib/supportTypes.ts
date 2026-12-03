// Shared (client + server) shapes of Help & support messages.
import type { Person } from "./insightTypes";

export type SupportStatus = "Open" | "Done";

export interface SupportItem {
  id: string;
  person: Person;
  topic: string;
  message: string;
  platform: string;
  status: SupportStatus;
  reply: string;
  at: number | null;
  repliedAt: number | null;
}

export interface Support {
  items: SupportItem[];
  counts: Record<SupportStatus, number>;
}

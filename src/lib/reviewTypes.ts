// Shared (client + server) shapes of the account review queue.
import type { Person } from "./insightTypes";

export type ReviewStatus = "under_review" | "blocked" | "cleared";
export type ReviewAction = "restore" | "block";

export interface ReviewReport {
  id: string;
  reason: string;
  details: string;
  status: string;
  at: number | null;
  reporter: Person;
}

export interface ReviewItem {
  person: Person;
  status: ReviewStatus;
  since: number | null;
  reporters: number;
  explanation: string;
  explainedAt: number | null;
  note: string;
  decidedAt: number | null;
  petsHidden: number;
  reports: ReviewReport[];
}

export interface Reviews {
  items: ReviewItem[];
  counts: Record<ReviewStatus, number>;
}

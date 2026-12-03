// Shared (client + server) shapes for admin chat review.
import type { Person } from "./insightTypes";

/** "pet" = Chats (about a pet), "direct" = DirectChats (person to person, app 1.2+). */
export type ChatKind = "pet" | "direct";
export type KindFilter = "all" | ChatKind;

/** empty = no messages; waiting = only one person has written; replied = both have. */
export type ReplyState = "empty" | "waiting" | "replied";
/** Hints for the admin to look at, not proof of anything. */
export type Flag = "reported" | "blocked" | "money" | "repeated";
/** "new" = reviewed earlier, but messages arrived afterwards. */
export type ReviewState = "none" | "reviewed" | "new";

export const FLAG_LABELS: Record<Flag, string> = {
  reported: "Reported account",
  blocked: "Blocked",
  money: "Money words",
  repeated: "Repeated message",
};

export interface PetRefLite { id: string; name: string; category: string }
export interface Review { state: ReviewState; at: number | null; by: string; note: string }

export interface ChatBase {
  id: string;
  kind: ChatKind;
  createdAt: number | null;
  updatedAt: number | null;
  participants: Person[];
  pet: PetRefLite | null;
  blocked: boolean;
}

/** A list entry. It deliberately carries no message text: reading messages means opening the chat, which is recorded. */
export interface ChatRow extends ChatBase {
  messages: number;
  state: ReplyState;
  /** Time of the newest message, else when the chat started. */
  activityAt: number | null;
  /** Only one person has written and the newest message is over 24 hours old. */
  overdue: boolean;
  flags: Flag[];
  /** The pet listing is deactivated or gone. */
  listingInactive: boolean;
  review: Review;
}

export interface Metrics {
  total: number;
  startedToday: number;
  withMessages: number;
  replied: number;
  overdue: number;
  medianFirstReplyMs: number | null;
  attention: number;
}

export interface ChatList {
  rows: ChatRow[];
  total: number;
  page: number;
  counts: Record<KindFilter, number>;
  /** Numbers for the chosen search, person, type and dates (other filters do not change them). */
  metrics: Metrics;
  /** The person the list is filtered to, when ?user= is set. */
  user: Person | null;
  /** When the message statistics were last read. */
  asOf: number;
}

export interface ChatView { id: string; adminEmail: string; at: number | null }
export interface ReviewEntry { id: string; adminEmail: string; at: number | null; action: "reviewed" | "reopened"; note: string; seenUpTo: number }

export interface ChatDetail extends ChatBase {
  messages: ChatMessageView[];
  truncated: boolean;
  /** Direct chats: the note sent with the connection request. */
  note: string;
  /** Earlier and current openings of this chat, newest first. */
  views: ChatView[];
  /** Review marks, newest first. */
  reviews: ReviewEntry[];
}

/** An earlier version of a message, kept 30 days after an edit or delete (pet chats). */
export interface MessageHistoryEntry { kind: "edited" | "deleted"; at: number | null; text: string; image: string; newText: string }

export interface ChatMessageView {
  id: string;
  at: number | null;
  type: string;
  text: string;
  image: string;
  sender: Person;
  /** The sender deleted it in the app (the original, if still kept, is in history). */
  deleted: boolean;
  deletedAt: number | null;
  editedAt: number | null;
  history: MessageHistoryEntry[];
}

export interface ViewLogEntry extends ChatView {
  chatId: string;
  kind: ChatKind;
  participants: Person[];
}

export const chatHref = (kind: ChatKind, id: string) => `/chats/${encodeURIComponent(id)}${kind === "direct" ? "?kind=direct" : ""}`;

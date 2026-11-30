// Shared (client + server) shapes for admin chat review.
import type { Person } from "./insightTypes";

/** "pet" = Chats (about a pet), "direct" = DirectChats (person to person, app 1.2+). */
export type ChatKind = "pet" | "direct";
export type KindFilter = "all" | ChatKind;

export interface PetRefLite { id: string; name: string; category: string }

/** A list entry. It deliberately carries no message text: reading messages means opening the chat, which is recorded. */
export interface ChatRow {
  id: string;
  kind: ChatKind;
  createdAt: number | null;
  updatedAt: number | null;
  participants: Person[];
  pet: PetRefLite | null;
  blocked: boolean;
}

export interface ChatList {
  rows: (ChatRow & { messages: number | null })[];
  total: number;
  page: number;
  counts: Record<KindFilter, number>;
  /** The person the list is filtered to, when ?user= is set. */
  user: Person | null;
}

export interface ChatView { id: string; adminEmail: string; at: number | null }

export interface ChatDetail extends ChatRow {
  messages: { id: string; at: number | null; type: string; text: string; image: string; sender: Person }[];
  truncated: boolean;
  /** Direct chats: the note sent with the connection request. */
  note: string;
  /** Earlier and current openings of this chat, newest first. */
  views: ChatView[];
}

export interface ViewLogEntry extends ChatView {
  chatId: string;
  kind: ChatKind;
  participants: Person[];
}

export const chatHref = (kind: ChatKind, id: string) => `/chats/${encodeURIComponent(id)}${kind === "direct" ? "?kind=direct" : ""}`;

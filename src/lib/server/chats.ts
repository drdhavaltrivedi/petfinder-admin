import { FieldValue } from "firebase-admin/firestore";
import { adminDb, HttpError } from "./admin";
import { ms, people, petNames, refId, who } from "./serialize";
import type { ChatDetail, ChatKind, ChatList, ChatRow, ChatView, Flag, KindFilter, MessageHistoryEntry, Metrics, Review, ReviewEntry, ViewLogEntry } from "../chatTypes";

const SOURCE = {
  pet: { chats: "Chats", messages: "Messages", time: "timestamp" },
  direct: { chats: "DirectChats", messages: "DirectMessages", time: "created_at" },
} as const;
/** Written only by this server. The app's security rules give users no access to it. */
const LOG = "AdminChatViews";
const MAX_MESSAGES = 1000;
const CACHE_MS = 5 * 60_000;

const REVIEWS = "AdminChatReviews";
const DAY = 24 * 3_600_000;
const STATS_MAX_AGE = 30 * 60_000;
const MONEY = /\$\s?\d|\b(deposit|payments?|pay|paypal|cash ?app|zelle|venmo|shipping|delivery fee|re-?homing fee|gift ?cards?|western union)\b/i;
/** A message this long, sent by one person into this many chats, counts as repeated. */
const REPEAT_MIN_LENGTH = 26;
const REPEAT_MIN_CHATS = 3;

const idsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(refId).filter(Boolean) : []);
const keyOf = (kind: ChatKind, id: string) => `${kind}:${id}`;

/** What the list needs to know about a chat's messages. Held in server memory; text never leaves it. */
interface Stats { count: number; senders: number; lastAt: number | null; firstReplyMs: number | null; money: boolean; longKeys: string[] }
const statsCache = new Map<string, { version: number; at: number; stats: Stats }>();

async function readStats(ref: FirebaseFirestore.DocumentReference, kind: ChatKind): Promise<Stats> {
  const source = SOURCE[kind];
  const snap = await ref.collection(source.messages).orderBy(source.time).select("sender_ref", "text", source.time).get();
  const list = snap.docs.map((d) => ({ sender: refId(d.get("sender_ref")), at: ms(d.get(source.time)), text: String(d.get("text") ?? "") }));
  const first = list[0];
  const reply = first && list.find((m) => m.sender !== first.sender);
  return {
    count: list.length,
    senders: new Set(list.map((m) => m.sender)).size,
    lastAt: list.at(-1)?.at ?? null,
    firstReplyMs: reply && reply.at !== null && first.at !== null ? reply.at - first.at : null,
    money: list.some((m) => MONEY.test(m.text)),
    longKeys: list
      .map((m) => ({ sender: m.sender, text: m.text.trim().toLowerCase().replace(/\s+/g, " ") }))
      .filter((m) => m.text.length >= REPEAT_MIN_LENGTH)
      .map((m) => `${m.sender}|${m.text}`),
  };
}

type BaseRow = Omit<ChatRow, "review" | "overdue"> & { firstReplyMs: number | null };

/** Every chat of both kinds with its message statistics. */
async function loadRows(fresh: boolean): Promise<{ rows: BaseRow[]; asOf: number }> {
  const db = adminDb();
  const [pet, direct, reports, contentReports] = await Promise.all([
    db.collection(SOURCE.pet.chats).get(),
    db.collection(SOURCE.direct.chats).get(),
    db.collection("Reports").select("reported_ref").get(),
    db.collection("ContentReports").select("reported_user").get(),
  ]);
  const reported = new Set([...reports.docs.map((d) => refId(d.get("reported_ref"))), ...contentReports.docs.map((d) => refId(d.get("reported_user")))].filter(Boolean));
  const docs = [...pet.docs.map((d) => ({ d, kind: "pet" as ChatKind })), ...direct.docs.map((d) => ({ d, kind: "direct" as ChatKind }))];

  // Messages are read again only for chats that changed, or whose figures are old.
  const now = Date.now();
  const stats = new Map<string, Stats>();
  for (let i = 0; i < docs.length; i += 40) {
    await Promise.all(docs.slice(i, i + 40).map(async ({ d, kind }) => {
      const key = keyOf(kind, d.id);
      const version = ms(d.get("updated_at")) ?? 0;
      let hit = statsCache.get(key);
      if (fresh || !hit || hit.version !== version || now - hit.at > STATS_MAX_AGE) {
        hit = { version, at: now, stats: await readStats(d.ref, kind) };
        statsCache.set(key, hit);
      }
      stats.set(key, hit.stats);
    }));
  }
  const chatsPerMessage = new Map<string, Set<string>>();
  stats.forEach((s, key) => s.longKeys.forEach((k) => (chatsPerMessage.get(k) ?? chatsPerMessage.set(k, new Set()).get(k)!).add(key)));

  const [P, PN, listings] = await Promise.all([
    people(docs.flatMap(({ d }) => idsOf(d.get("participants")))),
    petNames(pet.docs.map((d) => refId(d.get("pet_ref")))),
    db.collection("Pets").select("adoption_status").get(),
  ]);
  const activeListings = new Set(listings.docs.filter((d) => d.get("adoption_status") === "Active").map((d) => d.id));

  const rows = docs.map(({ d, kind }): BaseRow => {
    const key = keyOf(kind, d.id);
    const s = stats.get(key)!;
    const petId = kind === "pet" ? refId(d.get("pet_ref")) : "";
    const participants = idsOf(d.get("participants"));
    const blocked = d.get("blocked") === true;
    const flags: Flag[] = [];
    if (participants.some((u) => reported.has(u))) flags.push("reported");
    if (blocked) flags.push("blocked");
    if (s.money) flags.push("money");
    if (s.longKeys.some((k) => chatsPerMessage.get(k)!.size >= REPEAT_MIN_CHATS)) flags.push("repeated");
    const createdAt = ms(d.get("created_at"));
    return {
      id: d.id,
      kind,
      createdAt,
      updatedAt: ms(d.get("updated_at")),
      participants: participants.map((u) => who(P, u)),
      pet: petId ? { id: petId, name: PN.get(petId)?.name ?? "", category: PN.get(petId)?.category ?? "" } : null,
      blocked,
      messages: s.count,
      state: s.count === 0 ? "empty" : s.senders > 1 ? "replied" : "waiting",
      activityAt: s.lastAt ?? createdAt,
      flags,
      listingInactive: !!petId && !activeListings.has(petId),
      firstReplyMs: s.firstReplyMs,
    };
  });
  return { rows, asOf: now };
}

let cache: { at: number; data: ReturnType<typeof loadRows> } | null = null;
function rows(fresh: boolean) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const data = loadRows(fresh);
  cache = { at: Date.now(), data };
  data.catch(() => { if (cache?.data === data) cache = null; });
  return data;
}

/** The newest review mark per chat path. Read on every request so a new mark shows at once. */
async function latestReviews() {
  const snap = await adminDb().collection(REVIEWS).orderBy("reviewed_at", "desc").get();
  const out = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  snap.docs.forEach((d) => { const p = String(d.get("chat_path") ?? ""); if (!out.has(p)) out.set(p, d); });
  return out;
}

function reviewOf(d: FirebaseFirestore.QueryDocumentSnapshot | undefined, lastMessageAt: number | null, messages: number): Review {
  if (!d || d.get("action") !== "reviewed") return { state: "none", at: null, by: "", note: "" };
  const seen = Number(d.get("seen_up_to") ?? 0);
  const unseen = messages > 0 && (lastMessageAt ?? 0) > seen;
  return { state: unseen ? "new" : "reviewed", at: ms(d.get("reviewed_at")), by: String(d.get("admin_email") || d.get("admin_uid") || ""), note: String(d.get("note") ?? "") };
}

const needsAttention = (r: ChatRow) => r.flags.length > 0 && r.review.state !== "reviewed";

function metricsOf(list: (ChatRow & { firstReplyMs: number | null })[], today: number): Metrics {
  const replies = list.map((r) => r.firstReplyMs).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const mid = Math.floor(replies.length / 2);
  return {
    total: list.length,
    startedToday: list.filter((r) => (r.createdAt ?? 0) >= today).length,
    withMessages: list.filter((r) => r.messages > 0).length,
    replied: list.filter((r) => r.state === "replied").length,
    overdue: list.filter((r) => r.overdue).length,
    medianFirstReplyMs: replies.length ? (replies.length % 2 ? replies[mid] : (replies[mid - 1] + replies[mid]) / 2) : null,
    attention: list.filter(needsAttention).length,
  };
}

const toRow = (r: ChatRow & { firstReplyMs: number | null }): ChatRow => {
  const row: ChatRow & { firstReplyMs?: number | null } = { ...r };
  delete row.firstReplyMs;
  return row;
};

const num = (v: string | null) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export async function listChats(q: URLSearchParams): Promise<ChatList> {
  const text = (q.get("q") ?? "").trim().toLowerCase();
  const user = (q.get("user") ?? "").trim();
  const asked = q.get("kind");
  const kind: KindFilter = asked === "pet" || asked === "direct" ? asked : "all";
  const size = Math.min(100, Math.max(1, Math.floor(Number(q.get("size")) || 25)));
  const from = num(q.get("from"));
  const to = num(q.get("to"));
  const byStart = q.get("by") === "created";
  const state = q.get("state") ?? "";
  const flag = q.get("flag") ?? "";
  const listing = q.get("listing") ?? "";
  const review = q.get("review") ?? "";
  const min = num(q.get("min"));
  const max = num(q.get("max"));
  const sort = q.get("sort") ?? "";
  const now = Date.now();
  // "Today" follows the admin's time zone when the browser sends the start of its day.
  const today = num(q.get("today")) ?? now - (now % DAY);

  const [{ rows: base, asOf }, reviews] = await Promise.all([rows(q.get("fresh") === "1"), latestReviews()]);
  const scoped = base
    .map((r) => ({
      ...r,
      overdue: r.state === "waiting" && now - (r.activityAt ?? now) > DAY,
      review: reviewOf(reviews.get(`${SOURCE[r.kind].chats}/${r.id}`), r.activityAt, r.messages),
    }))
    .filter((r) => {
      if (user && !r.participants.some((p) => p.uid === user)) return false;
      const when = (byStart ? r.createdAt : r.activityAt) ?? 0;
      if ((from !== null && when < from) || (to !== null && when > to)) return false;
      if (!text) return true;
      const hay = [r.id, r.pet?.id, r.pet?.name, ...r.participants.flatMap((p) => [p.name, p.email, p.uid])];
      return hay.some((v) => v?.toLowerCase().includes(text));
    });

  const matched = scoped.filter((r) => {
    if (state === "has" && r.messages === 0) return false;
    if ((state === "empty" || state === "waiting" || state === "replied") && r.state !== state) return false;
    if (state === "overdue" && !r.overdue) return false;
    if (min !== null && r.messages < min) return false;
    if (max !== null && r.messages > max) return false;
    if (flag === "any" && !r.flags.length) return false;
    if (flag === "attention" && !needsAttention(r)) return false;
    if (flag === "none" && r.flags.length) return false;
    if (["reported", "blocked", "money", "repeated"].includes(flag) && !r.flags.includes(flag as Flag)) return false;
    if (listing === "active" && (!r.pet || r.listingInactive)) return false;
    if (listing === "inactive" && !r.listingInactive) return false;
    if ((review === "none" || review === "reviewed" || review === "new") && r.review.state !== review) return false;
    return true;
  });
  const counts: Record<KindFilter, number> = {
    all: matched.length,
    pet: matched.filter((r) => r.kind === "pet").length,
    direct: matched.filter((r) => r.kind === "direct").length,
  };
  const shown = (kind === "all" ? matched : matched.filter((r) => r.kind === kind)).sort((a, b) => {
    const recent = (b.activityAt ?? 0) - (a.activityAt ?? 0);
    if (sort === "messages") return b.messages - a.messages || recent;
    if (sort === "newest") return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    if (sort === "oldest") return (a.createdAt ?? 0) - (b.createdAt ?? 0);
    // Longest waiting: unanswered chats first, the oldest unanswered message on top.
    if (sort === "waiting") {
      const w = Number(b.state === "waiting") - Number(a.state === "waiting");
      return w || (a.state === "waiting" ? -recent : recent);
    }
    return recent;
  });
  const page = Math.min(Math.max(1, Math.floor(Number(q.get("page")) || 1)), Math.max(1, Math.ceil(shown.length / size)));
  const selected = user ? who(await people([user]), user) : null;
  return {
    rows: shown.slice((page - 1) * size, page * size).map(toRow),
    total: shown.length,
    page,
    counts,
    metrics: metricsOf(kind === "all" ? scoped : scoped.filter((r) => r.kind === kind), today),
    user: selected,
    asOf,
  };
}

const toReview = (d: FirebaseFirestore.QueryDocumentSnapshot): ReviewEntry => ({
  id: d.id,
  adminEmail: String(d.get("admin_email") || d.get("admin_uid") || ""),
  at: ms(d.get("reviewed_at")),
  action: d.get("action") === "reopened" ? "reopened" : "reviewed",
  note: String(d.get("note") ?? ""),
  seenUpTo: Number(d.get("seen_up_to") ?? 0),
});

async function chatDoc(kind: ChatKind, id: string) {
  if (!/^[^/]{1,300}$/.test(id) || id === "." || id === "..") throw new HttpError(400, "Invalid chat id.");
  const chat = await adminDb().doc(`${SOURCE[kind].chats}/${id}`).get();
  if (!chat.exists) throw new HttpError(404, "Chat not found.");
  return chat;
}

async function reviewHistory(path: string) {
  const s = await adminDb().collection(REVIEWS).where("chat_path", "==", path).get();
  return s.docs.map(toReview).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 50);
}

/**
 * Records that an admin reviewed (or reopened) a chat. Marks are only ever added, never edited.
 * seenUpTo is the time of the newest message the admin saw: anything later counts as new.
 */
export async function markReview(kind: ChatKind, id: string, body: unknown, admin: { uid: string; email?: string }): Promise<{ reviews: ReviewEntry[] }> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.action !== "reviewed" && b.action !== "reopened") throw new HttpError(400, "Unknown action.");
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > 1000) throw new HttpError(400, "Keep the note under 1,000 characters.");
  const seen = typeof b.seenUpTo === "number" && Number.isFinite(b.seenUpTo) ? Math.min(Math.max(0, b.seenUpTo), Date.now()) : 0;
  const chat = await chatDoc(kind, id);
  await adminDb().collection(REVIEWS).add({
    admin_uid: admin.uid,
    admin_email: admin.email ?? "",
    chat_path: chat.ref.path,
    chat_kind: kind,
    action: b.action,
    note,
    seen_up_to: seen,
    reviewed_at: FieldValue.serverTimestamp(),
  });
  return { reviews: await reviewHistory(chat.ref.path) };
}

const toView = (d: FirebaseFirestore.QueryDocumentSnapshot): ChatView => ({ id: d.id, adminEmail: String(d.get("admin_email") || d.get("admin_uid") || ""), at: ms(d.get("viewed_at")) });

/**
 * Opens one chat for an admin. The opening is recorded first: if it cannot be recorded,
 * no messages are returned.
 */
export async function openChat(kind: ChatKind, id: string, admin: { uid: string; email?: string }): Promise<ChatDetail> {
  const db = adminDb();
  const source = SOURCE[kind];
  const chat = await chatDoc(kind, id);
  const participants = idsOf(chat.get("participants"));

  await db.collection(LOG).add({
    admin_uid: admin.uid,
    admin_email: admin.email ?? "",
    chat_path: chat.ref.path,
    chat_kind: kind,
    participants,
    viewed_at: FieldValue.serverTimestamp(),
  });
  console.log(`admin chat view: ${admin.uid} opened ${chat.ref.path}`);

  const petRef = chat.get("pet_ref") as FirebaseFirestore.DocumentReference | undefined;
  const requestRef = chat.get("request_ref") as FirebaseFirestore.DocumentReference | undefined;
  const [msgs, pet, request, views, reviews, history] = await Promise.all([
    chat.ref.collection(source.messages).orderBy(source.time, "desc").limit(MAX_MESSAGES + 1).get(),
    petRef ? petRef.get().catch(() => null) : null,
    requestRef ? requestRef.get().catch(() => null) : null,
    db.collection(LOG).where("chat_path", "==", chat.ref.path).get(),
    reviewHistory(chat.ref.path),
    // Originals of edited and deleted messages (kept 30 days by a function).
    kind === "pet"
      ? db.collection("_pf_message_history").where("chat_id", "==", id).get().catch(() => null)
      : null,
  ]);
  const newest = msgs.docs.slice(0, MAX_MESSAGES).reverse();
  const versions = new Map<string, MessageHistoryEntry[]>();
  for (const h of history?.docs ?? []) {
    const list = versions.get(h.get("message_id")) ?? [];
    list.push({
      kind: h.get("kind") === "deleted" ? "deleted" : "edited",
      at: ms(h.get("at")),
      text: String(h.get("text") ?? ""),
      image: String(h.get("image_url") ?? ""),
      newText: String(h.get("new_text") ?? ""),
    });
    versions.set(h.get("message_id"), list);
  }
  for (const list of versions.values()) list.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const P = await people([...participants, ...newest.map((m) => refId(m.get("sender_ref")))]);

  return {
    id,
    kind,
    createdAt: ms(chat.get("created_at")),
    updatedAt: ms(chat.get("updated_at")),
    participants: participants.map((u) => who(P, u)),
    pet: petRef ? { id: petRef.id, name: pet?.get("name") ?? "", category: pet?.get("category") ?? "" } : null,
    blocked: chat.get("blocked") === true,
    note: String(request?.get("note") ?? ""),
    truncated: msgs.size > MAX_MESSAGES,
    messages: newest.map((m) => ({
      id: m.id,
      at: ms(m.get(source.time)),
      type: String(m.get("type") ?? "Text"),
      text: String(m.get("text") ?? ""),
      image: String(m.get("image_url") ?? ""),
      sender: who(P, refId(m.get("sender_ref"))),
      deleted: m.get("deleted") === true,
      deletedAt: ms(m.get("deleted_at")),
      editedAt: ms(m.get("edited_at")),
      history: versions.get(m.id) ?? [],
    })),
    views: views.docs.map(toView).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 50),
    reviews,
  };
}

/** Who opened which chat, newest first. */
export async function viewLog(limit = 200): Promise<{ entries: ViewLogEntry[]; limited: boolean }> {
  const s = await adminDb().collection(LOG).orderBy("viewed_at", "desc").limit(limit).get();
  const P = await people(s.docs.flatMap((d) => (d.get("participants") ?? []) as string[]));
  return {
    entries: s.docs.map((d) => ({
      ...toView(d),
      chatId: String(d.get("chat_path") ?? "").split("/")[1] ?? "",
      kind: d.get("chat_kind") === "direct" ? "direct" : "pet",
      participants: ((d.get("participants") ?? []) as string[]).map((u) => who(P, u)),
    })),
    limited: s.size === limit,
  };
}

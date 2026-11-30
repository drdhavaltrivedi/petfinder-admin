import { FieldValue } from "firebase-admin/firestore";
import { adminDb, HttpError } from "./admin";
import { ms, people, petNames, refId, who } from "./serialize";
import type { ChatDetail, ChatKind, ChatList, ChatRow, ChatView, KindFilter, ViewLogEntry } from "../chatTypes";

const SOURCE = {
  pet: { chats: "Chats", messages: "Messages", time: "timestamp" },
  direct: { chats: "DirectChats", messages: "DirectMessages", time: "created_at" },
} as const;
/** Written only by this server. The app's security rules give users no access to it. */
const LOG = "AdminChatViews";
const MAX_MESSAGES = 1000;
const CACHE_MS = 60_000;

const idsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(refId).filter(Boolean) : []);

/** Every chat of both kinds, newest activity first. Reads chat documents only, never messages. */
async function loadRows(): Promise<ChatRow[]> {
  const db = adminDb();
  const [pet, direct] = await Promise.all([db.collection(SOURCE.pet.chats).get(), db.collection(SOURCE.direct.chats).get()]);
  const docs = [...pet.docs.map((d) => ({ d, kind: "pet" as ChatKind })), ...direct.docs.map((d) => ({ d, kind: "direct" as ChatKind }))];
  const [P, PN] = await Promise.all([
    people(docs.flatMap(({ d }) => idsOf(d.get("participants")))),
    petNames(pet.docs.map((d) => refId(d.get("pet_ref")))),
  ]);
  return docs
    .map(({ d, kind }) => {
      const petId = kind === "pet" ? refId(d.get("pet_ref")) : "";
      return {
        id: d.id,
        kind,
        createdAt: ms(d.get("created_at")),
        updatedAt: ms(d.get("updated_at")),
        participants: idsOf(d.get("participants")).map((u) => who(P, u)),
        pet: petId ? { id: petId, name: PN.get(petId)?.name ?? "", category: PN.get(petId)?.category ?? "" } : null,
        blocked: d.get("blocked") === true,
      };
    })
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
}

let cache: { at: number; data: Promise<ChatRow[]> } | null = null;
function rows(fresh: boolean) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  const data = loadRows();
  cache = { at: Date.now(), data };
  data.catch(() => { if (cache?.data === data) cache = null; });
  return data;
}

export async function listChats(q: URLSearchParams): Promise<ChatList> {
  const text = (q.get("q") ?? "").trim().toLowerCase();
  const user = (q.get("user") ?? "").trim();
  const asked = q.get("kind");
  const kind: KindFilter = asked === "pet" || asked === "direct" ? asked : "all";
  const size = Math.min(100, Math.max(1, Math.floor(Number(q.get("size")) || 25)));

  const matched = (await rows(q.get("fresh") === "1")).filter((r) => {
    if (user && !r.participants.some((p) => p.uid === user)) return false;
    if (!text) return true;
    const hay = [r.id, r.pet?.id, r.pet?.name, ...r.participants.flatMap((p) => [p.name, p.email, p.uid])];
    return hay.some((v) => v?.toLowerCase().includes(text));
  });
  const counts: Record<KindFilter, number> = {
    all: matched.length,
    pet: matched.filter((r) => r.kind === "pet").length,
    direct: matched.filter((r) => r.kind === "direct").length,
  };
  const shown = kind === "all" ? matched : matched.filter((r) => r.kind === kind);
  const page = Math.min(Math.max(1, Math.floor(Number(q.get("page")) || 1)), Math.max(1, Math.ceil(shown.length / size)));

  const db = adminDb();
  const withCounts = await Promise.all(
    shown.slice((page - 1) * size, page * size).map(async (r) => ({
      ...r,
      messages: await db
        .collection(`${SOURCE[r.kind].chats}/${r.id}/${SOURCE[r.kind].messages}`)
        .count().get().then((s) => s.data().count).catch(() => null),
    })),
  );
  const selected = user ? who(await people([user]), user) : null;
  return { rows: withCounts, total: shown.length, page, counts, user: selected };
}

const toView = (d: FirebaseFirestore.QueryDocumentSnapshot): ChatView => ({ id: d.id, adminEmail: String(d.get("admin_email") || d.get("admin_uid") || ""), at: ms(d.get("viewed_at")) });

/**
 * Opens one chat for an admin. The opening is recorded first: if it cannot be recorded,
 * no messages are returned.
 */
export async function openChat(kind: ChatKind, id: string, admin: { uid: string; email?: string }): Promise<ChatDetail> {
  if (!/^[^/]{1,300}$/.test(id) || id === "." || id === "..") throw new HttpError(400, "Invalid chat id.");
  const db = adminDb();
  const source = SOURCE[kind];
  const chat = await db.doc(`${source.chats}/${id}`).get();
  if (!chat.exists) throw new HttpError(404, "Chat not found.");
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
  const [msgs, pet, request, views] = await Promise.all([
    chat.ref.collection(source.messages).orderBy(source.time, "desc").limit(MAX_MESSAGES + 1).get(),
    petRef ? petRef.get().catch(() => null) : null,
    requestRef ? requestRef.get().catch(() => null) : null,
    db.collection(LOG).where("chat_path", "==", chat.ref.path).get(),
  ]);
  const newest = msgs.docs.slice(0, MAX_MESSAGES).reverse();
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
    })),
    views: views.docs.map(toView).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 50),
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

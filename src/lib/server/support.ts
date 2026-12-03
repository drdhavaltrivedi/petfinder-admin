import { adminDb, HttpError } from "./admin";
import { ms, people, refId, who } from "./serialize";
import type { Support, SupportItem, SupportStatus } from "../supportTypes";

/** Newest 300 Help & support messages. */
export async function listSupport(): Promise<Support> {
  const snap = await adminDb().collection("SupportRequests").orderBy("created_at", "desc").limit(300).get();
  const P = await people(snap.docs.map((d) => refId(d.get("user_ref"))));
  const items: SupportItem[] = snap.docs.map((d) => {
    const x = d.data();
    return {
      id: d.id,
      person: who(P, refId(x.user_ref)),
      topic: String(x.topic ?? ""),
      message: String(x.message ?? ""),
      platform: String(x.platform ?? ""),
      status: x.status === "Done" ? "Done" : "Open",
      reply: String(x.reply ?? ""),
      at: ms(x.created_at),
      repliedAt: ms(x.replied_at),
    };
  });
  const counts: Record<SupportStatus, number> = { Open: 0, Done: 0 };
  items.forEach((i) => counts[i.status]++);
  return { items, counts };
}

export function parseSupportReply(body: unknown): { id: string; reply: string; close: boolean } {
  const b = (body ?? {}) as Record<string, unknown>;
  const id = typeof b.id === "string" ? b.id.trim() : "";
  const reply = typeof b.reply === "string" ? b.reply.trim().slice(0, 2000) : "";
  const close = b.close === true;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || (!reply && !close)) throw new HttpError(400, "Bad request");
  return { id, reply, close };
}

/** Save a reply (the person is notified by a Cloud Function) and/or close it. */
export async function replySupport(d: { id: string; reply: string; close: boolean }, adminUid: string) {
  const ref = adminDb().collection("SupportRequests").doc(d.id);
  if (!(await ref.get()).exists) throw new HttpError(404, "Message not found");
  const update: Record<string, unknown> = { status: d.close || d.reply ? "Done" : "Open", replied_by: adminUid };
  if (d.reply) { update.reply = d.reply; update.replied_at = new Date(); }
  await ref.update(update);
  return { ok: true };
}

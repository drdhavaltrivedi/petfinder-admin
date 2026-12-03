import { FieldValue } from "firebase-admin/firestore";
import { adminDb, HttpError } from "./admin";
import { ms, people, refId, who } from "./serialize";
import type { ReviewAction, ReviewItem, ReviewReport, ReviewStatus, Reviews } from "../reviewTypes";

const STATUSES: ReviewStatus[] = ["under_review", "blocked", "cleared"];

/** Accounts on hold, suspended, or cleared in the last 30 days. */
export async function listReviews(): Promise<Reviews> {
  const db = adminDb();
  const snap = await db.collection("Users").where("review_status", "in", STATUSES).limit(300).get();
  const monthAgo = Date.now() - 30 * 24 * 3600 * 1000;
  const users = snap.docs.filter((d) => d.get("review_status") !== "cleared" || (ms(d.get("review_cleared_at")) ?? 0) > monthAgo);

  const rows = await Promise.all(users.map(async (u) => {
    const ref = u.ref;
    const [direct, content, pets] = await Promise.all([
      db.collection("Reports").where("reported_ref", "==", ref).limit(100).get(),
      db.collection("ContentReports").where("reported_user", "==", ref).limit(100).get(),
      db.collection("Pets").where("owner_ref", "==", ref).where("review_hidden", "==", true).get(),
    ]);
    const reports = [...direct.docs, ...content.docs].map((d) => ({ id: d.id, path: d.ref.path, data: d.data() }));
    return { u, reports, petsHidden: pets.size };
  }));

  const ids = new Set<string>();
  rows.forEach((r) => { ids.add(r.u.id); r.reports.forEach((x) => ids.add(refId(x.data.reporter_ref))); });
  const P = await people(ids);

  const items: ReviewItem[] = rows.map(({ u, reports, petsHidden }) => {
    const d = u.data();
    const list: ReviewReport[] = reports
      .map((r) => ({
        id: r.path,
        reason: String(r.data.reason ?? r.data.content_type ?? ""),
        details: String(r.data.description ?? ""),
        status: String(r.data.status ?? "Pending"),
        at: ms(r.data.created_at),
        reporter: who(P, refId(r.data.reporter_ref)),
      }))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    return {
      person: who(P, u.id),
      status: d.review_status as ReviewStatus,
      since: ms(d.review_since),
      reporters: Number(d.review_reporters ?? 0),
      explanation: String(d.review_explanation ?? ""),
      explainedAt: ms(d.review_explained_at),
      note: String(d.review_note ?? ""),
      decidedAt: ms(d.review_decided_at),
      petsHidden,
      reports: list,
    };
  });
  items.sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || (b.since ?? 0) - (a.since ?? 0));
  const counts = { under_review: 0, blocked: 0, cleared: 0 } as Record<ReviewStatus, number>;
  items.forEach((i) => counts[i.status]++);
  return { items, counts };
}

export function parseReviewDecision(body: unknown): { uid: string; action: ReviewAction; note: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const uid = typeof b.uid === "string" ? b.uid.trim() : "";
  const action = b.action === "restore" || b.action === "block" ? b.action : null;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";
  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !action) throw new HttpError(400, "Bad request");
  return { uid, action, note };
}

/** Restore: account active, pets back, open reports reviewed. Block: suspended. */
export async function decideReview(d: { uid: string; action: ReviewAction; note: string }, adminUid: string) {
  const db = adminDb();
  const ref = db.collection("Users").doc(d.uid);
  const user = await ref.get();
  if (!user.exists) throw new HttpError(404, "Account not found");
  const now = new Date();

  if (d.action === "block") {
    await ref.update({ review_status: "blocked", review_note: d.note, review_decided_by: adminUid, review_decided_at: now });
  } else {
    await ref.update({
      review_status: "cleared", review_cleared_at: now, review_note: d.note,
      review_decided_by: adminUid, review_decided_at: now,
    });
    const pets = await db.collection("Pets").where("owner_ref", "==", ref).where("review_hidden", "==", true).get();
    const [direct, content] = await Promise.all([
      db.collection("Reports").where("reported_ref", "==", ref).get(),
      db.collection("ContentReports").where("reported_user", "==", ref).get(),
    ]);
    const open = [...direct.docs, ...content.docs].filter((r) => {
      const s = String(r.get("status") ?? "Pending");
      return s === "Pending" || s === "";
    });
    const writes = [
      ...pets.docs.map((p) => (b: FirebaseFirestore.WriteBatch) => b.update(p.ref, { adoption_status: "Active", review_hidden: FieldValue.delete() })),
      ...open.map((r) => (b: FirebaseFirestore.WriteBatch) => b.update(r.ref, { status: "Reviewed" })),
    ];
    for (let i = 0; i < writes.length; i += 400) {
      const batch = db.batch();
      writes.slice(i, i + 400).forEach((w) => w(batch));
      await batch.commit();
    }
  }

  const alerts = await db.collection("AdminAlerts").where("user_ref", "==", ref).where("seen", "==", false).get();
  await Promise.all(alerts.docs.map((a) => a.ref.update({ seen: true })));
  await db.collection("AdminReviewDecisions").add({ user_ref: ref, action: d.action, note: d.note, admin_uid: adminUid, at: now });
  return { ok: true };
}

"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PersonLink, personLabel } from "@/components/people";
import { Badge, ErrorBox, PageHeader, Skeleton, btnGhost, btnPrimary, input } from "@/components/ui";
import { api, fmtMs } from "@/lib/api";
import type { ChatDetail, ReviewEntry } from "@/lib/chatTypes";
import { invalidate, useApi } from "@/lib/query";

const loading = <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;

/** Marks the chat as reviewed. Saving a mark does not reload the chat, so it adds no extra view. */
function ReviewPanel({ path, initial, lastMessageAt }: { path: string; initial: ReviewEntry[]; lastMessageAt: number }) {
  const [saved, setSaved] = useState<ReviewEntry[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reviews = saved ?? initial;
  const latest = reviews[0];
  const reviewed = latest?.action === "reviewed";
  const unseen = reviewed && lastMessageAt > latest.seenUpTo;

  async function mark(action: ReviewEntry["action"]) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ reviews: ReviewEntry[] }>(path, { method: "POST", body: JSON.stringify({ action, note, seenUpTo: lastMessageAt }) });
      setSaved(r.reviews);
      setNote("");
      invalidate("/api/admin/chats?");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Review</h2>
        {!reviewed ? <Badge>Not reviewed</Badge> : unseen ? <Badge tone="warn">New messages since review</Badge> : <Badge tone="success">Reviewed</Badge>}
        {latest && <span className="text-xs text-muted">{latest.action} by {latest.adminEmail} · {fmtMs(latest.at)}</span>}
      </div>
      <textarea className={input} rows={2} maxLength={1000} aria-label="Review note" placeholder="Optional note: what you checked or found" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <ErrorBox message={error} />}
      <div className="flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={busy} onClick={() => mark("reviewed")}>{busy ? "Saving…" : "Mark as reviewed"}</button>
        {reviewed && <button className={btnGhost} disabled={busy} onClick={() => mark("reopened")}>Mark as not reviewed</button>}
      </div>
      {reviews.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">Review history ({reviews.length})</summary>
          <ul className="mt-2 space-y-1">{reviews.map((r) => <li key={r.id}>{fmtMs(r.at)} · {r.adminEmail} · {r.action}{r.note ? ` · ${r.note}` : ""}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

function Chat() {
  const { id } = useParams<{ id: string }>();
  const direct = useSearchParams().get("kind") === "direct";
  // ttl 0: every visit asks the server again, so every opening is recorded.
  const path = `/api/admin/chats/${id}${direct ? "?kind=direct" : ""}`;
  const { data: c, error, reload } = useApi<ChatDetail>(path, 0);
  if (error) return <ErrorBox message={`Failed to load chat: ${error}`} onRetry={reload} />;
  if (!c) return loading;
  const [first] = c.participants;
  return (
    <div className="space-y-5">
      <Link href="#" onClick={(e) => { e.preventDefault(); history.back(); }} className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" />Back</Link>
      <PageHeader
        title={c.kind === "direct" ? "Person-to-person chat" : "Chat"}
        sub={<>{c.participants.map((p, i) => <span key={p.uid}>{i > 0 && " ↔ "}<PersonLink p={p} /></span>)}{c.pet && <> · about <Link className="underline" href={`/pets/${c.pet.id}`}>{c.pet.name || "a pet"}</Link></>}</>}
        actions={<>{c.blocked && <Badge tone="danger">Blocked</Badge>}<Badge>{c.messages.length}{c.truncated ? "+" : ""} messages</Badge><span className="text-xs text-muted">Started {fmtMs(c.createdAt)}</span></>}
      />
      <p className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">Private conversation, read-only. Every opening is recorded with your admin account and the time. Use it for reports, safety checks and audits.</p>
      {c.note && <p className="rounded-lg border border-border bg-surface p-3 text-sm"><span className="text-muted">Note sent with the connection request: </span>{c.note}</p>}
      {c.truncated && <p className="text-xs text-muted">Showing the newest 1,000 messages.</p>}
      <ul className="space-y-2">
        {c.messages.length === 0 && <li className="text-sm text-muted">No messages.</li>}
        {c.messages.map((m) => {
          const mine = m.sender.uid === first?.uid;
          return (
            <li key={m.id} className={`flex ${mine ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-surface-2" : "bg-accent/15"}`}>
                <div className="mb-0.5 text-xs text-muted">
                  {personLabel(m.sender)} · {fmtMs(m.at)}
                  {m.editedAt && !m.deleted && <span className="ml-1 rounded bg-warn/15 px-1 text-warn">Edited {fmtMs(m.editedAt)}</span>}
                  {m.deleted && <span className="ml-1 rounded bg-danger/15 px-1 text-danger">Deleted by sender {fmtMs(m.deletedAt)}</span>}
                </div>
                {m.type === "Image" && m.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.image} alt="" className="mb-1 max-h-60 rounded-lg" />
                )}
                {m.text && <div className="whitespace-pre-wrap break-words">{m.text}</div>}
                {m.deleted && m.history.length === 0 && (
                  <div className="text-xs italic text-muted">The original is no longer kept (older than 30 days, or deleted before this was tracked).</div>
                )}
                {m.history.length > 0 && (
                  <div className="mt-1 space-y-1 border-t border-border pt-1 text-xs">
                    <div className="text-muted">Only admins see this. Kept 30 days.</div>
                    {m.history.map((h, i) => (
                      <div key={i}>
                        <span className="text-muted">{h.kind === "deleted" ? "Before delete" : "Before edit"} ({fmtMs(h.at)}): </span>
                        {h.image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={h.image} alt="Deleted photo" className="my-1 max-h-40 rounded-lg opacity-80" />
                        )}
                        {h.text && <span className="whitespace-pre-wrap break-words line-through decoration-muted/60">{h.text}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <ReviewPanel key={path} path={path} initial={c.reviews} lastMessageAt={c.messages.at(-1)?.at ?? 0} />
      <details className="rounded-xl border border-border bg-surface p-3 text-sm">
        <summary className="cursor-pointer text-muted">Opening history ({c.views.length})</summary>
        <ul className="mt-2 space-y-1">{c.views.map((v) => <li key={v.id}>{v.adminEmail} · {fmtMs(v.at)}</li>)}</ul>
      </details>
    </div>
  );
}

export default function ChatPage() {
  return <Suspense fallback={loading}><Chat /></Suspense>;
}

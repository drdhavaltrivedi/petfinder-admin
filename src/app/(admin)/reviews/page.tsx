"use client";

import { Ban, RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { PersonLink } from "@/components/people";
import { Badge, Chip, Empty, ErrorBox, PageHeader, Skeleton, btnDanger, btnGhost, btnPrimary, input } from "@/components/ui";
import { api, fmtMs } from "@/lib/api";
import type { ReviewAction, ReviewItem, ReviewStatus, Reviews } from "@/lib/reviewTypes";
import { invalidate, useApi } from "@/lib/query";
import { useUrlState } from "@/lib/urlstate";

const PATH = "/api/admin/reviews";
const TABS: { key: ReviewStatus; label: string; empty: string }[] = [
  { key: "under_review", label: "Waiting for a decision", empty: "No account is waiting for review." },
  { key: "blocked", label: "Suspended", empty: "No suspended accounts." },
  { key: "cleared", label: "Restored (30 days)", empty: "No account restored in the last 30 days." },
];

function Row({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(item.note);
  const [confirming, setConfirming] = useState<ReviewAction | null>(null);

  async function act(action: ReviewAction) {
    setBusy(true);
    setError(null);
    try {
      await api(PATH, { method: "POST", body: JSON.stringify({ uid: item.person.uid, action, note }) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  return (
    <li className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PersonLink p={item.person} />
        <Badge tone={item.status === "under_review" ? "warn" : item.status === "blocked" ? "danger" : "success"}>
          {item.status === "under_review" ? "On hold" : item.status === "blocked" ? "Suspended" : "Restored"}
        </Badge>
        <Badge tone="accent">{item.reporters} people reported</Badge>
        {item.petsHidden > 0 && <Badge>{item.petsHidden} pet listing(s) hidden</Badge>}
        <span className="ml-auto text-xs text-muted">On hold since {fmtMs(item.since)}</span>
      </div>

      <div className="rounded-lg border border-border bg-surface-2 p-3">
        <p className="text-xs font-medium text-muted">
          Their explanation{item.explainedAt ? ` · ${fmtMs(item.explainedAt)}` : ""}
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">
          {item.explanation || <span className="text-muted">They have not written anything yet.</span>}
        </p>
      </div>

      <ul className="space-y-1 border-t border-border pt-2 text-sm">
        {item.reports.map((r) => (
          <li key={r.id} className="flex flex-wrap gap-x-2">
            <span className="font-medium">{r.reason || "No reason given"}</span>
            <span className="text-muted">from <PersonLink p={r.reporter} /> · {fmtMs(r.at)}</span>
            {r.status !== "Pending" && r.status !== "" && <Badge>{r.status}</Badge>}
            {r.details && <span className="w-full break-words">{r.details}</span>}
          </li>
        ))}
        {item.reports.length === 0 && <li className="text-muted">No report on file.</li>}
      </ul>

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`/users/${item.person.uid}`} className="text-accent underline">Open profile</Link>
        <Link href={`/chats?user=${item.person.uid}`} className="text-accent underline">View their chats</Link>
      </div>

      {error && <ErrorBox message={error} />}

      <label className="block text-sm">
        <span className="text-muted">Note for the person (shown in the app if suspended)</span>
        <textarea className={`${input} mt-1 w-full`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      <div className="flex flex-wrap gap-2">
        {item.status !== "cleared" && (confirming === "restore" ? (
          <>
            <button className={btnPrimary} disabled={busy} onClick={() => act("restore")}>{busy ? "Restoring…" : "Yes, restore the account"}</button>
            <button className={btnGhost} disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
          </>
        ) : (
          <button className={btnPrimary} disabled={busy} onClick={() => setConfirming("restore")}><RotateCcw className="h-4 w-4" />Restore</button>
        ))}
        {item.status !== "blocked" && (confirming === "block" ? (
          <>
            <button className={btnDanger} disabled={busy} onClick={() => act("block")}>{busy ? "Suspending…" : "Yes, suspend"}</button>
            <button className={btnGhost} disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
          </>
        ) : (
          <button className={btnGhost} disabled={busy} onClick={() => setConfirming("block")}><Ban className="h-4 w-4" />Suspend</button>
        ))}
      </div>
      <p className="text-xs text-muted">
        Restore makes their pets visible again and marks the open reports as reviewed. Suspend keeps them on the
        suspended screen. Older app versions don&apos;t show the review screen.
      </p>
    </li>
  );
}

function Body() {
  const [u, set] = useUrlState({ tab: "under_review" });
  const { data, error, loading, reload } = useApi<Reviews>(PATH, 60_000);
  const tab = TABS.find((t) => t.key === u.tab) ?? TABS[0];
  const rows = data?.items.filter((i) => i.status === tab.key) ?? [];
  const refresh = () => { invalidate(PATH); reload(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => <Chip key={t.key} active={tab.key === t.key} count={data?.counts[t.key]} onClick={() => set({ tab: t.key })}>{t.label}</Chip>)}
        <button className={`${btnGhost} ml-auto !px-2.5 !py-1.5 text-xs`} onClick={refresh}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>
      {error && <ErrorBox message={`Failed to load the review queue: ${error}`} onRetry={refresh} />}
      {!data && !error && loading && <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-40" />)}</div>}
      {data && (rows.length === 0 ? <Empty>{tab.empty}</Empty> : (
        <ul className="space-y-3">{rows.map((i) => <Row key={i.person.uid} item={i} onDone={refresh} />)}</ul>
      ))}
    </div>
  );
}

export default function ReviewsPage() {
  return (
    <>
      <PageHeader
        title="Review queue"
        sub="Accounts put on hold automatically after 5 different people reported them. They stay signed in, see a review screen and can explain here."
      />
      <Suspense fallback={<Skeleton className="h-24" />}><Body /></Suspense>
    </>
  );
}

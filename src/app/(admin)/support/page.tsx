"use client";

import { RefreshCw, Send } from "lucide-react";
import { Suspense, useState } from "react";
import { PersonLink } from "@/components/people";
import { Badge, Chip, Empty, ErrorBox, PageHeader, Skeleton, btnGhost, btnPrimary, input } from "@/components/ui";
import { api, fmtMs } from "@/lib/api";
import type { Support, SupportItem, SupportStatus } from "@/lib/supportTypes";
import { invalidate, useApi } from "@/lib/query";
import { useUrlState } from "@/lib/urlstate";

const PATH = "/api/admin/support";
const TABS: { key: SupportStatus; label: string; empty: string }[] = [
  { key: "Open", label: "Waiting for a reply", empty: "No message is waiting." },
  { key: "Done", label: "Answered", empty: "No answered messages yet." },
];

function Row({ item, onDone }: { item: SupportItem; onDone: () => void }) {
  const [reply, setReply] = useState(item.reply);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(close: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api(PATH, { method: "POST", body: JSON.stringify({ id: item.id, reply: close ? "" : reply, close }) });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PersonLink p={item.person} />
        <Badge tone="accent">{item.topic || "Other"}</Badge>
        {item.platform && <Badge>{item.platform}</Badge>}
        <span className="ml-auto text-xs text-muted">{fmtMs(item.at)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{item.message}</p>
      {item.reply && item.status === "Done" && (
        <p className="rounded-lg bg-surface-2 p-3 text-sm"><span className="text-muted">Your reply · {fmtMs(item.repliedAt)}: </span>{item.reply}</p>
      )}
      {error && <ErrorBox message={error} />}
      <textarea className={`${input} w-full`} rows={3} maxLength={2000} placeholder="Write a reply. The person gets a notification and sees it in Help & support." value={reply} onChange={(e) => setReply(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={busy || !reply.trim() || reply.trim() === item.reply} onClick={() => send(false)}><Send className="h-4 w-4" />{busy ? "Sending…" : item.reply ? "Update reply" : "Send reply"}</button>
        {item.status === "Open" && <button className={btnGhost} disabled={busy} onClick={() => send(true)}>Close without reply</button>}
      </div>
    </li>
  );
}

function Body() {
  const [u, set] = useUrlState({ tab: "Open" });
  const { data, error, loading, reload } = useApi<Support>(PATH, 60_000);
  const tab = TABS.find((t) => t.key === u.tab) ?? TABS[0];
  const rows = data?.items.filter((i) => i.status === tab.key) ?? [];
  const refresh = () => { invalidate(PATH); reload(); };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => <Chip key={t.key} active={tab.key === t.key} count={data?.counts[t.key]} onClick={() => set({ tab: t.key })}>{t.label}</Chip>)}
        <button className={`${btnGhost} ml-auto !px-2.5 !py-1.5 text-xs`} onClick={refresh}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>
      {error && <ErrorBox message={`Failed to load support messages: ${error}`} onRetry={refresh} />}
      {!data && !error && loading && <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-32" />)}</div>}
      {data && (rows.length === 0 ? <Empty>{tab.empty}</Empty> : <ul className="space-y-3">{rows.map((i) => <Row key={i.id} item={i} onDone={refresh} />)}</ul>)}
    </div>
  );
}

export default function SupportPage() {
  return (
    <>
      <PageHeader title="Support" sub="Messages sent from Help & support in the app (version 1.2.1 and later). New ones are also posted to the team's Google Chat." />
      <Suspense fallback={<Skeleton className="h-24" />}><Body /></Suspense>
    </>
  );
}

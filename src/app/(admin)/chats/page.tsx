"use client";

import { RefreshCw, Search, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { Pagination } from "@/components/Pagination";
import { PersonLink, personLabel } from "@/components/people";
import { Badge, Chip, Empty, ErrorBox, PageHeader, Skeleton, btnGhost, input } from "@/components/ui";
import { fmtMs } from "@/lib/api";
import { chatHref, type ChatList, type KindFilter, type ViewLogEntry } from "@/lib/chatTypes";
import { useApi } from "@/lib/query";
import { useUrlState } from "@/lib/urlstate";

const DEFAULTS = { tab: "chats", q: "", user: "", kind: "all", page: "1", size: "25" };
const KINDS: { key: KindFilter; label: string }[] = [
  { key: "all", label: "All chats" },
  { key: "pet", label: "About a pet" },
  { key: "direct", label: "Person to person" },
];
const kindBadge = (k: "pet" | "direct") => <Badge tone={k === "direct" ? "accent" : "neutral"}>{k === "direct" ? "Person to person" : "Pet"}</Badge>;
const loadingRows = <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>;

type State = typeof DEFAULTS;
type SetState = (patch: Partial<State>) => void;

function ChatsTab({ u, set }: { u: State; set: SetState }) {
  const [q, setQ] = useState(u.q);
  const params = new URLSearchParams({ page: u.page, size: u.size, kind: u.kind });
  if (u.q) params.set("q", u.q);
  if (u.user) params.set("user", u.user);
  const { data, error, reload } = useApi<ChatList>(`/api/admin/chats?${params}`, 30_000);
  const reset: SetState = (patch) => set({ ...patch, page: "1" });

  return (
    <div className="space-y-4">
      <form className="relative max-w-md" onSubmit={(e) => { e.preventDefault(); reset({ q: q.trim() }); }}>
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <input className={`${input} pl-9`} aria-label="Search chats" placeholder="Search user name, email or pet — press Enter" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => <Chip key={k.key} active={u.kind === k.key} count={data?.counts[k.key]} onClick={() => reset({ kind: k.key })}>{k.label}</Chip>)}
        {u.user && (
          <button className={`${btnGhost} !px-2.5 !py-1.5 text-xs`} onClick={() => reset({ user: "" })}>
            Only {data?.user ? personLabel(data.user) : "one user"}<X className="h-3.5 w-3.5" />
          </button>
        )}
        <button className={`${btnGhost} ml-auto !px-2.5 !py-1.5 text-xs`} onClick={reload}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>
      {error && <ErrorBox message={`Failed to load chats: ${error}`} onRetry={reload} />}
      {!data && !error && loadingRows}
      {data && (data.rows.length === 0 ? <Empty>No chats match.</Empty> : (
        <>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {data.rows.map((c) => (
              <li key={`${c.kind}:${c.id}`} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5">
                    {kindBadge(c.kind)}
                    {c.participants.map((p, i) => <span key={p.uid}>{i > 0 && "↔ "}<PersonLink p={p} /></span>)}
                    {c.blocked && <Badge tone="danger">Blocked</Badge>}
                  </div>
                  <div className="text-xs text-muted">
                    {c.pet && <>About <Link className="underline" href={`/pets/${c.pet.id}`}>{c.pet.name || "a pet"}</Link> · </>}
                    Last activity {fmtMs(c.updatedAt ?? c.createdAt)}
                  </div>
                </div>
                <span className="text-xs text-muted">{c.messages === null ? "—" : c.messages} msgs</span>
                <Link href={chatHref(c.kind, c.id)} prefetch={false} className="text-accent underline">Open chat</Link>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} size={Number(u.size) || 25} total={data.total} onPage={(p) => set({ page: String(p) })} onSize={(s) => reset({ size: String(s) })} />
        </>
      ))}
    </div>
  );
}

function LogTab() {
  const { data, error, reload } = useApi<{ entries: ViewLogEntry[]; limited: boolean }>("/api/admin/chat-views", 0);
  if (error) return <ErrorBox message={`Failed to load the view log: ${error}`} onRetry={reload} />;
  if (!data) return loadingRows;
  if (!data.entries.length) return <Empty>No chat has been opened since this record started.</Empty>;
  return (
    <div className="space-y-3">
      {data.limited && <p className="text-xs text-muted">Showing the newest 200 openings.</p>}
      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-muted"><tr><th className="p-3">Opened</th><th className="p-3">Admin</th><th className="p-3">Chat between</th><th className="p-3" /></tr></thead>
          <tbody className="divide-y divide-border">
            {data.entries.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap p-3">{fmtMs(e.at)}</td>
                <td className="p-3">{e.adminEmail}</td>
                <td className="p-3"><span className="mr-2">{kindBadge(e.kind)}</span>{e.participants.map((p, i) => <span key={p.uid}>{i > 0 && " ↔ "}<PersonLink p={p} /></span>)}</td>
                <td className="p-3 text-right"><Link href={chatHref(e.kind, e.chatId)} prefetch={false} className="text-accent underline">Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Body() {
  const [u, set] = useUrlState(DEFAULTS);
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Chip active={u.tab !== "log"} onClick={() => set({ tab: "chats" })}>Chats</Chip>
        <Chip active={u.tab === "log"} onClick={() => set({ tab: "log" })}>View log</Chip>
      </div>
      {u.tab === "log" ? <LogTab /> : <ChatsTab u={u} set={set} />}
    </div>
  );
}

export default function ChatsPage() {
  return (
    <>
      <PageHeader title="Chats" sub="Review any chat for reports, safety checks and audits. Read-only. Every opening is recorded." />
      <Suspense fallback={<Skeleton className="h-24" />}><Body /></Suspense>
    </>
  );
}

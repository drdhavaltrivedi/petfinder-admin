"use client";

import { RefreshCw, Search, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { Pagination } from "@/components/Pagination";
import { PersonLink, personLabel } from "@/components/people";
import { Badge, Chip, Empty, ErrorBox, PageHeader, Skeleton, btnGhost, input } from "@/components/ui";
import { fmtMs } from "@/lib/api";
import { FLAG_LABELS, chatHref, type ChatList, type ChatRow, type KindFilter, type ViewLogEntry } from "@/lib/chatTypes";
import { useApi } from "@/lib/query";
import { useUrlState } from "@/lib/urlstate";

/** Filters a one-click view or "Clear filters" resets. Search, person and chat type are kept. */
const NO_FILTERS = { state: "", flag: "", listing: "", review: "", min: "", max: "", date: "", start: "", end: "", by: "", sort: "" };
const DEFAULTS = { tab: "chats", q: "", user: "", kind: "all", ...NO_FILTERS, page: "1", size: "25" };
const KINDS: { key: KindFilter; label: string }[] = [
  { key: "all", label: "All chats" },
  { key: "pet", label: "About a pet" },
  { key: "direct", label: "Person to person" },
];
const VIEWS: { label: string; filters: Partial<typeof NO_FILTERS> }[] = [
  { label: "Everything", filters: {} },
  { label: "Needs attention", filters: { flag: "attention" } },
  { label: "Conversations", filters: { state: "replied" } },
  { label: "Waiting over 24 hours", filters: { state: "overdue", sort: "waiting" } },
  { label: "New today", filters: { date: "today", by: "created", sort: "newest" } },
  { label: "Most messages", filters: { state: "has", sort: "messages" } },
];
const SELECTS: { key: "state" | "flag" | "listing" | "review" | "date" | "by" | "sort"; label: string; options: [string, string][] }[] = [
  { key: "state", label: "Messages", options: [["", "Any"], ["has", "Hide empty"], ["empty", "Only empty"], ["waiting", "One person wrote"], ["overdue", "Waiting over 24 hours"], ["replied", "Both replied"]] },
  { key: "flag", label: "Safety", options: [["", "Any"], ["attention", "Needs attention"], ["any", "Has any flag"], ["reported", "Reported account"], ["blocked", "Blocked"], ["money", "Money words"], ["repeated", "Repeated message"], ["none", "No flags"]] },
  { key: "review", label: "Review", options: [["", "Any"], ["none", "Not reviewed"], ["new", "New messages since review"], ["reviewed", "Reviewed"]] },
  { key: "listing", label: "Pet listing", options: [["", "Any"], ["active", "Active"], ["inactive", "Deactivated or removed"]] },
  { key: "date", label: "Date", options: [["", "Any time"], ["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["custom", "Choose dates"]] },
  { key: "by", label: "Date means", options: [["", "Last activity"], ["created", "Chat started"]] },
  { key: "sort", label: "Sort by", options: [["", "Latest activity"], ["messages", "Most messages"], ["waiting", "Longest waiting"], ["newest", "Newest chats"], ["oldest", "Oldest chats"]] },
];
const kindBadge = (k: "pet" | "direct") => <Badge tone={k === "direct" ? "accent" : "neutral"}>{k === "direct" ? "Person to person" : "Pet"}</Badge>;
const loadingRows = <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>;

type State = typeof DEFAULTS;
type SetState = (patch: Partial<State>) => void;

/** Midnight at the start of a day in the admin's own time zone. */
const startOfDay = (daysAgo = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - daysAgo); return d.getTime(); };
const dayStart = (s: string) => new Date(`${s}T00:00:00`).getTime();
const dayEnd = (s: string) => new Date(`${s}T23:59:59.999`).getTime();

function query(u: State) {
  const params = new URLSearchParams({ page: u.page, size: u.size, kind: u.kind, today: String(startOfDay()) });
  for (const k of ["q", "user", "state", "flag", "listing", "review", "min", "max", "by", "sort"] as const) if (u[k]) params.set(k, u[k]);
  if (u.date === "today") params.set("from", String(startOfDay()));
  if (u.date === "7d") params.set("from", String(startOfDay(6)));
  if (u.date === "30d") params.set("from", String(startOfDay(29)));
  if (u.date === "custom") {
    if (u.start) params.set("from", String(dayStart(u.start)));
    if (u.end) params.set("to", String(dayEnd(u.end)));
  }
  return params.toString();
}

const duration = (ms: number | null) => {
  if (ms === null) return "—";
  const min = ms / 60_000;
  return min < 60 ? `${Math.max(1, Math.round(min))} min` : min < 48 * 60 ? `${(min / 60).toFixed(1)} h` : `${Math.round(min / 1440)} days`;
};

function Metric({ label, value, hint, onClick }: { label: string; value: string; hint?: string; onClick?: () => void }) {
  const body = (<><div className="text-xs text-muted">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>{hint && <div className="text-xs text-muted">{hint}</div>}</>);
  const box = "rounded-xl border border-border bg-surface p-3 text-left";
  return onClick ? <button className={`${box} hover:bg-surface-2`} onClick={onClick}>{body}</button> : <div className={box}>{body}</div>;
}

function Status({ c }: { c: ChatRow }) {
  return (
    <>
      {c.state === "replied" && <Badge tone="success">Both replied</Badge>}
      {c.state === "waiting" && <Badge tone={c.overdue ? "warn" : "neutral"}>{c.overdue ? "Waiting over 24h" : "Waiting"}</Badge>}
      {c.state === "empty" && <Badge>No messages</Badge>}
      {c.flags.map((f) => <Badge key={f} tone="danger">{FLAG_LABELS[f]}</Badge>)}
      {c.review.state === "reviewed" && <Badge tone="success">Reviewed</Badge>}
      {c.review.state === "new" && <Badge tone="warn">New since review</Badge>}
      {c.listingInactive && <Badge>Listing off</Badge>}
    </>
  );
}

function ChatsTab({ u, set }: { u: State; set: SetState }) {
  const [q, setQ] = useState(u.q);
  const [min, setMin] = useState(u.min);
  const [max, setMax] = useState(u.max);
  const { data, error, loading, reload } = useApi<ChatList>(`/api/admin/chats?${query(u)}`, 30_000);
  const reset: SetState = (patch) => set({ ...patch, page: "1" });
  const view = (filters: Partial<typeof NO_FILTERS>) => { setMin(""); setMax(""); reset({ ...NO_FILTERS, ...filters }); };
  /** A number card keeps the chosen dates and replaces the other filters. */
  const narrow = (filters: Partial<typeof NO_FILTERS>) => view({ date: u.date, start: u.start, end: u.end, by: u.by, ...filters });
  const active = (filters: Partial<typeof NO_FILTERS>) => (Object.keys(NO_FILTERS) as (keyof typeof NO_FILTERS)[]).every((k) => u[k] === (filters[k] ?? ""));
  const filtered = !active({});
  const m = data?.metrics;

  return (
    <div className="space-y-4">
      {m && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Metric label="Chats" value={m.total.toLocaleString()} hint={`${m.withMessages.toLocaleString()} with messages`} onClick={() => narrow({})} />
          <Metric label="Started today" value={m.startedToday.toLocaleString()} onClick={() => view(VIEWS[4].filters)} />
          <Metric label="Reply rate" value={m.withMessages ? `${Math.round((100 * m.replied) / m.withMessages)}%` : "—"} hint={`${m.replied.toLocaleString()} with both replying`} onClick={() => narrow({ state: "replied" })} />
          <Metric label="Waiting over 24h" value={m.overdue.toLocaleString()} onClick={() => narrow({ state: "overdue", sort: "waiting" })} />
          <Metric label="Typical first reply" value={duration(m.medianFirstReplyMs)} hint="median, when answered" />
          <Metric label="Needs attention" value={m.attention.toLocaleString()} hint="flagged, not reviewed" onClick={() => narrow({ flag: "attention" })} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {VIEWS.map((v) => <Chip key={v.label} active={active(v.filters)} onClick={() => view(v.filters)}>{v.label}</Chip>)}
      </div>
      <form className="relative max-w-md" onSubmit={(e) => { e.preventDefault(); reset({ q: q.trim() }); }}>
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <input className={`${input} pl-9`} aria-label="Search chats" placeholder="Search user name, email or pet — press Enter" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3 md:grid-cols-4">
        {SELECTS.map((f) => (
          <label key={f.key} className="space-y-1 text-xs text-muted">
            {f.label}
            <select className={input} value={u[f.key]} onChange={(e) => reset({ [f.key]: e.target.value })}>
              {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ))}
        <form className="space-y-1 text-xs text-muted" onSubmit={(e) => { e.preventDefault(); reset({ min, max }); }}>
          Message count (min – max)
          <div className="flex gap-2">
            <input className={input} inputMode="numeric" aria-label="Fewest messages" placeholder="Min" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} onBlur={() => min !== u.min && reset({ min })} />
            <input className={input} inputMode="numeric" aria-label="Most messages allowed" placeholder="Max" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} onBlur={() => max !== u.max && reset({ max })} />
            <button type="submit" className="sr-only">Apply message count</button>
          </div>
        </form>
        {u.date === "custom" && (
          <>
            <label className="space-y-1 text-xs text-muted">From<input type="date" className={input} value={u.start} onChange={(e) => reset({ start: e.target.value })} /></label>
            <label className="space-y-1 text-xs text-muted">To<input type="date" className={input} value={u.end} onChange={(e) => reset({ end: e.target.value })} /></label>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => <Chip key={k.key} active={u.kind === k.key} count={data?.counts[k.key]} onClick={() => reset({ kind: k.key })}>{k.label}</Chip>)}
        {u.user && (
          <button className={`${btnGhost} !px-2.5 !py-1.5 text-xs`} onClick={() => reset({ user: "" })}>
            Only {data?.user ? personLabel(data.user) : "one user"}<X className="h-3.5 w-3.5" />
          </button>
        )}
        {filtered && <button className="text-sm text-accent underline" onClick={() => view({})}>Clear filters</button>}
        {data && <span className="ml-auto text-xs text-muted">Counted {fmtMs(data.asOf)}</span>}
        <button className={`${btnGhost} ${data ? "" : "ml-auto"} !px-2.5 !py-1.5 text-xs`} onClick={reload}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>
      {error && <ErrorBox message={`Failed to load chats: ${error}`} onRetry={reload} />}
      {!data && !error && loadingRows}
      {data && (
        <div className={loading ? "space-y-4 opacity-50" : "space-y-4"} aria-busy={loading}>
          {data.rows.length === 0 ? <Empty>No chats match these filters.</Empty> : (
            <>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {data.rows.map((c) => (
                  <li key={`${c.kind}:${c.id}`} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-1.5">
                        {kindBadge(c.kind)}
                        {c.participants.map((p, i) => <span key={p.uid}>{i > 0 && "↔ "}<PersonLink p={p} /></span>)}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5"><Status c={c} /></div>
                      <div className="text-xs text-muted">
                        {c.pet && <>About <Link className="underline" href={`/pets/${c.pet.id}`}>{c.pet.name || "a pet"}</Link> · </>}
                        Started {fmtMs(c.createdAt)} · Last activity {fmtMs(c.activityAt)}
                        {c.review.note && <> · Note: {c.review.note}</>}
                      </div>
                    </div>
                    <span className="text-xs text-muted">{c.messages} msgs</span>
                    <Link href={chatHref(c.kind, c.id)} prefetch={false} className="text-accent underline">Open chat</Link>
                  </li>
                ))}
              </ul>
              <Pagination page={data.page} size={Number(u.size) || 25} total={data.total} onPage={(p) => set({ page: String(p) })} onSize={(s) => reset({ size: String(s) })} />
            </>
          )}
        </div>
      )}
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

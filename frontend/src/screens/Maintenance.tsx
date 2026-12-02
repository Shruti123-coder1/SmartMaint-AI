import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import type { MaintenanceItem, Screen } from "../types";
import { useData } from "../context/DataContext";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../components/Feedback";
import StatusBadge from "../components/StatusBadge";
import { fmtDuration, fmtIstDateTime, parseUtc } from "../lib/format";

interface MaintenanceProps {
  onSelectMachine: (id: string) => void;
  onNavigate: (screen: Screen) => void;
}

type Tab = "todo" | "scheduled" | "completed";

const BORDER = "#e2e8f0";

const RISK_COLOR: Record<MaintenanceItem["risk"], string> = {
  high: "#ef4444",
  medium: "#f59e0b",
  low: "#06b6d4",
};
const RISK_RANK: Record<MaintenanceItem["risk"], number> = { high: 0, medium: 1, low: 2 };

/** The current time, refreshed every `ms`, so "due in 2 h" keeps counting. */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

/** "2026-12-04T10:00:00" (UTC text) -> "4 Dec 2026" in IST. */
function fmtDay(iso: string | undefined | null): string {
  const date = parseUtc(iso);
  return date ? dayFormat.format(date) : "-";
}

/** "Due in 2 d" / "Overdue by 5 h". */
function dueInfo(dueIso: string, now: Date): { text: string; overdue: boolean } {
  const due = parseUtc(dueIso);
  if (!due) return { text: "-", overdue: false };
  const diff = due.getTime() - now.getTime();
  const hours = Math.abs(diff) / 3_600_000;
  const span = hours < 48 ? `${Math.max(1, Math.round(hours))} h` : `${Math.round(hours / 24)} d`;
  return diff >= 0 ? { text: `Due in ${span}`, overdue: false } : { text: `Overdue by ${span}`, overdue: true };
}

/** "admin@example.com" -> "admin" */
const shortName = (who: string | null | undefined): string => (who ? who.split("@")[0] : "-");

/** Seconds between two UTC texts (null when one of them is missing). */
function secondsBetween(fromIso: string | null | undefined, toIso: string | null | undefined): number | null {
  const from = parseUtc(fromIso);
  const to = parseUtc(toIso);
  return from && to ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000)) : null;
}

/** Shown instead of a bare "-" when a finished job has no date (jobs from before the dates were saved). */
const NOT_RECORDED = <span className="text-slate-300 italic">not recorded</span>;

const byUrgency = (a: MaintenanceItem, b: MaintenanceItem): number =>
  RISK_RANK[a.risk] - RISK_RANK[b.risk] || a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id);

/** Created -> Scheduled -> Completed, with the time of each step. */
function Progress({ item }: { item: MaintenanceItem }) {
  const steps = [
    { label: "Created", at: item.createdAt, done: true },
    { label: "Scheduled", at: item.scheduledAt, done: item.status !== "pending" },
    { label: "Completed", at: item.completedAt, done: item.status === "completed" },
  ];
  return (
    <ol className="flex items-start">
      {steps.map((step, i) => {
        const next = steps[i + 1];
        return (
          <li key={step.label} className="flex-1 min-w-0">
            <div className="flex items-center">
              <span
                className="size-4 rounded-full flex items-center justify-center shrink-0"
                style={{ background: step.done ? "#22c55e" : "#e2e8f0" }}
              >
                {step.done && (
                  <svg viewBox="0 0 20 20" fill="none" stroke="white" strokeWidth="3" className="size-2.5">
                    <path d="m4 10 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              {next && <span className="flex-1 h-0.5 mx-1" style={{ background: next.done ? "#22c55e" : "#e2e8f0" }} />}
            </div>
            <div className="mt-1 text-[10px] font-semibold text-slate-600">{step.label}</div>
            <div className="text-[10px] font-mono text-slate-400 truncate">{step.at ? fmtIstDateTime(step.at) : step.done ? "not recorded" : "-"}</div>
          </li>
        );
      })}
    </ol>
  );
}

function StatCard({ label, value, hint, color }: { label: string; value: number; hint: string; color: string }) {
  return (
    <div className="bg-white rounded-xl border p-4 shadow-sm" style={{ borderColor: BORDER }}>
      <div className="flex items-baseline gap-2">
        <div className="text-2xl font-bold" style={{ color }}>{value}</div>
        <div className="text-xs font-semibold text-slate-700">{label}</div>
      </div>
      <div className="text-[11px] text-slate-400 mt-0.5">{hint}</div>
    </div>
  );
}

export default function Maintenance({ onSelectMachine, onNavigate }: MaintenanceProps) {
  const { maintenance: data } = useData();
  const now = useNow(60_000);
  const [tab, setTab] = useState<Tab>("todo");
  const [search, setSearch] = useState("");

  const items = data.items;

  const todo = useMemo(() => items.filter((m) => m.status === "pending").sort(byUrgency), [items]);
  const scheduled = useMemo(() => items.filter((m) => m.status === "scheduled").sort(byUrgency), [items]);
  const completed = useMemo(
    () =>
      items
        .filter((m) => m.status === "completed")
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "") || b.id.localeCompare(a.id)),
    [items],
  );

  const open = [...todo, ...scheduled];
  const highOpen = open.filter((m) => m.risk === "high").length;
  const mediumOpen = open.filter((m) => m.risk === "medium").length;

  const query = search.trim().toLowerCase();
  const matches = (m: MaintenanceItem): boolean =>
    !query ||
    m.machineId.toLowerCase().includes(query) ||
    m.machineName.toLowerCase().includes(query) ||
    m.predictedFailure.toLowerCase().includes(query) ||
    m.id.toLowerCase().includes(query);

  const shown = (tab === "todo" ? todo : tab === "scheduled" ? scheduled : completed).filter(matches);

  const schedule = (id: string) => void data.updateStatus(id, "scheduled");
  const complete = (id: string) => void data.updateStatus(id, "completed");
  const openLive = (machineId: string) => { onSelectMachine(machineId); onNavigate("livemonitor"); };

  const tabs: { value: Tab; label: string; count: number }[] = [
    { value: "todo", label: "To do", count: todo.length },
    { value: "scheduled", label: "Scheduled", count: scheduled.length },
    { value: "completed", label: "Completed", count: completed.length },
  ];

  const jobCard = (m: MaintenanceItem) => {
    const color = RISK_COLOR[m.risk];
    const due = dueInfo(m.dueDate, now);
    const busy = data.busyId === m.id;
    return (
      <article key={m.id} className="bg-white rounded-xl border shadow-sm overflow-hidden flex" style={{ borderColor: BORDER }}>
        <div className="w-1 shrink-0" style={{ background: color }} />
        <div className="flex-1 min-w-0 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-800 truncate">{m.machineName}</div>
              <div className="text-[11px] font-mono text-slate-400">{m.machineId} · {m.id}</div>
            </div>
            <StatusBadge status={m.risk} />
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400">Issue</div>
            <div className="text-xs font-medium text-slate-800 mt-0.5">{m.predictedFailure}</div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400">What to do</div>
            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">{m.recommendation}</p>
          </div>

          <Progress item={m} />

          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Due {fmtDay(m.dueDate)}</span>
            <span
              className="font-semibold px-2 py-0.5 rounded-full text-[11px]"
              style={due.overdue ? { color: "#b91c1c", background: "rgba(239,68,68,0.10)" } : { color: "#475569", background: "#f1f5f9" }}
            >{due.text}</span>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => openLive(m.machineId)}
              className="flex-1 text-xs font-medium py-2 rounded-lg"
              style={{ color: "#0891b2", background: "rgba(8,145,178,0.08)" }}
            >View live</button>
            {m.status === "pending" ? (
              <button
                disabled={busy}
                onClick={() => schedule(m.id)}
                className="flex-1 text-xs font-semibold py-2 rounded-lg text-white disabled:opacity-50"
                style={{ background: "#0891b2" }}
              >Schedule job</button>
            ) : (
              <button
                disabled={busy}
                onClick={() => complete(m.id)}
                className="flex-1 text-xs font-semibold py-2 rounded-lg text-white disabled:opacity-50"
                style={{ background: "#22c55e" }}
              >Job done</button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 lg:p-6" style={{ background: "#f1f5f9" }}>
      <div className="max-w-[1400px] mx-auto space-y-5">

        {data.error && <ErrorBlock message={data.error} onRetry={data.refresh} />}
        {data.actionError && <ErrorBlock message={data.actionError} />}
        {data.loading && items.length === 0 && <LoadingBlock label="Loading maintenance jobs..." />}

        {/* Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="High priority" value={highOpen} hint="open jobs" color="#ef4444" />
          <StatCard label="Medium priority" value={mediumOpen} hint="open jobs" color="#f59e0b" />
          <StatCard label="Scheduled" value={scheduled.length} hint="waiting for the work" color="#0891b2" />
          <StatCard label="Completed" value={completed.length} hint="jobs done" color="#22c55e" />
        </div>

        {/* Tabs + search */}
        <div className="flex flex-wrap items-center gap-3 border-b" style={{ borderColor: BORDER }}>
          <div className="flex items-center gap-1" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.value}
                role="tab"
                aria-selected={tab === t.value}
                onClick={() => setTab(t.value)}
                className="px-4 py-2.5 text-sm font-semibold -mb-px border-b-2 transition-colors flex items-center gap-2"
                style={{ borderColor: tab === t.value ? "#0891b2" : "transparent", color: tab === t.value ? "#0891b2" : "#64748b" }}
              >
                {t.label}
                <span className="text-[11px] font-semibold px-1.5 rounded-full" style={{ background: "#e2e8f0", color: "#475569" }}>{t.count}</span>
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
            placeholder="Search machine or issue..."
            aria-label="Search maintenance jobs"
            className="ml-auto mb-1.5 text-xs rounded-lg border px-3 py-2 outline-none bg-white w-full sm:w-64"
            style={{ borderColor: BORDER }}
          />
        </div>

        {/* To do / Scheduled: job cards */}
        {tab !== "completed" && (
          shown.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{shown.map(jobCard)}</div>
          ) : (
            <div className="bg-white rounded-xl border shadow-sm" style={{ borderColor: BORDER }}>
              <EmptyBlock>
                {query
                  ? "No jobs match your search."
                  : tab === "todo"
                    ? "No jobs waiting. A job is created automatically when a machine stays abnormal for a while."
                    : "No scheduled jobs."}
              </EmptyBlock>
            </div>
          )
        )}

        {/* Completed: table with the dates */}
        {tab === "completed" && (
          <div className="bg-white rounded-xl border shadow-sm overflow-hidden" style={{ borderColor: BORDER }}>
            {shown.length === 0 ? (
              <EmptyBlock>{query ? "No jobs match your search." : "No completed jobs yet."}</EmptyBlock>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-[900px] w-full text-sm">
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: `1px solid ${BORDER}` }}>
                        {["Machine", "Issue", "Priority", "Created", "Completed", "Took", "Closed by"].map((h) => (
                          <th key={h} className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((m: MaintenanceItem) => (
                        <tr key={m.id} className="border-b" style={{ borderColor: "#f1f5f9" }}>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="text-xs font-semibold text-slate-800">{m.machineName}</div>
                            <div className="text-[10px] font-mono text-slate-400">{m.machineId} · {m.id}</div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{m.predictedFailure}</td>
                          <td className="px-4 py-3"><StatusBadge status={m.risk} /></td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{m.createdAt ? fmtIstDateTime(m.createdAt) : NOT_RECORDED}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">{m.completedAt ? fmtIstDateTime(m.completedAt) : NOT_RECORDED}</td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{secondsBetween(m.createdAt, m.completedAt) === null ? NOT_RECORDED : fmtDuration(secondsBetween(m.createdAt, m.completedAt))}</td>
                          <td className="px-4 py-3 text-xs text-slate-600">{m.completedBy ? shortName(m.completedBy) : NOT_RECORDED}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100">
                  {shown.map((m: MaintenanceItem) => (
                    <article key={m.id} className="p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-800">{m.machineName}</div>
                          <div className="text-[11px] font-mono text-slate-400">{m.machineId} · {m.id}</div>
                        </div>
                        <StatusBadge status={m.risk} />
                      </div>
                      <div className="text-xs text-slate-600">{m.predictedFailure}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Completed {m.completedAt ? fmtIstDateTime(m.completedAt) : "not recorded"}{m.completedBy ? ` · ${shortName(m.completedBy)}` : ""}
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <p className="text-[11px] text-slate-400">Times are in IST. A job is completed when you press Job done; the machine's open alerts close with it.</p>
      </div>
    </div>
  );
}
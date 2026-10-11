import type { MachineStatus } from "../types";

interface StatusBadgeProps {
  status: MachineStatus | "critical" | "warning" | "info" | "open" | "acknowledged" | "resolved" | "high" | "medium" | "low";
  size?: "sm" | "md";
}

const CONFIG: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  normal:       { bg: "bg-emerald-50",  text: "text-emerald-700",  dot: "bg-emerald-500", label: "Normal" },
  warning:      { bg: "bg-amber-50",    text: "text-amber-700",    dot: "bg-amber-500",   label: "Warning" },
  critical:     { bg: "bg-red-50",      text: "text-red-700",      dot: "bg-red-500",     label: "Critical" },
  idle:         { bg: "bg-slate-100",   text: "text-slate-600",    dot: "bg-slate-400",   label: "Idle" },
  info:         { bg: "bg-sky-50",      text: "text-sky-700",      dot: "bg-sky-500",     label: "Info" },
  open:         { bg: "bg-red-50",      text: "text-red-700",      dot: "bg-red-500",     label: "Open" },
  acknowledged: { bg: "bg-amber-50",    text: "text-amber-700",    dot: "bg-amber-500",   label: "Acknowledged" },
  resolved:     { bg: "bg-emerald-50",  text: "text-emerald-700",  dot: "bg-emerald-500", label: "Resolved" },
  high:         { bg: "bg-red-50",      text: "text-red-700",      dot: "bg-red-500",     label: "High Risk" },
  medium:       { bg: "bg-amber-50",    text: "text-amber-700",    dot: "bg-amber-500",   label: "Medium Risk" },
  low:          { bg: "bg-sky-50",      text: "text-sky-700",      dot: "bg-sky-500",     label: "Low Risk" },
};

export default function StatusBadge({ status, size = "sm" }: StatusBadgeProps) {
  const c = CONFIG[status] ?? CONFIG.idle;
  const pad = size === "md" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium ${c.bg} ${c.text} ${pad}`}>
      <span className={`size-1.5 rounded-full ${c.dot} ${status === "normal" || status === "resolved" ? "animate-pulse-dot" : ""}`} />
      {c.label}
    </span>
  );
}

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { ReportContent } from "../types";

type RGB = [number, number, number];

/* ---------- Theme ---------- */
const NAVY: RGB = [11, 25, 41];
const NAVY_2: RGB = [22, 50, 96];
const CYAN: RGB = [8, 145, 178];
const CYAN_LIGHT: RGB = [34, 211, 238];
const SLATE_800: RGB = [30, 41, 59];
const SLATE_600: RGB = [71, 85, 105];
const SLATE_500: RGB = [100, 116, 139];
const SLATE_400: RGB = [148, 163, 184];
const SLATE_200: RGB = [226, 232, 240];
const SLATE_100: RGB = [241, 245, 249];
const SLATE_50: RGB = [248, 250, 252];
const WHITE: RGB = [255, 255, 255];

const STATUS_COLORS: Record<string, RGB> = {
  normal: [34, 197, 94],
  warning: [245, 158, 11],
  critical: [239, 68, 68],
  info: [6, 182, 212],
  high: [239, 68, 68],
  medium: [245, 158, 11],
  low: [6, 182, 212],
  open: [239, 68, 68],
  acknowledged: [245, 158, 11],
  resolved: [34, 197, 94],
  pending: [245, 158, 11],
  scheduled: [6, 182, 212],
  completed: [34, 197, 94],
  idle: [148, 163, 184],
};

const MARGIN = 14;
const GAP = 8;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const colorFor = (k: string): RGB => STATUS_COLORS[k.toLowerCase()] ?? CYAN;
const sum = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const get = (c: Record<string, number> | undefined, k: string) => c?.[k] ?? 0;

/* ---------- Layout helpers ---------- */
function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  const pageH = doc.internal.pageSize.getHeight();
  if (y + needed > pageH - 22) {
    doc.addPage();
    return 20;
  }
  return y;
}

function sectionTitle(doc: jsPDF, title: string, y: number): number {
  y = ensureSpace(doc, y, 22);
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFillColor(...CYAN);
  doc.rect(MARGIN, y - 4.5, 1.6, 6.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...SLATE_800);
  doc.text(title.toUpperCase(), MARGIN + 4.5, y);
  doc.setDrawColor(...SLATE_200);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y + 3, pageW - MARGIN, y + 3);
  return y + 10;
}

/** Horizontal bar chart, drawn at x with given width. Returns new y. */
function barChart(
  doc: jsPDF,
  title: string,
  counts: Record<string, number>,
  x: number,
  y: number,
  width: number
): number {
  const entries = Object.entries(counts);
  const labelW = 26;
  const valueW = 10;
  const barW = width - labelW - valueW;
  const rowH = 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(title.toUpperCase(), x, y);
  y += 5;

  if (entries.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_400);
    doc.text("No data", x, y + 4);
    return y + rowH;
  }

  const max = Math.max(...entries.map(([, v]) => v), 1);
  entries.forEach(([name, value]) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SLATE_800);
    doc.text(cap(name), x, y + 4);

    doc.setFillColor(...SLATE_100);
    doc.roundedRect(x + labelW, y, barW, 5, 1, 1, "F");

    if (value > 0) {
      const w = Math.max((value / max) * barW, 2);
      doc.setFillColor(...colorFor(name));
      doc.roundedRect(x + labelW, y, w, 5, 1, 1, "F");
    }

    doc.setFont("helvetica", "bold");
    doc.text(String(value), x + labelW + barW + 3, y + 4);
    y += rowH;
  });
  return y;
}

/** Small table (Label | Count | Share) with coloured labels. Returns new y. */
function countTable(
  doc: jsPDF,
  head: string,
  counts: Record<string, number>,
  x: number,
  y: number,
  width: number
): number {
  const total = sum(counts);
  const body = Object.entries(counts).map(([k, v]) => [
    cap(k),
    String(v),
    total > 0 ? `${((v / total) * 100).toFixed(0)}%` : "0%",
  ]);
  if (body.length === 0) body.push(["No data", "-", "-"]);
  body.push(["Total", String(total), total > 0 ? "100%" : "-"]);

  const keys = Object.keys(counts);

  autoTable(doc, {
    startY: y,
    head: [[head, "Count", "Share"]],
    body,
    theme: "plain",
    tableWidth: width,
    margin: { left: x, right: doc.internal.pageSize.getWidth() - x - width },
    styles: { font: "helvetica", fontSize: 9, cellPadding: 2.2, textColor: SLATE_800, lineColor: SLATE_200, lineWidth: 0.1 },
    headStyles: { fillColor: NAVY_2, textColor: WHITE, fontStyle: "bold", fontSize: 8.5 },
    alternateRowStyles: { fillColor: SLATE_50 },
    columnStyles: {
      1: { halign: "right", cellWidth: 18 },
      2: { halign: "right", cellWidth: 18 },
    },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      const isTotal = data.row.index === body.length - 1;
      if (isTotal) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = SLATE_100;
        return;
      }
      if (data.column.index === 0 && keys[data.row.index]) {
        data.cell.styles.textColor = colorFor(keys[data.row.index]);
        data.cell.styles.fontStyle = "bold";
      }
    },
  });
  return (doc as any).lastAutoTable.finalY;
}

/** Chart + table stacked, in one column. */
function breakdownColumn(
  doc: jsPDF,
  title: string,
  counts: Record<string, number>,
  x: number,
  y: number,
  width: number
): number {
  let yy = barChart(doc, title, counts, x, y, width);
  yy = countTable(doc, "Category", counts, x, yy + 2, width);
  return yy;
}

/** Two breakdowns side by side. */
function twoColumns(
  doc: jsPDF,
  left: { title: string; counts: Record<string, number> },
  right: { title: string; counts: Record<string, number> },
  y: number
): number {
  const pageW = doc.internal.pageSize.getWidth();
  const colW = (pageW - MARGIN * 2 - GAP) / 2;
  const rows = Math.max(Object.keys(left.counts).length, Object.keys(right.counts).length, 1);
  y = ensureSpace(doc, y, 14 + rows * 8 + (rows + 2) * 8);

  const yL = breakdownColumn(doc, left.title, left.counts, MARGIN, y, colW);
  const yR = breakdownColumn(doc, right.title, right.counts, MARGIN + colW + GAP, y, colW);
  return Math.max(yL, yR) + 10;
}

/* ---------- Main ---------- */
export function downloadReportPdf(content: ReportContent): void {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const { report, machines, alerts, maintenance } = content;

  doc.setProperties({
    title: `${report.id} - ${report.type}`,
    subject: "SmartMaint AI Predictive Maintenance Report",
    author: "SmartMaint AI",
  });

  /* ----- Header band ----- */
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 54, "F");
  doc.setFillColor(...NAVY_2);
  doc.rect(0, 40, pageW, 14, "F");
  doc.setFillColor(...CYAN);
  doc.rect(0, 54, pageW, 1.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(21);
  doc.setTextColor(...WHITE);
  doc.text("SmartMaint AI", pageW / 2, 16, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...CYAN_LIGHT);
  doc.text("Predictive Maintenance Report", pageW / 2, 23, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...WHITE);
  doc.text(report.type, pageW / 2, 34, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_400);
  doc.text(`Period: ${report.dateRange}   |   ${report.machineFilter}`, pageW / 2, 46, { align: "center" });
  doc.text(`Generated: ${content.generatedAt} UTC   |   Report ID: ${report.id}`, pageW / 2, 51, { align: "center" });

  let y = 68;

  /* ----- Report details ----- */
  y = sectionTitle(doc, "Report details", y);
  autoTable(doc, {
    startY: y,
    body: [
      ["Report ID", report.id],
      ["Report type", report.type],
      ["Period label", report.dateRange],
      ["Machine filter", report.machineFilter],
      ["Generated (UTC)", String(content.generatedAt)],
    ],
    theme: "plain",
    margin: { left: MARGIN, right: MARGIN },
    styles: { font: "helvetica", fontSize: 9.5, cellPadding: 2.4, textColor: SLATE_800, lineColor: SLATE_200, lineWidth: 0.1 },
    columnStyles: {
      0: { fontStyle: "bold", textColor: SLATE_600, fillColor: SLATE_50, cellWidth: 40 },
    },
  });
  y = (doc as any).lastAutoTable.finalY + 12;

  /* ----- Summary cards ----- */
  y = sectionTitle(doc, "Summary", y);
  y = ensureSpace(doc, y, 60);

  const cards: { value: number; label: string; color: RGB }[] = [
    { value: machines.total, label: "Machines", color: CYAN },
    { value: alerts.total, label: "Alerts", color: [245, 158, 11] },
    { value: maintenance.total, label: "Maintenance items", color: [34, 197, 94] },
  ];
  const cardGap = 5;
  const cardW = (pageW - MARGIN * 2 - cardGap * 2) / 3;
  cards.forEach((c, i) => {
    const x = MARGIN + i * (cardW + cardGap);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cardW, 24, 2, 2, "FD");
    doc.setFillColor(...c.color);
    doc.roundedRect(x, y, 2, 24, 1, 1, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(...SLATE_800);
    doc.text(String(c.value), x + cardW / 2, y + 12, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_500);
    doc.text(c.label, x + cardW / 2, y + 19, { align: "center" });
  });
  y += 32;

  /* ----- Key highlights ----- */
  const highlights: string[] = [];
  const critMachines = get(machines.byStatus, "critical");
  const warnMachines = get(machines.byStatus, "warning");
  const openAlerts = get(alerts.byStatus, "open");
  const critAlerts = get(alerts.bySeverity, "critical");
  const highRisk = get(maintenance.byRisk, "high");
  const pendingMaint = get(maintenance.byStatus, "pending");

  highlights.push(`${critMachines} machine(s) in critical state and ${warnMachines} in warning state out of ${machines.total}.`);
  highlights.push(`${openAlerts} open alert(s), of which ${critAlerts} are critical severity (total alerts: ${alerts.total}).`);
  highlights.push(`${highRisk} high-risk maintenance item(s); ${pendingMaint} item(s) pending (total items: ${maintenance.total}).`);

  y = ensureSpace(doc, y, 14 + highlights.length * 9);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_500);
  doc.text("KEY HIGHLIGHTS", MARGIN, y);
  y += 5;
  highlights.forEach((h) => {
    const lines = doc.splitTextToSize(h, pageW - MARGIN * 2 - 8) as string[];
    doc.setFillColor(...CYAN);
    doc.circle(MARGIN + 1.5, y - 1, 0.9, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_800);
    doc.text(lines, MARGIN + 6, y);
    y += lines.length * 5 + 2;
  });
  y += 8;

  /* ----- Machines ----- */
  y = sectionTitle(doc, "Machine status", y);
  y = ensureSpace(doc, y, 14 + Math.max(Object.keys(machines.byStatus).length, 1) * 8 + 40);
  const halfW = (pageW - MARGIN * 2 - GAP) / 2;
  const yBar = barChart(doc, "Machines by status", machines.byStatus, MARGIN, y, halfW);
  const yTbl = countTable(doc, "Status", machines.byStatus, MARGIN + halfW + GAP, y, halfW);
  y = Math.max(yBar, yTbl) + 12;

  /* ----- Alerts ----- */
  y = sectionTitle(doc, "Alerts", y);
  y = twoColumns(
    doc,
    { title: "Alerts by severity", counts: alerts.bySeverity },
    { title: "Alerts by status", counts: alerts.byStatus },
    y
  );

  /* ----- Maintenance ----- */
  y = sectionTitle(doc, "Maintenance", y + 2);
  y = twoColumns(
    doc,
    { title: "Maintenance by risk", counts: maintenance.byRisk },
    { title: "Maintenance by status", counts: maintenance.byStatus },
    y
  );

  /* ----- Note ----- */
  if (content.note) {
    const lines = doc.splitTextToSize(content.note, pageW - MARGIN * 2 - 10) as string[];
    const boxH = lines.length * 4.6 + 12;
    y = ensureSpace(doc, y + 2, boxH);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.roundedRect(MARGIN, y, pageW - MARGIN * 2, boxH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    doc.text("NOTE", MARGIN + 5, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_500);
    doc.text(lines, MARGIN + 5, y + 11);
  }

  /* ----- Footer on every page ----- */
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, pageH - 14, pageW - MARGIN, pageH - 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...SLATE_400);
    doc.text(`SmartMaint AI  |  ${report.id}  |  ${report.type}`, MARGIN, pageH - 9);
    doc.text(`Page ${i} of ${total}`, pageW - MARGIN, pageH - 9, { align: "right" });
  }

  doc.save(`${report.id}.pdf`);
}
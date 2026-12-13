// Exports: Markdown, JSON, CSV and PDF (jsPDF, text-based so it stays searchable).
import { jsPDF } from "jspdf";

export function download(name: string, data: string | Blob, mime = "text/plain") {
  const blob = typeof data === "string" ? new Blob([data], { type: `${mime};charset=utf-8` }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "export";
export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

export function toCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

/** Renders simple Markdown (headings, bullets, numbered lists, paragraphs, tables as text) into a clean A4 PDF. */
export function markdownToPdf(md: string, title: string): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 54;
  let y = M;
  const footer = () => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`ATELIER OSINT — ${title.slice(0, 80)}`, M, H - 28);
    doc.text(`Page ${doc.getNumberOfPages()}`, W - M, H - 28, { align: "right" });
  };
  const ensure = (h: number) => {
    if (y + h > H - 50) {
      footer();
      doc.addPage();
      y = M;
    }
  };
  const write = (text: string, size: number, style: "normal" | "bold" | "italic", color = 20, indent = 0, gap = 4) => {
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(text, W - M * 2 - indent) as string[];
    for (const l of lines) {
      ensure(size * 1.35);
      doc.text(l, M + indent, y);
      y += size * 1.35;
    }
    y += gap;
  };
  const clean = (s: string) =>
    s
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/(^|\s)_(.+?)_/g, "$1$2")
      .replace(/`§?([^`]+)`/g, "[$1]")
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 <$2>")
      .replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ–—‘’“”•]/g, "");

  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      y += 4;
      continue;
    }
    if (/^#\s/.test(line)) {
      ensure(30);
      write(clean(line.slice(2)), 18, "bold", 10, 0, 6);
      doc.setDrawColor(40, 120, 200);
      doc.setLineWidth(1.2);
      doc.line(M, y - 4, W - M, y - 4);
      y += 6;
    } else if (/^##\s/.test(line)) {
      y += 6;
      write(clean(line.slice(3)), 13.5, "bold", 15, 0, 3);
    } else if (/^###\s/.test(line)) write(clean(line.slice(4)), 11.5, "bold", 30, 0, 2);
    else if (/^\s*[-*]\s/.test(line)) {
      const depth = Math.floor((line.match(/^\s*/)?.[0].length ?? 0) / 2);
      write(`• ${clean(line.replace(/^\s*[-*]\s/, ""))}`, 10, "normal", 30, 10 + depth * 12, 1);
    } else if (/^\s*\d+\.\s/.test(line)) write(clean(line.trim()), 10, "normal", 30, 10, 1);
    else if (/^\|/.test(line)) {
      if (/^\|[\s:-]+\|/.test(line)) continue;
      write(clean(line.split("|").filter(Boolean).map((c) => c.trim()).join("   |   ")), 9, "normal", 40, 0, 1);
    } else if (/^>\s?/.test(line)) write(clean(line.replace(/^>\s?/, "")), 10, "italic", 90, 12, 2);
    else if (/^---+$/.test(line)) {
      ensure(12);
      doc.setDrawColor(200);
      doc.line(M, y, W - M, y);
      y += 10;
    } else write(clean(line), 10, "normal", 30, 0, 3);
  }
  footer();
  return doc.output("blob");
}

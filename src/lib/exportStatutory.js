// lib/exportStatutory.js — Excel / PDF for the EPF and ESI statements.
//   spec = {
//     headLines: ["SIEC India Private Limited", "E P F Statement for the month of OCTOBER 2026", "Establishment ID: ..."],
//     columns:   [{ header, value: (row) => cell, align: "left" | "right" }],
//     rows, totals: [ one value per column, "" for none ],
//     blocks:    [ [cell, cell, ...], ... ]   // lines under the totals, each as { cells: [...], bold }
//   }
import { PDF_SIGNATURES } from "./exportFormat";

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const show = (v) => (v === undefined || v === null ? "" : typeof v === "number" ? v.toLocaleString("en-IN") : String(v));

export async function exportStatutoryXlsx(spec, filename) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Statement");
  const n = spec.columns.length;
  spec.headLines.forEach((line, i) => {
    const r = ws.addRow([line]);
    r.font = { bold: true, size: i === 0 ? 14 : 12 };
    ws.mergeCells(r.number, 1, r.number, n);
    r.alignment = { horizontal: "center" };
  });
  ws.addRow([]);
  const head = ws.addRow(spec.columns.map((c) => c.header));
  head.font = { bold: true, size: 10 };
  head.height = 30;                                  // two-line headings
  head.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
  head.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEEA" } }; });
  spec.rows.forEach((r) => ws.addRow(spec.columns.map((c) => c.value(r))));
  ws.addRow(spec.totals).font = { bold: true };
  ws.addRow([]);
  spec.blocks.forEach((b) => { const r = ws.addRow(b.cells); if (b.bold) r.font = { bold: true }; });
  spec.columns.forEach((c, i) => {
    const longest = Math.max(...c.header.split("\n").map((h) => h.length), ...spec.rows.map((r) => String(c.value(r) ?? "").length), 6);
    ws.getColumn(i + 1).width = Math.min(34, longest + 2);   // compact columns
  });
  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

export async function exportStatutoryPdf(spec, filename) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  // spec.pdfWidths (mm per column): a compact table of exactly that width, centred on the page. Without it the table fills the page as before.
  const fixedW = spec.pdfWidths ? spec.pdfWidths.reduce((a, b) => a + b, 0) : 0;
  const left = fixedW ? (pageW - fixedW) / 2 : 15, right = fixedW ? left : 10;   // wide left margin for the file holes
  const cx = (left + pageW - right) / 2;
  const compact = !!fixedW;
  let y = 14;
  spec.headLines.forEach((line, i) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(compact ? (i === 0 ? 12 : 9) : (i === 0 ? 14 : 11));
    doc.text(String(line), cx, y, { align: "center" });
    y += compact ? (i === 0 ? 5 : 4) : (i === 0 ? 6 : 5);
  });
  autoTable(doc, {
    startY: y + 1,
    head: [spec.columns.map((c) => c.header)],
    body: spec.rows.map((r) => spec.columns.map((c) => show(c.value(r)))),
    foot: [spec.totals.map(show)],
    showFoot: "lastPage",
    theme: "plain",
    margin: { left, right, bottom: 10 },
    styles: { font: "helvetica", fontSize: 7, cellPadding: compact ? 0.5 : 0.7, textColor: [0, 0, 0] },
    headStyles: { fontStyle: "bold", lineWidth: { top: 0.3, bottom: 0.3 }, lineColor: [0, 0, 0] },
    footStyles: { fontStyle: "bold", lineWidth: { top: 0.3, bottom: 0.3 }, lineColor: [0, 0, 0] },
    tableWidth: fixedW || "auto",
    columnStyles: Object.fromEntries(spec.columns.map((c, i) => [i, { halign: c.align === "left" ? "left" : "right", ...(fixedW ? { cellWidth: spec.pdfWidths[i] } : {}) }])),
    didParseCell: (d) => {
      if (d.section === "head") d.cell.styles.halign = spec.columns[d.column.index].align === "left" ? "left" : "right";   // heading sits over its values (text left, numbers right)
      else if (d.section === "foot" && spec.columns[d.column.index].align !== "left") d.cell.styles.halign = "right";
    },
  });
  // lines under the totals (A/c No. ... / Company Contribution ... / Total), on the same column widths as the table above
  const widths = doc.lastAutoTable.columns.map((c) => c.width);
  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 4,
    body: spec.blocks.map((b) => b.cells.map(show)),
    theme: "plain",
    margin: { left, right, bottom: 10 },
    styles: { font: "helvetica", fontSize: 7, cellPadding: compact ? 0.5 : 0.7, textColor: [0, 0, 0], overflow: "visible" },
    columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w, halign: i < 2 ? "left" : "right" }])),
    didParseCell: (d) => { if (spec.blocks[d.row.index]?.bold) d.cell.styles.fontStyle = "bold"; },
  });
  let sy = doc.lastAutoTable.finalY + 14;
  if (sy > pageH - 12) { doc.addPage(); sy = 25; }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(PDF_SIGNATURES.left, left, sy);
  doc.text(PDF_SIGNATURES.center, cx, sy, { align: "center" });
  doc.text(PDF_SIGNATURES.right, pageW - right, sy, { align: "right" });
  doc.save(filename);
}
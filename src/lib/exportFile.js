// lib/exportFile.js — Excel (.xlsx) and PDF exports for the Salaries reports.
// Both libraries are loaded only when a button is pressed, so the page stays light.
//
//   columns: [{ header, value: (row) => cell }]     rows: array of row objects
//   The heading above the table comes from lib/exportFormat.js.

import { headingLines, companyHeading, form25Heading, FORM25_ABBREVIATIONS, PDF_SIGNATURES, TOTAL_HEADERS, PDF_SKIP_HEADERS } from "./exportFormat";

const num = (v) => (typeof v === "number" && isFinite(v) ? v : Number(v));

// ["Total", "", 1200, ...] -- "Total" label in the first text column, sums under TOTAL_HEADERS
export function totalsRow(columns, rows, showCount = true, extraTotals = [], label = "Total") {
  return columns.map((c, i) => {
    if (TOTAL_HEADERS.has(c.header) || extraTotals.includes(c.header)) {
      const sum = rows.reduce((t, r) => t + (isNaN(num(c.value(r))) ? 0 : num(c.value(r))), 0);
      return Math.round(sum * 100) / 100;
    }
    return i === 1 ? (showCount ? `${label} (${rows.length})` : label) : "";
  });
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// "Paysheet salary" and "Total deductions" are printed on two lines so those columns stay narrow
const TWO_LINE_HEADERS = { "Paysheet salary": "Paysheet\nsalary", "Total deductions": "Total\ndeductions" };
const headerText = (h) => TWO_LINE_HEADERS[h] || h;

// ---------- Excel ----------
export async function makeXlsx({ title, monthText, group, unit, columns, rows, totalHeaders = [], form25 = false, plain = false, yellowColumns = [] }) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Report");

  // Company letterhead (SIEC / ST), centred across the table width
  const company = form25 ? null : companyHeading(group, unit);
  if (form25) {
    const f = form25Heading(group, unit, monthText);
    const n = Math.max(2, columns.length), split = Math.ceil(n * 0.6);
    const centre = (text, font) => {
      const r = ws.addRow([text]); r.font = font;
      ws.mergeCells(r.number, 1, r.number, n); r.alignment = { horizontal: "center" };
    };
    centre("FORM NO. 25", { bold: true, size: 14 });
    centre("[Prescribed under Rule 103]", { size: 11 });
    ws.addRow([]);
    centre("Muster Roll", { bold: true, size: 14 });
    ws.addRow([]);
    const pair = (l, r2) => {
      const r = ws.addRow([l]); r.font = { bold: true, size: 11 };
      ws.getCell(r.number, split + 1).value = r2;
      ws.mergeCells(r.number, 1, r.number, split); ws.mergeCells(r.number, split + 1, r.number, n);
      ws.getCell(r.number, 1).alignment = { horizontal: "left" }; ws.getCell(r.number, split + 1).alignment = { horizontal: "right" };
    };
    pair(`Name of factory : ${f.factory}`, `Place: ${f.place}`);
    pair(`District: ${f.district}`, `Month: ${f.monthText || ""}`);
    ws.addRow([]);
  }
  if (company) {
    [company.name, ...company.address].forEach((line, i) => {
      const r = ws.addRow([line]);
      r.font = i === 0 ? { bold: true, size: 15 } : { size: 11 };
      ws.mergeCells(r.number, 1, r.number, Math.max(1, columns.length));
      r.alignment = { horizontal: "center" };
    });
    ws.addRow([]);
  }

  if (!form25) {
    headingLines({ title, monthText, group, unit }).forEach((line) => {
      const r = ws.addRow([line]);
      r.font = { bold: true, size: 13 };
    });
    ws.addRow([]);
  }

  const head = ws.addRow(columns.map((c) => headerText(c.header)));
  head.font = { bold: true };
  head.alignment = { wrapText: true, vertical: "middle" };
  head.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEEA" } }; });

  rows.forEach((r) => ws.addRow(columns.map((c) => c.value(r))));
  // yellowColumns: 1-based column numbers filled yellow, heading included (Sundays in the attendance sheet)
  yellowColumns.forEach((col) => {
    for (let n = head.number; n <= head.number + rows.length; n += 1) {
      ws.getCell(n, col).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEB3B" } };
    }
  });
  if (!form25 && !plain) ws.addRow(totalsRow(columns, rows, true, totalHeaders)).font = { bold: true };   // Form 25 has no Total row

  if (form25) {
    ws.addRow([]); ws.addRow([]);
    ws.addRow(["Abbreviations:"]);
    const r = ws.addRow([FORM25_ABBREVIATIONS]);
    ws.mergeCells(r.number, 1, r.number, Math.max(2, columns.length));
    r.alignment = { wrapText: true, vertical: "top", horizontal: "left" }; r.height = 32;
  }

  columns.forEach((c, i) => {
    const longest = Math.max(...headerText(c.header).split("\n").map((l) => l.length), ...rows.map((r) => String(c.value(r) ?? "").length));
    ws.getColumn(i + 1).width = Math.min(40, Math.max(8, longest + 2));
  });
  return wb.xlsx.writeBuffer();
}

export async function exportXlsx(opts, filename) {
  const buf = await makeXlsx(opts);
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

// ---------- PDF (ruled table, Prepared by / Checked by / Authority right under the table) ----------
// orientation: "landscape" (default) or "portrait".
// Space is left for filing on every page: the table is moved to the right (wide left margin)
// and moved down (empty space at the top of every page).
export const PDF_LEFT_SPACE_MM = 25;   // empty space on the left  -> table starts further right
export const PDF_TOP_SPACE_MM = 25;    // empty space at the top   -> on the first page AND on every following page
// compact: true -> smaller text, tight cell padding and a table only as wide as its content (used for WAGES-ABS, which has many columns)
export async function makePdf({ title, monthText, group, unit, columns, rows, orientation = "landscape", compact = false, columnWidths = null, totalHeaders = [], form25 = false, plain = false, pageSize = "a4", centered = false, evenGaps = false, centerHeaders = [] }) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const cols = plain ? columns : columns.filter((c) => !PDF_SKIP_HEADERS.has(c.header));   // plain lists keep every column
  const portrait = orientation === "portrait";
  const doc = new jsPDF({ orientation: portrait ? "portrait" : "landscape", unit: "mm", format: pageSize });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  // centered: true -> same space on the left and right, headings centred, page numbers (employee list)
  const margin = centered ? 18 : 10;                   // right / bottom margin
  const left = centered ? margin : PDF_LEFT_SPACE_MM;  // otherwise the table is moved to the right (filing space)
  const topSpace = form25 ? 15 : PDF_TOP_SPACE_MM;   // Form 25 needs the room, so it uses less space on top
  const topStart = topSpace;  // space left on top

  let y = topStart;
  // Company letterhead (SIEC / ST), centred over the table
  const company = form25 ? null : companyHeading(group, unit);
  // Form 25 heading: space is reserved here, it is drawn after the table (so it lines up with the table's real width)
  const f25 = form25 ? form25Heading(group, unit, monthText) : null;
  const f25Top = y;
  if (form25) y += 32;
  if (company) {
    const cx = (left + pageW - margin) / 2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(company.name, cx, y, { align: "center" });
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    company.address.forEach((line) => { doc.text(line, cx, y, { align: "center" }); y += 4.2; });
    y += 4;
  }
  if (!form25) headingLines({ title, monthText, group, unit }).forEach((line, i) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(i === 0 ? 14 : 11);
    if (centered) doc.text(String(line), (left + pageW - margin) / 2, y, { align: "center" });
    else doc.text(String(line), left, y);
    y += i === 0 ? 5 : 4.2;
  });

  // numbers shown the Indian way (1,30,000); text left as it is
  const show = (v) => (v === undefined || v === null ? "" : typeof v === "number" ? v.toLocaleString("en-IN") : String(v));
  const textHeaders = new Set(["Name", "S.No", "Bank Name", "Account number", "IFSC"]);
  const body = rows.map((r) => cols.map((c) => show(c.value(r))));

  // evenGaps: true -> each column is as wide as its longest entry, and the spare page width is shared
  // equally, so the gap is the same in every column (employee list)
  const fontSize = compact ? 7.2 : 8.5;
  let evenWidths = null;
  if (evenGaps) {
    const SIDE = 2;   // space between the text and the column lines, on each side (mm)
    const widest = (text, style) => {
      doc.setFont("helvetica", style);
      doc.setFontSize(fontSize);
      return Math.max(...String(text).split("\n").map((line) => doc.getTextWidth(line)));
    };
    const natural = cols.map((c, i) => Math.max(widest(headerText(c.header), "bold"), ...body.map((r) => widest(r[i], "normal"))) + SIDE * 2);
    const extra = (pageW - left - margin - natural.reduce((sum, w) => sum + w, 0)) / cols.length;
    // very long entries (no spare width) -> leave it to the table to wrap them
    if (extra >= 0) evenWidths = natural.map((w) => Math.floor((w + extra) * 100) / 100);
  }

  autoTable(doc, {
    startY: y - 1,
    head: [cols.map((c) => headerText(c.header))],
    body,
    ...(form25 || plain ? {} : { foot: [totalsRow(cols, rows, false, totalHeaders).map(show)], showFoot: "lastPage" }),   // PDF: just "Total", no employee count (Form 25 has none)
    theme: "grid",
    tableWidth: evenWidths || (!plain && (compact || columnWidths)) ? "wrap" : "auto",
    margin: { left, right: margin, top: topSpace, bottom: 10 },   // top: space on pages after the first
    styles: { font: "helvetica", fontSize, cellPadding: compact ? { top: 1, bottom: 1, left: 1.2, right: 1.2 } : evenGaps ? { top: 1.2, bottom: 1.2, left: 2, right: 2 } : 1, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], overflow: "linebreak" },
    headStyles: { fillColor: [232, 238, 234], textColor: [0, 0, 0], fontStyle: "bold", halign: "center", valign: "middle" },
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold" },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, {
      halign: centerHeaders.includes(c.header) ? "center" : textHeaders.has(c.header) || c.align === "left" ? "left" : "right",
      ...(evenWidths ? { cellWidth: evenWidths[i] } : columnWidths?.[c.header] ? { cellWidth: columnWidths[c.header] } : {}),
    }])),
    didParseCell: (d) => {
      // day columns (1 - 31) are narrow: almost no side padding, so "HCL" / "HEL" stay on one line
      if (/^\d{1,2}$/.test(cols[d.column.index].header)) {
        d.cell.styles.cellPadding = { top: 1, bottom: 1, left: 0.2, right: 0.2 };
        d.cell.styles.halign = "center";
      }
      if (d.section === "head") d.cell.styles.halign = "center";   // heading row: text centred
      else if (d.section === "foot" && !textHeaders.has(cols[d.column.index].header)) d.cell.styles.halign = "right";
    },
  });

  if (centered) {
    const pages = doc.getNumberOfPages();
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    for (let p = 1; p <= pages; p += 1) {
      doc.setPage(p);
      doc.text(`Page ${p} of ${pages}`, pageW / 2, pageH - 5, { align: "center" });
    }
  }
  if (plain) return doc;   // plain lists (employee list): no Total row, no signature lines

  // Prepared by (left) · Checked by (centre) · Authority (right), directly under the table.
  // They line up with the table's real left and right edges (also when the table is "wrap" / compact).
  const tbl = doc.lastAutoTable;
  const tableLeft = left;
  const tableRight = left + Math.max(90, tbl.columns.reduce((sum, c) => sum + c.width, 0));
  if (f25) {
    // centred over the table; factory / district on the table's left edge; place / month on its right edge
    const last = doc.getNumberOfPages(), cx = (tableLeft + tableRight) / 2;
    let fy = f25Top;
    doc.setPage(1);
    doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    doc.text("FORM NO. 25", cx, fy, { align: "center" }); fy += 5;
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.text("[Prescribed under Rule 103]", cx, fy, { align: "center" }); fy += 8;
    doc.setFont("helvetica", "bold"); doc.setFontSize(13);
    doc.text("Muster Roll", cx, fy, { align: "center" }); fy += 8;
    doc.setFontSize(10);
    doc.text(`Name of factory : ${f25.factory}`, tableLeft, fy);
    doc.text(`Place: ${f25.place}`, tableRight, fy, { align: "right" }); fy += 5;
    doc.text(`District: ${f25.district}`, tableLeft, fy);
    doc.text(`Month: ${f25.monthText || ""}`, tableRight, fy, { align: "right" });
    doc.setPage(last);
  }   // at least 90 mm so the 3 labels never overlap
  // Form 25: signatures + abbreviations should stay on the same page as the end of the table.
  // Try the roomy layout first, then tighter gaps / smaller text, and only go to a new page if nothing fits.
  const F25_LAYOUTS = [
    { gap: 26, gap2: 12, fs: 9.5, lh: 4.5 },
    { gap: 18, gap2: 9,  fs: 9,   lh: 4.1 },
    { gap: 12, gap2: 7,  fs: 8.5, lh: 3.8 },
    { gap: 8,  gap2: 6,  fs: 8,   lh: 3.5 },
    { gap: 6,  gap2: 5,  fs: 7.5, lh: 3.2 },
  ];
  const bottomLimit = pageH - 8;   // baseline of the last abbreviations line must stay above this
  let layout = null, abbrLines = [];
  if (form25) {
    for (const L of F25_LAYOUTS) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(L.fs);
      const lines = ["Abbreviations:", ...doc.splitTextToSize(FORM25_ABBREVIATIONS, tableRight - tableLeft)];
      const bottom = tbl.finalY + L.gap + L.gap2 + (lines.length - 1) * L.lh;
      if (bottom <= bottomLimit) { layout = L; abbrLines = lines; break; }
    }
  }
  let sy = tbl.finalY + (form25 ? (layout ? layout.gap : 26) : 14);   // Form 25: extra gap between the table and Prepared by / Checked by / Authority
  if (sy > pageH - 12) { doc.addPage(); sy = topSpace + 5; }   // no room left -> next page, still below the top space
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(PDF_SIGNATURES.left, tableLeft, sy);
  doc.text(PDF_SIGNATURES.center, (tableLeft + tableRight) / 2, sy, { align: "center" });
  doc.text(PDF_SIGNATURES.right, tableRight, sy, { align: "right" });
  if (form25) {
    // Abbreviations at the bottom of the page
    const L = layout || F25_LAYOUTS[0];
    doc.setFontSize(L.fs);
    const lines = layout ? abbrLines : ["Abbreviations:", ...doc.splitTextToSize(FORM25_ABBREVIATIONS, tableRight - tableLeft)];
    let ay = sy + L.gap2;
    if (!layout && ay + (lines.length - 1) * L.lh > bottomLimit) { doc.addPage(); ay = topSpace + 5; }   // last resort, only if even the tightest layout cannot fit
    lines.forEach((l) => { doc.text(l, tableLeft, ay); ay += L.lh; });
  }
  return doc;
}

export async function exportPdf(opts, filename) {
  const doc = await makePdf(opts);
  doc.save(filename);
}

// ---------- Several tables in one file (Salaries -> All employees) ----------
//   sections: [{ title, columns, rows, totalHeaders }]
export async function makeSectionsXlsx({ monthText, sections }) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("All employees");
  const widths = [];
  [companyHeading("All").name, monthText].forEach((line) => { ws.addRow([line]).font = { bold: true, size: 13 }; });

  sections.forEach(({ title, columns, rows, totalHeaders = [], summary = false }) => {
    ws.addRow([]);
    ws.addRow([title]).font = { bold: true, size: 12 };
    const head = ws.addRow(columns.map((c) => headerText(c.header)));
    head.font = { bold: true };
    head.alignment = { wrapText: true, vertical: "middle" };
    head.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEEA" } }; });
    rows.forEach((r) => { const row = ws.addRow(columns.map((c) => c.value(r))); if (summary) row.font = { bold: true }; });
    if (!summary && rows.length) ws.addRow(totalsRow(columns, rows, true, totalHeaders, "Sub-total")).font = { bold: true };
    columns.forEach((c, i) => {
      const longest = Math.max(...headerText(c.header).split("\n").map((l) => l.length), ...rows.map((r) => String(c.value(r) ?? "").length));
      widths[i] = Math.min(40, Math.max(widths[i] || 8, longest + 2));
    });
  });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return wb.xlsx.writeBuffer();
}

export async function makeSectionsPdf({ monthText, sections }) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const left = PDF_LEFT_SPACE_MM, right = 10, top = PDF_TOP_SPACE_MM;
  const show = (v) => (v === undefined || v === null ? "" : typeof v === "number" ? v.toLocaleString("en-IN") : String(v));

  doc.setFont("helvetica", "bold"); doc.setFontSize(14);
  doc.text(companyHeading("All").name, (left + pageW - right) / 2, top, { align: "center" });
  doc.setFontSize(11);
  doc.text(monthText, (left + pageW - right) / 2, top + 6, { align: "center" });
  let y = top + 14;

  sections.forEach(({ title, columns, rows, totalHeaders = [], summary = false }) => {
    const cols = columns.filter((c) => !PDF_SKIP_HEADERS.has(c.header));
    if (y > pageH - 40) { doc.addPage(); y = top; }   // keep the title with the start of its table
    doc.setFont("helvetica", "bold"); doc.setFontSize(11);
    doc.text(title, left, y);
    autoTable(doc, {
      startY: y + 2,
      head: [cols.map((c) => headerText(c.header))],
      body: rows.length ? rows.map((r) => cols.map((c) => show(c.value(r)))) : [[{ content: "No employees", colSpan: cols.length }]],
      ...(rows.length && !summary ? { foot: [totalsRow(cols, rows, false, totalHeaders, "Sub-total").map(show)], showFoot: "lastPage" } : {}),
      theme: "grid",
      margin: { left, right, top, bottom: 10 },
      styles: { font: "helvetica", fontStyle: summary ? "bold" : "normal", fontSize: 7.2, cellPadding: 1, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], overflow: "linebreak" },
      headStyles: { fillColor: [232, 238, 234], textColor: [0, 0, 0], fontStyle: "bold", halign: "center", valign: "middle" },
      footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold" },
      columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: ["Name", "S.No", "Particulars"].includes(c.header) ? "left" : "right", ...(c.header === "S.No" || c.header === "" ? { cellWidth: 10 } : c.header === "Name" || c.header === "Particulars" ? { cellWidth: 40 } : {}) }])),
      // Sub-total figures sit on the right, under their columns
      didParseCell: (d) => { if (d.section === "foot" && d.column.index > 1) d.cell.styles.halign = "right"; },
    });
    y = doc.lastAutoTable.finalY + 10;
  });

  let sy = y + 4;
  if (sy > pageH - 12) { doc.addPage(); sy = top + 5; }
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  doc.text(PDF_SIGNATURES.left, left, sy);
  doc.text(PDF_SIGNATURES.center, (left + pageW - right) / 2, sy, { align: "center" });
  doc.text(PDF_SIGNATURES.right, pageW - right, sy, { align: "right" });
  return doc;
}

export async function exportSectionsXlsx(opts, filename) {
  const buf = await makeSectionsXlsx(opts);
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

export async function exportSectionsPdf(opts, filename) {
  (await makeSectionsPdf(opts)).save(filename);
}

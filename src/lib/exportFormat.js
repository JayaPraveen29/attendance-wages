// lib/exportFormat.js
//
// The heading that goes at the TOP of every Excel / PDF export.
// Change this one function when the final heading format is decided.
//
//   title     e.g. "Actual salary report"
//   monthText e.g. "November 2026"
//   group, unit  what is chosen in the Group / Unit dropdowns ("All" when none)
//
// Return one string per heading line (they are printed above the table).
export function headingLines({ title, monthText, group, unit }) {
  return [title, monthText].filter(Boolean); // an empty title leaves just the month line
}

// Company heading printed at the very top of the salary reports and on payslips.
// The first address line starts with the unit, taken from the Unit dropdown / the employee's Unit
// ("Unit 1" -> "Unit-1", "Unit 2" -> "Unit-2"). With no unit chosen that prefix is left out.
// Reports show it only when the Group is SIEC or ST (nothing for "All" or any other group).
export const COMPANY_HEADINGS = {
  SIEC: {
    name: "SIEC India Private Limited",
    line1: "RS No.: 512-513, NH-30",
    address: ["A Konduru – 521 226, A Konduru Mandal", "NTR Dist., Andhra Pradesh"],
  },
  ST: {
    name: "Standard Industrial Engineering Company",
    line1: "RS No.: 311/1, NH-30",
    address: ["Krishnaraopalem – 521 226", "A Konduru Mandal, NTR Dist., Andhra Pradesh"],
  },
};
const unitPrefix = (unit) => {
  const n = String(unit || "").match(/\d+/);
  return n ? `Unit-${n[0]}, ` : "";
};
// Heading printed above the table:
//   no Group chosen ("All")  -> just "SIEC GROUP"
//   Group SIEC or ST         -> the full company letterhead (name + address; first address line starts with the chosen Unit)
//   any other Group          -> nothing
// -> { name, address: [...] } or null
export const companyHeading = (group, unit) => {
  const g = String(group || "").trim().toUpperCase();
  if (!g || g === "ALL") return { name: "SIEC GROUP", address: [] };
  const c = COMPANY_HEADINGS[g];
  return c ? { name: c.name, address: [unitPrefix(unit) + c.line1, ...c.address] } : null;
};

// Words under the table in the PDF: left, centre, right.
export const PDF_SIGNATURES = { left: "Prepared by", center: "Checked by", right: "Authority" };

// Columns that get a total in the "Total" row.
export const TOTAL_HEADERS = new Set([
  "Salary", "Days Amt", "OT HRS", "OT AMT", "Total", "ADV", "EPF", "ESI", "PT", "Bank", "Amt (Cash)",
  "Paysheet salary", "Salary payable", "Total deductions", "Bank transfer", "Amount", "Cash",
  "OT", "D.Amt", "OT Amt", "Income", "TDS",
]);

// Columns left out of the PDF (they stay in the Excel file).
export const PDF_SKIP_HEADERS = new Set(["Bank Name", "Account number", "IFSC"]);
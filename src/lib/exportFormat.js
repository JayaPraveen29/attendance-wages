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
// The first address line starts with the unit only for Unit 2 ("Unit 2" -> "Unit-2"); Unit 1 and no unit chosen have no prefix.
// Reports show it only when the Group is SIEC or ST (nothing for "All" or any other group).
export const COMPANY_HEADINGS = {
  SIEC: {
    name: "SIEC India Private Limited",
    line1: "RS No.: 512-513, NH-30",
    address: ["A Konduru – 521 226, A Konduru Mandal", "NTR Dist., Andhra Pradesh"],
    // Unit 1 is at a different address (Vijayawada); Unit 2 / no unit keeps the address above
    unit1: ["32-9-7, MadhuGardens,", "Mogalrajpuram, Vijayawada – 520 010"],
  },
  ST: {
    name: "Standard Industrial Engineering Company",
    line1: "RS No.: 311/1, NH-30",
    address: ["Krishnaraopalem – 521 226", "A Konduru Mandal, NTR Dist., Andhra Pradesh"],
    unit1: ["32-9-6A, MadhuGardens,", "Mohalrajpuram, Vijayawada – 520 010"],
  },
};
const unitPrefix = (unit) => {
  const n = String(unit || "").match(/\d+/);
  return n ? `Unit-${n[0]}, ` : "";
};
// Heading printed above the table:
//   no Group chosen ("All")  -> just "SIEC GROUP"
//   Group SIEC or ST         -> the full company letterhead (name + address; first address line starts with "Unit-2" for Unit 2 only)
//                               Unit 1 has its own address (Vijayawada); Unit 2 / no unit chosen keeps the Konduru address
//   any other Group          -> nothing
// -> { name, address: [...] } or null
export const companyHeading = (group, unit) => {
  const g = String(group || "").trim().toUpperCase();
  if (!g || g === "ALL") return { name: "SIEC GROUP", address: [] };
  const c = COMPANY_HEADINGS[g];
  if (!c) return null;
  // Unit 1 -> its own Vijayawada address; Unit 2 (or no unit chosen) -> the usual address
  if (/\d+/.test(String(unit || "")) && String(unit).match(/\d+/)[0] === "1") return { name: c.name, address: [...c.unit1] };
  return { name: c.name, address: [unitPrefix(unit) + c.line1, ...c.address] };
};

// Form No. 25 (Muster Roll) heading — used ONLY by the Paysheet attendance export.
//   Name of factory = company name + " , Unit-N" (when a unit is chosen)
//   Place / District are picked from the company address: Unit 1 -> Vijayawada, otherwise the Konduru / Krishnaraopalem site.
const FORM25_PLACE = {
  SIEC: { place: "A Konduru", district: "NTR" },
  ST: { place: "Krishnaraopalem", district: "NTR" },
};
// Abbreviations printed at the bottom of the Form 25 page
export const FORM25_ABBREVIATIONS =
  "S - Sunday, P - Present, A - Absent, H - Half Day Present, HL - Half Day Leave, LS - Leave Sanctioned, CL - Casual Leave, EL - Earned Leave, HCL - Half Day + CL, HEL - Half Day + EL, L - Leave, HD - Holiday, LP - Loss of Pay";
export function form25Heading(group, unit, monthText) {
  const g = String(group || "").trim().toUpperCase();
  const c = COMPANY_HEADINGS[g];
  const n = (String(unit || "").match(/\d+/) || [""])[0];
  if (!c) return { factory: "SIEC GROUP", place: "", district: "", monthText };
  const unit1 = n === "1";
  return {
    factory: n ? `${c.name}, Unit-${n}` : c.name,
    place: unit1 ? "Vijayawada" : FORM25_PLACE[g].place,
    district: FORM25_PLACE[g].district,
    monthText,
  };
}

// Words under the table in the PDF: left, centre, right.
export const PDF_SIGNATURES = { left: "Prepared by", center: "Checked by", right: "Authority" };

// Columns that get a total in the "Total" row.
export const TOTAL_HEADERS = new Set([
  "Salary", "Days Amt", "OT HRS", "OT AMT", "Total", "ADV", "EPF", "ESI", "PT", "Bank", "Amt (Cash)",
  "Paysheet salary", "Salary payable", "Total deductions", "Bank transfer", "Amount", "Cash",
  "OT", "D.Amt", "OT Amt", "Income", "TDS", "Others",
]);

// Columns left out of the PDF (they stay in the Excel file).
export const PDF_SKIP_HEADERS = new Set(["Bank Name", "Account number", "IFSC"]);
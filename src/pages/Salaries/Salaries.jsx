// pages/Salaries/Salaries.jsx
// Monthly payroll sheet. Attendance (from the Attendance page) drives paid days;
// Advance, EPF and ESI are editable per row. The days box has a Save button; the figures always follow live data.
import { useEffect, useMemo, useState } from "react";
import { listenEmployees, isSeparateEmp, SEPARATE_GROUPS, CASUALS_GROUP, groupOf, isCasualEmp } from "../../lib/employees";
import { listenAttendanceDetails, countsByEmployee } from "../../lib/attendance";
import {
  dayScopeKey,
  PAY_DIVISOR, OT_HOURS_PER_DAY, computeRow, sumRows, reportDaysFor, monthlyDivisorFor,
  listenPayrollMonth, listenEntries, saveEntry, savePayrollMonth,
} from "../../lib/payroll";
import { thisMonth, datesOfMonth, daysInMonth, monthLabel } from "../../lib/dates";
import { addTotals } from "../../lib/sectionTotals";
import { exportXlsx, exportPdf, exportSectionsXlsx, exportSectionsPdf, totalsRow } from "../../lib/exportFile";
import { companyHeading } from "../../lib/exportFormat";
import DaysCell from "../../components/DaysCell";
import { NO_FILTER, matchesFilter } from "../../components/StaffFilters";
import "./Salaries.css";

// cells that can be typed over by hand; empty = automatic
const OVERRIDE_KEYS = ["epf", "esi"];

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const inr = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// Present shown on the sheet = full days + half of each half day (e.g. 20 + 2 half days = 21)
const presentDays = (r) => r.present + 0.5 * r.halfDay + 0.5 * (r.hdLeave || 0) + 0.5 * (r.medical || 0);
// Actual report: LP = days box (defaults to calendar days in the month) - P - L
const lpDays = (r, days) => Math.max(0, (r.monthDays ?? days) - presentDays(r) - r.leave);
// Paysheet report: P = the paysheet-calculated days (the "Days" value), L = 0,
// LP = the "Working days" box - P - L
const paysheetP = (r) => r.bankDays ?? 0;
const paysheetLp = (r, wd) => Math.max(0, (r.wdDays ?? wd) - paysheetP(r));
// Admin / Field paysheets: P = days present (attendance), LS = leave sanctioned, LP = working days - P - LS
// (an "H.d leave sanctioned" day is 0.5 in P and 0.5 in LS, so nothing lands in LP; r.leave already includes that 0.5)
const staffLp = (r, wd) => Math.max(0, (r.wdDays ?? wd) - presentDays(r) - r.leave);
// Admin / Field paysheet columns: P (LS counted as present) | CL | EL | LP.  r.ls holds LS + CL + EL, so plain LS = r.ls - CL - EL.
// P + CL + EL + LP = working days (LP is the same figure as before).
const staffP = (r) => presentDays(r) + Math.max(0, (r.ls ?? r.leave) - (r.cl || 0) - (r.el || 0));
// Paysheet report: total deductions = the EPF + ESI + PT columns shown on that sheet
// Field paysheet: the ADV typed on that sheet is a deduction too (r.advInDeductions is set only on those rows)
const paysheetDeductions = (r) => (Number(r.epf) || 0) + (Number(r.esi) || 0) + (Number(r.pt) || 0) + (r.advInDeductions ? Number(r.advance) || 0 : 0);

// Sort by name
const byName = (a, b) =>
  String(a.name ?? "").localeCompare(String(b.name ?? ""));

const CSV_COLUMNS = (days) => [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "P", value: (r) => presentDays(r) },
  { header: "L", value: (r) => r.leave },
  { header: "LP", value: (r) => lpDays(r, days) },
  { header: "Salary", value: (r) => r.gross },
  { header: "Days Amt", value: (r) => r.earned },
  { header: "OT HRS", value: (r) => r.otHours },
  { header: "OT AMT", value: (r) => r.otAmt },
  { header: "Total", value: (r) => r.totalEarnings },
  { header: "ADV", value: (r) => r.advance },
  { header: "EPF", value: (r) => r.epf },
  { header: "ESI", value: (r) => r.esi },
  { header: "PT", value: (r) => r.pt },
  { header: "Bank", value: (r) => r.bank ?? r.net },
  { header: "Amt (Cash)", value: (r) => r.cash ?? 0 },
  { header: "Bank Name", value: (r) => r.bankName },
  { header: "Account number", value: (r) => r.accountNumber },
  { header: "IFSC", value: (r) => r.ifsc },
];

// WAGES-ABS: one sheet with the Actual and the Paysheet figures side by side
// (Actual: P L LP Salary Days Amt OT HRS OT AMT Total | Paysheet: Salary, Days, Days, Amount | Deductions | Payment: Bank, Cash)
//   Days        = Total / (Paysheet salary / working days) rounded DOWN to 0.5 (the bank days; the decimal "Days" column was removed)
//   Amount      = Paysheet per day x bank days (= Salary payable)           Total deductions = EPF + ESI + PT
const ABS_CSV_COLUMNS = (days, wd) => [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "P", value: (r) => presentDays(r) },
  { header: "L", value: (r) => r.leave },
  { header: "LP", value: (r) => lpDays(r, days) },
  { header: "Salary", value: (r) => r.gross },
  { header: "Days Amt", value: (r) => r.earned },
  { header: "OT HRS", value: (r) => r.otHours },
  { header: "OT AMT", value: (r) => r.otAmt },
  { header: "Total", value: (r) => r.totalEarnings },
  { header: "Paysheet salary", value: (r) => r.paysheetSalary },
  // the first "Days" (exact) column is left out of the PDF and Excel; it stays on the website only (shown there as "Days")
  { header: "Days", value: (r) => r.bankDays ?? 0 },
  { header: "Amount", value: (r) => r.bankGross ?? 0 },
  { header: "ADV", value: (r) => r.advance },
  { header: "EPF", value: (r) => r.epf },
  { header: "ESI", value: (r) => r.esi },
  { header: "PT", value: (r) => r.pt },
  { header: "Total deductions", value: (r) => paysheetDeductions(r) },
  { header: "Bank", value: (r) => r.bank ?? r.net },
  { header: "Cash", value: (r) => r.cash ?? 0 },
  { header: "Bank Name", value: (r) => r.bankName },
  { header: "Account number", value: (r) => r.accountNumber },
  { header: "IFSC", value: (r) => r.ifsc },
];

// Extra paysheet reports that work exactly like the Paysheet salary report, for another staff category
const STAFF_REPORTS = {
  adminPaysheet: { category: "Admin Staff", title: "Admin salary paysheet", file: "admin-paysheet" },
  fieldPaysheet: { category: "Field Staff", title: "Field salary paysheet", file: "field-paysheet" },
};

// Report dropdown values for the Giri / Bihar paysheets (same table as Casuals)
const SEPARATE_REPORTS = Object.fromEntries(SEPARATE_GROUPS.map((g) => [`sep:${g}`, g]));

// "Category" dropdown (this is the old Report dropdown). All options are kept in alphabetical order.
const CATEGORY_OPTIONS = [
  { value: "abs", label: "Wages - Combined" },
  { value: "actual", label: "Wages - Actual" },
  { value: "paysheet", label: "Wages - Paysheet" },
  { value: "adminPaysheet", label: "Admin Staff - Paysheet" },
  { value: "fieldPaysheet", label: "Field Staff - Paysheet" },
  { value: "directors", label: "Directors - Paysheet" },
  { value: "casuals", label: "Casuals - Paysheet" },
  ...SEPARATE_GROUPS.map((g) => ({ value: `sep:${g}`, label: `${g} - Paysheet` })),
  { value: "all", label: "All employees" },
].sort((a, b) => a.label.localeCompare(b.label));

// Group and Unit dropdowns (the Category dropdown has been removed from this page)
const uniqSorted = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

// Casuals paysheet: S.No, Name, Rate, Days, OT, D.Amt, OT Amt, Total
const CASUAL_CSV_COLUMNS = [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "Rate", value: (r) => r.rate },
  { header: "Days", value: (r) => r.days },
  { header: "OT", value: (r) => r.ot },
  { header: "D.Amt", value: (r) => r.dAmt },
  { header: "OT Amt", value: (r) => r.otAmt },
  { header: "Total", value: (r) => r.total },
];

// Himagiri: a fixed last line of the Giri paysheet only (no Rate / Days / OT, just a Total).
//   Himagiri = (total of the Days column of all Giri people) / Working days of the sheet x 1000, rounded to the rupee
// Giri paysheet PDF: column widths in mm (the table is no longer stretched over the full page width)
const GIRI_PDF_WIDTHS = { "S.No": 12, Name: 38, Rate: 19, Days: 15, OT: 15, "D.Amt": 19, "OT Amt": 18, Total: 20 };
const HIMAGIRI_NAME = "Himagiri";
const HIMAGIRI_PER_DAY = 1000;

// "All employees" report: these tables, in this order.
const sameGroup = (e, g) => String(e.group || "").trim().toUpperCase() === g.toUpperCase();
const inUnit = (e, n) => String(e.unit || "").match(/\d+/)?.[0] === String(n);
const unitSections = (g) => [
  { title: `${g} Unit 1 Admin Staff`, unit: `${g} Unit 1`, report: "adminPaysheet", match: (e) => sameGroup(e, g) && inUnit(e, 1) },
  { title: `${g} Unit 2 Field Staff`, unit: `${g} Unit 2`, report: "fieldPaysheet", match: (e) => sameGroup(e, g) && inUnit(e, 2) },
  { title: `${g} Unit 2 Workers`, unit: `${g} Unit 2`, report: "paysheet", match: (e) => sameGroup(e, g) && inUnit(e, 2) },
];
const ALL_SECTIONS = [
  { title: "SIEC Directors", report: "directors", match: (e) => sameGroup(e, "SIEC") },
  ...unitSections("SIEC"),
  ...unitSections("ST"),
  { title: "IFPL Directors", report: "directors", match: (e) => sameGroup(e, "IFPL") },
  { title: "IFPL Field Staff Paysheet", report: "fieldPaysheet", match: (e) => sameGroup(e, "IFPL") },
  { title: "Bihar", report: "sep:Bihar", match: (e) => sameGroup(e, "Bihar") },
  { title: "Casuals", report: "casuals", match: () => true },
  { title: "Wages - Combined", report: "abs", match: () => true },
  { title: "Giri", report: "sep:Giri", match: (e) => sameGroup(e, "Giri") },
  { title: "Kanchan", report: "sep:Kanchan", match: (e) => sameGroup(e, "Kanchan") },
];
// would this employee be looked at by this table? (pay is not considered here)
const inSection = ({ report, match }, e) => {
  if (!match(e)) return false;
  if (SEPARATE_REPORTS[report]) return true;
  if (isSeparateEmp(e)) return false;
  if (report === "directors") return e.category === "Directors";
  if (report === "casuals") return e.category === "Casuals";
  if (report === "adminPaysheet" && e.category === "Workers" && e.workerAdmin === true) return true;
  return e.category === (STAFF_REPORTS[report]?.category || "Workers");
};

// Directors paysheet: S.No, Name, Income, TDS, Others
const DIRECTOR_CSV_COLUMNS = [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "Income", value: (r) => r.income },
  { header: "TDS", value: (r) => r.tds },
  { header: "Others", value: (r) => r.others },
  { header: "Total", value: (r) => r.total },
];

// Admin / Field paysheet: same as the Paysheet report but P / LS / LP come from attendance
// withAdv (Field paysheet only): an ADV column is added before EPF
const STAFF_PAYSHEET_CSV_COLUMNS = (wd, withAdv) => PAYSHEET_CSV_COLUMNS(wd).flatMap((c) =>
  c.header === "P" ? [{ header: "P", value: (r) => staffP(r) }]
    : c.header === "L" ? [{ header: "CL", value: (r) => r.cl || 0 }, { header: "EL", value: (r) => r.el || 0 }]
    : c.header === "LP" ? [{ header: "LP", value: (r) => staffLp(r, wd) }]
    : c.header === "EPF" && withAdv ? [{ header: "ADV", value: (r) => r.advance }, c]
    : [c]);

const PAYSHEET_CSV_COLUMNS = (wd) => [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "P", value: (r) => paysheetP(r) },
  { header: "L", value: () => 0 },
  { header: "LP", value: (r) => paysheetLp(r, wd) },
  { header: "Paysheet salary", value: (r) => r.paysheetSalary },
  { header: "Salary payable", value: (r) => r.bankGross ?? "" },
  { header: "EPF", value: (r) => r.epf },
  { header: "ESI", value: (r) => r.esi },
  { header: "PT", value: (r) => r.pt },
  { header: "Total deductions", value: (r) => paysheetDeductions(r) },
  { header: "Bank transfer", value: (r) => r.bank ?? r.net },
  { header: "Bank Name", value: (r) => r.bankName },
  { header: "Account number", value: (r) => r.accountNumber },
  { header: "IFSC", value: (r) => r.ifsc },
];

export default function Salaries() {
  const [month, setMonth] = useState(thisMonth());
  const [report, setReport] = useState("abs"); // opens on WAGES-ABS. "abs" | "actual" | "paysheet" | "adminPaysheet" | "fieldPaysheet" | "casuals" | "directors"
  const [allEmployees, setAllEmployees] = useState([]);
  const [filters, setFilters] = useState(NO_FILTER); // Group / Unit (category is always "" = the Category dropdown picks the report)
  const [attMap, setAttMap] = useState({});
  const [entries, setEntries] = useState({});
  const [payroll, setPayroll] = useState(null);
  const [drafts, setDrafts] = useState({}); // employeeId -> { hra, advance, pt } while typing
  const [wdDraft, setWdDraft] = useState(null);
  const [adDraft, setAdDraft] = useState(null); // WAGES-ABS: the "Days in month" box (the "Working days" box uses wdDraft)
  const [editCell, setEditCell] = useState(null); // { id, k } of the ADV / EPF / ESI cell unlocked by double-click
  const [notice, setNotice] = useState({ type: "", text: "" });

  const fail = (e) => setNotice({ type: "error", text: e.message });

  useEffect(() => listenEmployees(setAllEmployees, fail), []);
  // Giri / Bihar are listed only in their own paysheet (Report dropdown); every other report leaves them out.
  // Their paysheets ignore the Group / Unit / Category dropdowns.
  const separateGroup = SEPARATE_REPORTS[report] || "";
  const regularEmployees = useMemo(() => allEmployees.filter((e) => !isSeparateEmp(e)), [allEmployees]);
  const employees = useMemo(
    () => (separateGroup
      ? allEmployees.filter((e) => String(e.group || "").trim().toLowerCase() === separateGroup.toLowerCase())
      : regularEmployees.filter((e) => matchesFilter(e, filters))),
    [allEmployees, regularEmployees, filters, separateGroup],
  );
  useEffect(() => {
    if (!month) return undefined;
    setDrafts({}); setWdDraft(null); setAdDraft(null);
    const days = datesOfMonth(month);
    const u1 = listenAttendanceDetails(days[0], days[days.length - 1], setAttMap, fail, { raw: true });
    const u2 = listenEntries(month, setEntries, fail);
    const u3 = listenPayrollMonth(month, setPayroll, fail);
    return () => { u1(); u2(); u3(); };
  }, [month]);

  // a number typed but not saved belongs to the report it was typed on: drop it when the report changes
  useEffect(() => { setWdDraft(null); setAdDraft(null); }, [report, filters.group, filters.unit]);

  const isActual = report === "actual";
  const isAbs = report === "abs"; // WAGES-ABS: both day boxes (Days in month + Working days)
  const isCasuals = report === "casuals" || !!separateGroup; // Giri / Bihar paysheets use exactly the Casuals table
  const isDirectors = report === "directors";
  const isStaffReport = !!STAFF_REPORTS[report]; // Admin / Field paysheet
  const isField = report === "fieldPaysheet";     // Field paysheet also has the ADV column (double-click to edit)
  const separate = isCasuals || isDirectors; // these two reports have their own tables, no days box
  // Day counts: each report has its own, saved on the month's payroll record (rules in lib/payroll.js)
  // Kanchan: Days in month = calendar days. Working days (also the pay divisor) = the same, never above 30 (31 -> 30),
  // unless typed by hand and saved; clearing the box goes back to automatic
  const kanchanDays = payroll?.reportDays?.["sep:Kanchan"]?.working ?? Math.min(daysInMonth(month), PAY_DIVISOR);
  // Days are saved per Group + Unit: these are the ones covered by the current report and dropdowns
  const inReport = (e) => {
    if (!e.active) return false;
    if (report === "casuals") return e.category === "Casuals";
    if (report === "adminPaysheet") return e.category === "Admin Staff" || (e.category === "Workers" && e.workerAdmin === true);
    return e.category === (STAFF_REPORTS[report]?.category || "Workers");
  };
  const scopePeople = separateGroup ? [] : [...new Map(employees.filter(inReport).map((e) => [dayScopeKey(e), e])).values()];
  const scopeDays = scopePeople.map((e) => reportDaysFor(payroll, month, report, e));
  // one value when all the chosen Group / Unit combinations agree, "" when they differ
  const common = (k) => {
    if (!scopeDays.length) return reportDaysFor(payroll, month, report)[k];
    return scopeDays.every((d) => d[k] === scopeDays[0][k]) ? scopeDays[0][k] : "";
  };
  const { days: actualDays, working: workingDays } = separateGroup === "Kanchan"
    ? { days: daysInMonth(month), working: kanchanDays }
    : separateGroup ? reportDaysFor(payroll, month, report)
    : { days: common("days"), working: common("working") };
  // a Group must be chosen before saving, so one company's days never overwrite another's
  const canSaveDays = !!separateGroup || (scopePeople.length > 0 && (report === "casuals" || !!filters.group));
  // "Days in month" box is also shown for Casuals / Giri / Bihar (not Kanchan: fixed salary / 30)
  const casualDaysBox = isCasuals && separateGroup !== "Kanchan";
  // Both boxes are shown on every salary report; a box that does not change pay on that report is read-only.
  const monthEditable = isAbs || isActual || report === "paysheet" || casualDaysBox;
  const workingEditable = isAbs || isActual || report === "paysheet" || isStaffReport || separateGroup === "Kanchan";
  const workingShown = casualDaysBox ? actualDays : workingDays;   // Kanchan: its own Working days
  const shownDays = isActual || casualDaysBox ? actualDays : workingDays;
  // attMap: `${employeeId}_${date}` -> { status, ot }
  const counts = useMemo(() => {
    const statusMap = {};
    Object.entries(attMap).forEach(([k, v]) => { statusMap[k] = v.status; });
    return countsByEmployee(statusMap);
  }, [attMap]);
  // Admin / Field paysheet: CL and EL days per employee (a half day + CL = 0.5 CL), auto-filled from Attendance
  const clElByEmp = useMemo(() => {
    const out = {};
    Object.entries(attMap).forEach(([k, v]) => {
      const st = v.status;
      const add = st === "CL" ? [1, 0] : st === "EL" ? [0, 1] : st === "HD CL" ? [0.5, 0] : st === "HD EL" ? [0, 0.5] : null;
      if (!add) return;
      const id = k.slice(0, k.lastIndexOf("_"));
      const t = (out[id] = out[id] || { cl: 0, el: 0 });
      t.cl += add[0]; t.el += add[1];
    });
    return out;
  }, [attMap]);
  // OT hours come from the Attendance page: total of the month's daily OT per employee
  const otByEmp = useMemo(() => {
    const out = {};
    Object.entries(attMap).forEach(([k, v]) => {
      if (!v.status) return; // same as Attendance page: OT counts only on marked days
      const id = k.slice(0, k.lastIndexOf("_"));
      out[id] = (out[id] || 0) + (Number(v.ot) || 0);
    });
    return out;
  }, [attMap]);

  const merged = (id) => ({ ...(entries[id] || {}), ...(drafts[id] || {}) });

  // Actual and Paysheet salary reports list Workers; the Admin / Field salary paysheets list Admin Staff / Field Staff (same paysheet logic)
  // The Paysheet salary calculation is the only place EPF / ESI / PT are worked out (EPF on Salary payable).
  // The Actual salary report does NOT calculate them: it copies EPF, ESI, PT (and the Bank / deduction figures that follow
  // from them) straight from the Paysheet calculation of the same employee.
  const buildRows = (report, employees) => {
    const staffCategory = STAFF_REPORTS[report]?.category || "Workers";
    const isActual = report === "actual", isField = report === "fieldPaysheet", isStaffReport = !!STAFF_REPORTS[report];
    const byId = Object.fromEntries(employees.map((e) => [e.id, e]));
    // Worker cum Admin: a Worker who is ALSO listed in the Admin salary paysheet, on the Paysheet salary
    const isAdminReport = report === "adminPaysheet";
    const isWorkerAdmin = (e) => isAdminReport && e.category === "Workers" && e.workerAdmin === true;
    // Worker cum Admin: P is exactly the P of the Wages - Paysheet report (its days, and days typed there by hand)
    const wagesP = (emp) => {
      const sheet = reportDaysFor(payroll, month, "paysheet", emp);
      return paysheetP(computeRow({
      employee: emp, month, counts: counts[emp.id], workingDays: sheet.working, payDays: sheet.days,
      entry: { ...(entries[emp.id] || {}), ...(drafts[emp.id] || {}), otHours: otByEmp[emp.id] || 0 },
      }));
    };
    return employees
      .filter((e) => e.category === staffCategory || isWorkerAdmin(e))
      .filter((e) => e.active)
      .map((emp) => {
        const both = isWorkerAdmin(emp);
        const { days: actualDays, working: workingDays } = reportDaysFor(payroll, month, report, emp);   // own Group + Unit days
        // own id for the hand-typed values, so ADV etc. typed in the Wages reports are not taken a second time here
        const id = both ? `${emp.id}__admin` : emp.id;
        const e = both ? { ...emp, id, category: "Admin Staff", actualSalary: emp.statutorySalary, grossSalary: emp.statutorySalary } : emp;
        const args = { employee: e, month, counts: both ? { Present: wagesP(emp), "Half day": 0, Leave: 0, Absent: 0 } : counts[emp.id], workingDays, payDays: actualDays, entry: { ...(entries[id] || {}), ...(drafts[id] || {}), otHours: both ? 0 : otByEmp[emp.id] || 0 } };
        const paysheet = computeRow({ ...args, epfOn: "payable" }); // the paysheet figures: EPF on Salary payable in every report (Admin and Field paysheets included)
        if (both) return paysheet;   // P is not cut down to this report's Working days (the pay is still never above the Paysheet salary)
        // Field paysheet: ADV (typed here, saved per month) is taken off the Bank transfer and counted in Total deductions
        if (isField) return { ...paysheet, advInDeductions: true, bank: r2(paysheet.bank - paysheet.advance), net: r2(paysheet.net - paysheet.advance) };
        if (!isActual) return paysheet;
        const actual = computeRow(args);                            // Actual: days, amounts, OT, Total
        return {
          ...actual,
          epf: paysheet.epf, esi: paysheet.esi, pt: paysheet.pt,    // taken from the Paysheet report, not calculated here
          bank: paysheet.bank, net: paysheet.net, totalDeductions: paysheet.totalDeductions,
        };
      })
      .map((r) => {
        const own = reportDaysFor(payroll, month, report, byId[r.employeeId.replace("__admin", "")]);
        return { ...r, monthDays: own.days, wdDays: own.working };   // used by the LP column and the typed-days limit
      })
      .map((r) => (isStaffReport ? { ...r, cl: clElByEmp[r.employeeId.replace("__admin", "")]?.cl || 0, el: clElByEmp[r.employeeId.replace("__admin", "")]?.el || 0 } : r))
      // a person whose Total is 0 (nothing earned, no salary payable, no advance) is not listed in the report
      .filter((r) => !(r.totalEarnings === 0 && !(r.bankGross > 0) && !(Number(r.advance) > 0)))
      .sort(byName);
  };
  const rows = useMemo(() => buildRows(report, employees), [employees, counts, clElByEmp, otByEmp, entries, drafts, month, report, payroll]);

  const total = (k) => sumRows(rows, k);

  // ---- Casuals paysheet ----
  //   Rate   = what was entered on the employee: the day salary, or the monthly salary
  //   Days   = Present (a half day counts as 0.5); Leave and Holiday are not counted
  //   OT     = OT hours: typed here (double-click), otherwise the OT hours from Attendance
  //   D.Amt  = day rate x Days        OT Amt = day rate / 8 x OT      Total = D.Amt + OT Amt, rounded to the nearest 10 (6,405 -> 6,410, 6,404 -> 6,400)
  //            (day rate = Rate; a monthly Rate is divided by Days in month, for Kanchan by 30)
  const buildCasualRows = (employees, separateGroup) => (
    employees
      .filter((e) => (separateGroup || e.category === "Casuals") && e.active)
      .sort(byName)
      .map((e, i) => {
        const c = counts[e.id] || { Present: 0, "Half day": 0, Leave: 0, Absent: 0 };
        const m = { ...(entries[e.id] || {}), ...(drafts[e.id] || {}) };
        const isDaily = Number(e.daySalary) > 0;
        const rate = isDaily ? Number(e.daySalary) : (Number(e.monthlySalary) > 0 ? Number(e.monthlySalary) : Number(e.actualSalary) > 0 ? Number(e.actualSalary) : Number(e.grossSalary) || 0);
        // amounts are worked out per day: a monthly rate is divided by the days in the month (Kanchan: by 30)
        const dayRate = isDaily ? rate : rate / (separateGroup === "Kanchan" ? kanchanDays
          : monthlyDivisorFor(e, reportDaysFor(payroll, month, separateGroup ? `sep:${separateGroup}` : "casuals", e).days));
        const days = c.Present + 0.5 * c["Half day"] + 0.5 * (c.Medical || 0); // Medical = 50%
        const ot = m.casualOt !== undefined && m.casualOt !== "" ? Number(m.casualOt) || 0 : (otByEmp[e.id] || 0);
        const dAmt = Math.round(dayRate * days);
        const otAmt = Math.round((dayRate / OT_HOURS_PER_DAY) * ot);
        return { employeeId: e.id, sno: i + 1, name: e.name, rate, days, ot, dAmt, otAmt, total: Math.round((dAmt + otAmt) / 10) * 10 };
      })
      .filter((r) => r.total !== 0)                               // nothing earned -> not listed
      .map((r, i) => ({ ...r, sno: i + 1 }))
  );
  const casualRows = useMemo(() => buildCasualRows(employees, separateGroup), [employees, separateGroup, counts, otByEmp, entries, drafts, payroll, month]);
  // Giri paysheet only: the fixed Himagiri line after the last employee (Total column only)
  const buildHimagiri = (casualRows, separateGroup) => {
    if (separateGroup !== "Giri") return null;
    const totalDays = casualRows.reduce((t, r) => t + (Number(r.days) || 0), 0);   // the Days column total (152 in the sheet)
    const amount = Math.round((totalDays / reportDaysFor(payroll, month, "sep:Giri").days) * HIMAGIRI_PER_DAY);
    // a total typed by hand (double-click) wins; empty = automatic
    const typed = entries.himagiri?.himagiriTotal;
    const manual = typed !== undefined && typed !== null && typed !== "";
    return { employeeId: "himagiri", sno: casualRows.length + 1, name: HIMAGIRI_NAME, rate: "", days: "", ot: "", dAmt: "", otAmt: "", total: manual ? Number(typed) : amount, manual };
  };
  const himagiriRow = useMemo(() => buildHimagiri(casualRows, separateGroup), [separateGroup, casualRows, payroll, month, entries]);
  const casualShown = useMemo(() => (himagiriRow ? [...casualRows, himagiriRow] : casualRows), [casualRows, himagiriRow]);
  const casualTotal = (k) => sumRows(casualShown, k);

  // ---- Directors paysheet ---- (no attendance, no OT)
  //   Income = the salary entered on the employee      TDS, Others = typed here (double-click), saved per month (deductions)
  //   Total  = Income - TDS - Others
  const buildDirectorRows = (employees) => (
    employees
      .filter((e) => e.category === "Directors" && e.active)
      .sort(byName)
      .map((e, i) => {
        const m = { ...(entries[e.id] || {}), ...(drafts[e.id] || {}) };
        return { employeeId: e.id, sno: i + 1, name: e.name, income: Number(e.grossSalary) || 0, tds: Number(m.tds) || 0, others: Number(m.others) || 0 };
      })
      .map((r) => {
        return { ...r, total: r.income - r.tds - r.others };
      })
      .filter((r) => r.total !== 0)                               // nothing to pay -> not listed
      .map((r, i) => ({ ...r, sno: i + 1 }))
  );
  const directorRows = useMemo(() => buildDirectorRows(employees), [employees, entries, drafts]);
  const directorTotal = (k) => sumRows(directorRows, k);

  // ---- All employees: every table, built with the same rules as the single reports ----
  const isAll = report === "all";
  const allSections = !isAll ? [] : addTotals(ALL_SECTIONS.map((sec) => {
    const group = SEPARATE_REPORTS[sec.report];
    const list = (group ? allEmployees : regularEmployees).filter(sec.match);
    const out = { title: sec.title, report: sec.report, unit: sec.unit, totalHeaders: [] };
    if (sec.report === "directors") return { ...out, columns: DIRECTOR_CSV_COLUMNS, rows: buildDirectorRows(list) };
    if (sec.report === "casuals" || group) {
      const people = buildCasualRows(list, group);
      const him = buildHimagiri(people, group);
      return { ...out, columns: CASUAL_CSV_COLUMNS, totalHeaders: ["Days"], rows: him ? [...people, him] : people };
    }
    const data = buildRows(sec.report, list).map((r, i) => ({ ...r, sno: i + 1 }));
    const own = reportDaysFor(payroll, month, sec.report);   // the same days as that report on its own
    const columns = sec.report === "abs" ? ABS_CSV_COLUMNS(own.days, own.working)
      : STAFF_REPORTS[sec.report] ? STAFF_PAYSHEET_CSV_COLUMNS(own.working, sec.report === "fieldPaysheet")
      : PAYSHEET_CSV_COLUMNS(own.working);
    return { ...out, columns, rows: data };
  }));
  // active employees that none of the tables covers (shown on screen, so nobody is missed)
  const notListed = isAll ? allEmployees.filter((e) => e.active && !ALL_SECTIONS.some((sec) => inSection(sec, e))) : [];
  const allOpts = () => ({ monthText: `Salaries and wages for the month of ${monthLabel(month)}`, sections: allSections });

  // ---- editing ----
  const setDraft = (id, k, v) => setDrafts((d) => ({ ...d, [id]: { ...(d[id] || {}), [k]: v } }));
  const commit = async (id, k) => {
    const v = drafts[id]?.[k];
    if (v === undefined) return;
    try {
      // EPF / ESI: leaving the box empty goes back to the automatic figure (saved as ""); everything else saves 0
      await saveEntry(month, id, { [k]: v === "" ? (OVERRIDE_KEYS.includes(k) ? "" : 0) : Number(v) });
      setDrafts((d) => { const n = { ...d, [id]: { ...d[id] } }; delete n[id][k]; return n; });
    } catch (e) { fail(e); }
  };

  // Save button: saves the typed day boxes. An emptied box goes back to the automatic figure.
  const saveDays = async () => {
    if (!canSaveDays) return;
    const patch = {};
    const put = (key, draft) => {
      if (draft === null) return true;
      if (draft === "") { patch[key] = null; return true; }   // null = automatic
      const n = Number(draft);
      if (!(n >= 1 && n <= 31)) return false;
      patch[key] = n; return true;
    };
    const ok = put("days", adDraft) && put("working", wdDraft);
    if (!ok) return setNotice({ type: "error", text: "Days must be between 1 and 31." });
    if (!Object.keys(patch).length) return;
    try {
      // this report only; outside Giri / Bihar / Kanchan, only the Group + Unit combinations chosen in the dropdowns
      await savePayrollMonth(month, separateGroup
        ? { reportDays: { [report]: patch } }
        : { scopedDays: { [report]: Object.fromEntries(scopePeople.map((e) => [dayScopeKey(e), patch])) } });
      setWdDraft(null); setAdDraft(null);
      const savedFor = separateGroup ? separateGroup
        : uniqSorted(scopePeople.map((e) => [groupOf(e), isCasualEmp(e) ? "" : e.unit].filter(Boolean).join(" / "))).join(", ");
      setNotice({ type: "ok", text: `Days saved for ${savedFor} — ${monthLabel(month)}.` });
    } catch (e) { fail(e); }
  };

  // What the Excel / PDF exports contain for the selected report
  const exportInfo = () => {
    const name = isAbs ? "wages-abs" : isDirectors ? "directors-paysheet" : isCasuals ? (separateGroup ? `${separateGroup.toLowerCase()}-paysheet` : "casuals-paysheet") : STAFF_REPORTS[report] ? STAFF_REPORTS[report].file : report === "actual" ? "salaries" : "paysheet";
    const title = isAbs ? "WAGES-ABS" : isDirectors ? "Directors paysheet" : isCasuals ? (separateGroup ? `${separateGroup} paysheet` : "Casuals paysheet") : STAFF_REPORTS[report] ? STAFF_REPORTS[report].title : report === "actual" ? "Actual salary report" : "Paysheet salary report";
    // Heading lines in the PDF / Excel:
    //   Actual / Paysheet salary report -> one line: "Wages for the month of ..."
    //   other reports -> the report title, then "Wages for the month of ..." (Admin, Field, Directors: "Salaries for the month of ...")
    const isPlainPaysheet = report === "paysheet";
    const period = `for the month of ${monthLabel(month)}`;
    const monthText = report === "actual" ? `Wages ${period}`
      : isPlainPaysheet ? `Wages ${period}`
      : isAbs ? `Workers wages ${period}`
      : isDirectors ? `Remunerations ${period}`
      : `${isStaffReport ? "Salaries" : "Wages"} ${period}`;
    const columns = isDirectors ? DIRECTOR_CSV_COLUMNS : isCasuals ? CASUAL_CSV_COLUMNS
      : isAbs ? ABS_CSV_COLUMNS(actualDays, workingDays)
      : isStaffReport ? STAFF_PAYSHEET_CSV_COLUMNS(workingDays, isField)
      : report === "actual" ? CSV_COLUMNS(actualDays) : PAYSHEET_CSV_COLUMNS(workingDays);
    // every report carries an S.No (Casuals / Directors already number their own rows)
    const data = isDirectors ? directorRows : isCasuals ? casualShown : rows.map((r, i) => ({ ...r, sno: i + 1 }));
    // Admin / Field / Directors: no report-name heading
    return { name, opts: { title: report === "actual" || isPlainPaysheet || isAbs || isStaffReport || isDirectors ? "" : title, orientation: isCasuals || isDirectors ? "portrait" : "landscape", compact: isAbs, totalHeaders: isCasuals ? ["Days"] : [], columnWidths: separateGroup === "Giri" ? GIRI_PDF_WIDTHS : undefined, monthText, group: separateGroup || filters.group || "All", unit: separateGroup ? "All" : filters.unit || "All", columns, rows: data } };
  };
  const exportExcel = async () => {
    if (isAll) { try { await exportSectionsXlsx(allOpts(), `all-employees-${month}.xlsx`); } catch (e) { fail(e); } return; }
    const { name, opts } = exportInfo();
    try { await exportXlsx(opts, `${name}-${month}.xlsx`); } catch (e) { fail(e); }
  };
  const downloadPdf = async () => {
    if (isAll) { try { await exportSectionsPdf(allOpts(), `all-employees-${month}.pdf`); } catch (e) { fail(e); } return; }
    const { name, opts } = exportInfo();
    try { await exportPdf(opts, `${name}-${month}.pdf`); } catch (e) { fail(e); }
  };

  // Wages-Combined first Days column: double-click to type your own days; the rounded Days and Amount follow it. Clearing the box goes back to automatic
  const saveExactDays = async (id, n) => {
    const max = rows.find((r) => r.employeeId === id)?.wdDays;
    if (n !== "" && n > max) return setNotice({ type: "error", text: `Days cannot be more than the working days (${max}).` });
    // Also drop any older hand-typed Paysheet P (bankDaysManual) and typed Salary payable for this person, otherwise they freeze
    // the rounded Days / Amount and these no longer follow the Days typed here.
    try { await saveEntry(month, id, { exactDaysManual: n, bankDaysManual: "", salaryPayable: 0 }); setNotice({ type: "", text: "" }); } catch (e) { fail(e); }
  };

  // Paysheet report P (Workers): double-click to type your own days; clearing the box goes back to automatic
  const savePaysheetP = async (id, n) => {
    const max = rows.find((r) => r.employeeId === id)?.wdDays;
    if (n !== "" && n > max) return setNotice({ type: "error", text: `P cannot be more than the working days (${max}).` });
    try { await saveEntry(month, id, { bankDaysManual: n }); setNotice({ type: "", text: "" }); } catch (e) { fail(e); }
  };

  // Himagiri total: double-click to type your own value; clearing the box goes back to automatic
  const [himDraft, setHimDraft] = useState(null); // null = not editing
  useEffect(() => { setHimDraft(null); }, [month, separateGroup]);
  const saveHimagiri = async () => {
    const d = himDraft;
    setHimDraft(null);
    if (d === null) return;
    const n = d === "" ? "" : Math.round(Number(d));
    if (n !== "" && (!Number.isFinite(n) || n < 0)) return;
    if ((n === "" && !himagiriRow.manual) || n === himagiriRow.total) return; // nothing changed
    try { await saveEntry(month, "himagiri", { himagiriTotal: n }); setNotice({ type: "", text: "" }); } catch (e) { fail(e); }
  };

  // Casuals OT cell: double-click to edit
  const casualOtCell = (r) => {
    if (editCell && editCell.id === r.employeeId && editCell.k === "casualOt") {
      return (
        <input
          className="cell-input" type="number" min="0" step="0.5" autoFocus placeholder="0"
          value={drafts[r.employeeId]?.casualOt ?? r.ot}
          onChange={(e) => setDraft(r.employeeId, "casualOt", e.target.value)}
          onBlur={() => { commit(r.employeeId, "casualOt"); setEditCell(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
      );
    }
    return (
      <span className="adv-cell" title="Double-click to edit" onDoubleClick={() => setEditCell({ id: r.employeeId, k: "casualOt" })}>
        {inr(r.ot)}
      </span>
    );
  };

  const cellInput = (r, k, placeholder) => {
    const live = merged(r.employeeId)[k];
    return (
      <input
        className="cell-input" type="number" min="0" step="0.01" placeholder={placeholder}
        value={live === null || live === undefined ? "" : live}
        onChange={(e) => setDraft(r.employeeId, k, e.target.value)}
        onBlur={() => commit(r.employeeId, k)}
      />
    );
  };

  // ADV / EPF / ESI: double-click to edit
  const dblCell = (r, k) => {
    if (editCell && editCell.id === r.employeeId && editCell.k === k) {
      return (
        <input
          className="cell-input" type="number" min="0" step="0.01" autoFocus placeholder={String(r[k] ?? 0)}
          value={merged(r.employeeId)[k] ?? ""}
          onChange={(e) => setDraft(r.employeeId, k, e.target.value)}
          onBlur={() => { commit(r.employeeId, k); setEditCell(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
      );
    }
    return (
      <span className="adv-cell" style={r[`${k}Overridden`] ? { fontWeight: 700 } : undefined}
        title={r[`${k}Overridden`] ? "Typed by hand (double-click to change; clear it to go back to automatic)" : "Double-click to edit"}
        onDoubleClick={() => setEditCell({ id: r.employeeId, k })}>
        {inr(r[k])}
      </span>
    );
  };

  return (
    <div className="page">
      <h1 className="no-print">Salaries</h1>
      {notice.text && <div className={`msg ${notice.type} no-print`}>{notice.text}</div>}

      <div className="toolbar no-print">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <label className="field">Category
          <select value={report} onChange={(e) => { setReport(e.target.value); setWdDraft(null); setAdDraft(null); }}>
            {CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        {!separateGroup && !isAll && (
          <>
            <label className="field">Group
              <select className="staff-filter" value={filters.group}
                onChange={(e) => {
                  const group = e.target.value;
                  setFilters(group === CASUALS_GROUP ? { group, unit: "", category: "" } : { ...filters, group });
                }}>
                <option value="">All groups</option>
                {uniqSorted([CASUALS_GROUP, ...regularEmployees.map(groupOf)]).map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            {filters.group !== CASUALS_GROUP && (
              <label className="field">Unit
                <select className="staff-filter" value={filters.unit} onChange={(e) => setFilters({ ...filters, unit: e.target.value })}>
                  <option value="">All units</option>
                  {uniqSorted(regularEmployees.filter((e) => !isCasualEmp(e)).map((e) => e.unit)).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
            )}
          </>
        )}
        {/* All employees: no day boxes. It uses the days saved from the single reports. */}
        {!isAll && (<>
          <label className="field">Days in month
            <input type="number" min="1" max="31" style={{ width: 100 }} disabled={!monthEditable || !canSaveDays}
              placeholder="Mixed"
              value={adDraft ?? actualDays}
              onChange={(e) => setAdDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") saveDays(); }} />
          </label>
          <label className="field">Working days
            <input type="number" min="1" max="31" style={{ width: 100 }} disabled={!workingEditable || !canSaveDays}
              placeholder="Mixed"
              value={wdDraft ?? workingShown}
              onChange={(e) => setWdDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") saveDays(); }} />
          </label>
          {(monthEditable || workingEditable) && <button className="btn" onClick={saveDays} disabled={wdDraft === null && adDraft === null}>Save</button>}
          {!canSaveDays && (monthEditable || workingEditable) && scopePeople.length > 0 && <span className="no-print">Choose a Group to change days.</span>}
        </>)}
        <button className="btn secondary" onClick={downloadPdf} disabled={!(isAll ? allSections.some((x) => x.rows.length) : (isDirectors ? directorRows : isCasuals ? casualShown : rows).length)}>Download PDF</button>
        <button className="btn secondary" onClick={exportExcel} disabled={!(isAll ? allSections.some((x) => x.rows.length) : (isDirectors ? directorRows : isCasuals ? casualShown : rows).length)}>Export Excel</button>
      </div>

      {!separate && !isAll && rows.length > 0 && (
        <div className="stats no-print">
          <div className="stat"><div className="label">Employees</div><div className="value">{rows.length}</div></div>
          <div className="stat"><div className="label">Total earnings</div><div className="value">₹{inr(total("totalEarnings"))}</div></div>
          <div className="stat absent"><div className="label">Total deductions</div><div className="value">₹{inr(total("totalDeductions"))}</div></div>
          <div className="stat net"><div className="label">Net payout</div><div className="value">₹{inr(total("net"))}</div></div>
        </div>
      )}

      {/* company heading (SIEC / ST) when that Group is chosen; also prints above the report */}
      {!separateGroup && !isAll && companyHeading(filters.group, filters.unit) && (
        <div className="company-head">
          <div className="company-name">{companyHeading(filters.group, filters.unit).name}</div>
          {companyHeading(filters.group, filters.unit).address.map((line) => <div key={line}>{line}</div>)}
        </div>
      )}

      {!isAll && <h2 className="print-only">{isDirectors ? `Directors paysheet — ${monthLabel(month)}` : isCasuals ? `${separateGroup ? `${separateGroup} paysheet` : "Casuals paysheet"} — ${monthLabel(month)}` : isAbs ? `Workers wages for the month of ${monthLabel(month)} (days in month: ${actualDays === "" ? "varies" : actualDays}, working days: ${workingDays === "" ? "varies" : workingDays})` : `${report === "actual" ? "Actual salary report" : STAFF_REPORTS[report] ? STAFF_REPORTS[report].title : "Paysheet salary report"} — ${monthLabel(month)} (${isActual ? "days" : "working days"}: ${shownDays === "" ? "varies" : shownDays})`}</h2>}

      {isAll ? (
      <>
        <div className="company-head">
          <div className="company-name">{companyHeading("All").name}</div>
          <div>Salaries and wages for the month of {monthLabel(month)}</div>
        </div>
        {notListed.length > 0 && (
          <div className="msg error no-print">Not in any table below: {notListed.map((e) => `${e.name} (${[groupOf(e), e.unit, e.category].filter(Boolean).join(", ")})`).join("; ")}</div>
        )}
        {allSections.map((sec) => {
          const cols = sec.columns.filter((c) => !["Bank Name", "Account number", "IFSC"].includes(c.header));
          const cls = (c) => (["S.No", "Name", "", "Particulars"].includes(c.header) ? undefined : "num");
          const cell = (v) => (typeof v === "number" ? inr(v) : v);
          return (
            <section key={sec.title}>
              <h3>{sec.title}</h3>
              <div className="table-wrap">
                <table className="data pay">
                  <thead><tr>{cols.map((c, i) => <th key={i} className={cls(c)}>{c.header}</th>)}</tr></thead>
                  <tbody>
                    {sec.rows.map((r) => <tr key={r.employeeId} style={sec.summary ? { fontWeight: 700 } : undefined}>{cols.map((c, i) => <td key={i} className={cls(c)}>{cell(c.value(r))}</td>)}</tr>)}
                    {sec.rows.length === 0 && <tr><td colSpan={cols.length} className="empty">No employees to show for this month yet.</td></tr>}
                  </tbody>
                  {!sec.summary && sec.rows.length > 0 && (
                    <tfoot><tr>{totalsRow(cols, sec.rows, true, sec.totalHeaders, "Sub-total").map((v, i) => <td key={i} className={cls(cols[i])}>{cell(v)}</td>)}</tr></tfoot>
                  )}
                </table>
              </div>
            </section>
          );
        })}
      </>
      ) : isDirectors ? (
      <div className="table-wrap">
        <table className="data pay frz frz-sno">
          <thead>
            <tr>
              <th>S.No</th><th>Name</th>
              <th className="num">Income</th><th className="num">TDS</th><th className="num">Others</th><th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {directorRows.map((r) => (
              <tr key={r.employeeId}>
                <td>{r.sno}</td><td>{r.name}</td>
                <td className="num">{inr(r.income)}</td>
                <td className="num">{dblCell(r, "tds")}</td>
                <td className="num">{dblCell(r, "others")}</td>
                <td className="num"><strong>{inr(r.total)}</strong></td>
              </tr>
            ))}
            {directorRows.length === 0 && <tr><td colSpan={6} className="empty">No directors to show yet.</td></tr>}
          </tbody>
          {directorRows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>Total ({directorRows.length})</td>
                <td className="num">{inr(directorTotal("income"))}</td>
                <td className="num">{inr(directorTotal("tds"))}</td>
                <td className="num">{inr(directorTotal("others"))}</td>
                <td className="num">{inr(directorTotal("total"))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      ) : isCasuals ? (
      <div className="table-wrap">
        <table className="data pay frz frz-sno">
          <thead>
            <tr>
              <th>S.No</th><th>Name</th>
              <th className="num">Rate</th><th className="num">Days</th><th className="num">OT</th>
              <th className="num">D.Amt</th><th className="num">OT Amt</th><th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {casualRows.map((r) => (
              <tr key={r.employeeId}>
                <td>{r.sno}</td><td>{r.name}</td>
                <td className="num">{inr(r.rate)}</td>
                <td className="num">{inr(r.days)}</td>
                <td className="num">{casualOtCell(r)}</td>
                <td className="num">{inr(r.dAmt)}</td>
                <td className="num">{inr(r.otAmt)}</td>
                <td className="num"><strong>{inr(r.total)}</strong></td>
              </tr>
            ))}
            {himagiriRow && (
              <tr>
                <td>{himagiriRow.sno}</td><td>{himagiriRow.name}</td>
                <td /><td /><td /><td /><td />
                <td className="num">
                  {himDraft !== null ? (
                    <input
                      className="cell-input" type="number" min="0" step="1" autoFocus
                      value={himDraft}
                      onChange={(e) => setHimDraft(e.target.value)}
                      onWheel={(e) => e.target.blur()}
                      onBlur={saveHimagiri}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setHimDraft(null); }}
                    />
                  ) : (
                    <span className="adv-cell" onDoubleClick={() => setHimDraft(String(himagiriRow.total))}
                      title={himagiriRow.manual ? "Typed by hand (clear it to go back to automatic)" : "Double-click to edit"}>
                      <strong>{inr(himagiriRow.total)}</strong>
                    </span>
                  )}
                </td>
              </tr>
            )}
            {casualRows.length === 0 && <tr><td colSpan={8} className="empty">No {separateGroup || "casual"} employees to show for this month yet.</td></tr>}
          </tbody>
          {casualShown.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3}>Total ({casualShown.length})</td>
                <td className="num">{inr(casualTotal("days"))}</td>
                <td className="num">{inr(casualTotal("ot"))}</td>
                <td className="num">{inr(casualTotal("dAmt"))}</td>
                <td className="num">{inr(casualTotal("otAmt"))}</td>
                <td className="num">{inr(casualTotal("total"))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      ) : isAbs ? (
      <div className="table-wrap">
        <table className="data pay abs frz frz-abs">
          <thead>
            <tr className="grp">
              <th colSpan={2}>Employee details</th>
              <th colSpan={8} className="num">Actual</th>
              <th colSpan={4} className="num">Paysheet</th>
              <th colSpan={5} className="num">Deductions</th>
              <th colSpan={2} className="num">Payment</th>
            </tr>
            <tr>
              <th>No.</th><th>Name</th>
              <th className="num">P</th><th className="num">L</th><th className="num">LP</th>
              <th className="num">Salary</th><th className="num">Days Amt</th>
              <th className="num">OT HRS</th><th className="num">OT AMT</th><th className="num">Total</th>
              <th className="num">Salary</th><th className="num">Days</th><th className="num">Days</th><th className="num">Amount</th>
              <th className="num">ADV</th><th className="num">EPF</th><th className="num">ESI</th><th className="num">PT</th><th className="num">Total</th>
              <th className="num">Bank</th><th className="num">Cash</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.employeeId}>
                <td>{i + 1}</td><td>{r.name}</td>
                <td className="num">{presentDays(r)}</td>
                <td className="num">{r.leave}</td>
                <td className="num">{lpDays(r, actualDays)}</td>
                <td className="num">{inr(r.gross)}</td>
                <td className="num">{inr(r.earned)}</td>
                <td className="num">{inr(r.otHours)}</td>
                <td className="num">{inr(r.otAmt)}</td>
                <td className="num"><strong>{inr(r.totalEarnings)}</strong></td>
                <td className="num">{inr(r.paysheetSalary)}</td>
                <td className="num"><DaysCell value={r.exactDays ?? 0} manual={r.exactDaysOverridden} onSave={(n) => saveExactDays(r.employeeId, n)} /></td>
                <td className="num" style={r.bankDaysOverridden ? { fontWeight: 700 } : undefined} title={r.bankDaysOverridden ? "Days typed by hand in the Paysheet report: it no longer follows the first Days column" : undefined}>{inr(r.bankDays ?? 0)}</td>
                <td className="num" style={r.payableOverridden ? { fontWeight: 700 } : undefined} title={r.payableOverridden ? "Salary payable was typed by hand earlier: it does not follow the Days. Type the first Days again to reset it" : undefined}>{inr(r.bankGross ?? 0)}</td>
                <td className="num">{dblCell(r, "advance")}</td>
                <td className="num">{inr(r.epf)}</td>
                <td className="num">{dblCell(r, "esi")}</td>
                <td className="num">{inr(r.pt)}</td>
                <td className="num">{inr(paysheetDeductions(r))}</td>
                <td className="num"><strong>{inr(r.bank ?? r.net)}</strong></td>
                <td className="num">{inr(r.cash ?? 0)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={21} className="empty">No employees to show for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>Total ({rows.length})</td>
                <td colSpan={3}></td>
                <td className="num">{inr(total("gross"))}</td>
                <td className="num">{inr(total("earned"))}</td>
                <td className="num">{inr(total("otHours"))}</td>
                <td className="num">{inr(total("otAmt"))}</td>
                <td className="num">{inr(total("totalEarnings"))}</td>
                <td className="num">{inr(total("paysheetSalary"))}</td>
                <td></td>
                <td></td>
                <td className="num">{inr(total("bankGross"))}</td>
                <td className="num">{inr(total("advance"))}</td>
                <td className="num">{inr(total("epf"))}</td>
                <td className="num">{inr(total("esi"))}</td>
                <td className="num">{inr(total("pt"))}</td>
                <td className="num">{inr(rows.reduce((t, r) => t + paysheetDeductions(r), 0))}</td>
                <td className="num">{inr(rows.reduce((t, r) => t + (r.bank ?? r.net), 0))}</td>
                <td className="num">{inr(total("cash"))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      ) : report === "actual" ? (
      <div className="table-wrap">
        <table className="data pay frz frz-id">
          <thead>
            <tr>
              <th>S.No</th><th>Name</th>
              <th className="num">P</th><th className="num">L</th><th className="num">LP</th>
              <th className="num">Salary</th><th className="num">Days Amt</th>
              <th className="num">OT HRS</th><th className="num">OT AMT</th>
              <th className="num">Total</th><th className="num">ADV</th>
              <th className="num">EPF</th><th className="num">ESI</th><th className="num">PT</th>
              <th className="num">Bank</th><th className="num">Amt (Cash)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.employeeId}>
                <td>{i + 1}</td><td>{r.name}</td>
                <td className="num">{presentDays(r)}</td>
                <td className="num">{r.leave}</td>
                <td className="num">{lpDays(r, actualDays)}</td>
                <td className="num">{inr(r.gross)}</td>
                <td className="num">{inr(r.earned)}</td>
                <td className="num">{inr(r.otHours)}</td>
                <td className="num">{inr(r.otAmt)}</td>
                <td className="num"><strong>{inr(r.totalEarnings)}</strong></td>
                <td className="num">{dblCell(r, "advance")}</td>
                <td className="num">{inr(r.epf)}</td>
                <td className="num">{dblCell(r, "esi")}</td>
                <td className="num">{inr(r.pt)}</td>
                <td className="num"><strong>{inr(r.bank ?? r.net)}</strong></td>
                <td className="num">{inr(r.cash ?? 0)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={16} className="empty">No employees to show for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>Total ({rows.length})</td>
                <td colSpan={3}></td>
                <td className="num">{inr(total("gross"))}</td>
                <td className="num">{inr(total("earned"))}</td>
                <td className="num">{inr(total("otHours"))}</td>
                <td className="num">{inr(total("otAmt"))}</td>
                <td className="num">{inr(total("totalEarnings"))}</td>
                <td className="num">{inr(total("advance"))}</td>
                <td className="num">{inr(total("epf"))}</td>
                <td className="num">{inr(total("esi"))}</td>
                <td className="num">{inr(total("pt"))}</td>
                <td className="num">{inr(rows.reduce((t, r) => t + (r.bank ?? r.net), 0))}</td>
                <td className="num">{inr(total("cash"))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      ) : (
      <div className="table-wrap">
        <table className="data pay frz frz-id">
          <thead>
            <tr>
              <th>S.No</th><th>Name</th>
              <th className="num">P</th>{isStaffReport ? <><th className="num">CL</th><th className="num">EL</th></> : <th className="num">L</th>}<th className="num">LP</th>
              <th className="num">Paysheet<br />salary</th><th className="num">Salary payable</th>
              {isField && <th className="num">ADV</th>}
              <th className="num">EPF</th><th className="num">ESI</th><th className="num">PT</th>
              <th className="num">Total<br />deductions</th>
              <th className="num">Bank transfer</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.employeeId}>
                <td>{i + 1}</td><td>{r.name}</td>
                <td className="num">{isStaffReport ? staffP(r) : <DaysCell value={paysheetP(r)} manual={r.bankDaysOverridden} onSave={(n) => savePaysheetP(r.employeeId, n)} />}</td>
                {isStaffReport ? <><td className="num">{r.cl || 0}</td><td className="num">{r.el || 0}</td></> : <td className="num">0</td>}
                <td className="num">{isStaffReport ? staffLp(r, workingDays) : paysheetLp(r, workingDays)}</td>
                <td className="num">{inr(r.paysheetSalary)}</td>
                <td className="num">{inr(r.bankGross)}</td>
                {isField && <td className="num">{dblCell(r, "advance")}</td>}
                <td className="num">{inr(r.epf)}</td>
                <td className="num">{dblCell(r, "esi")}</td>
                <td className="num">{inr(r.pt)}</td>
                <td className="num">{inr(paysheetDeductions(r))}</td>
                <td className="num"><strong>{inr(r.bank ?? r.net)}</strong></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={(isField ? 12 : 11) + (isStaffReport ? 1 : 0)} className="empty">No employees to show for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>Total ({rows.length})</td>
                <td colSpan={isStaffReport ? 4 : 3}></td>
                <td className="num">{inr(total("paysheetSalary"))}</td>
                <td className="num">{inr(total("bankGross"))}</td>
                {isField && <td className="num">{inr(total("advance"))}</td>}
                <td className="num">{inr(total("epf"))}</td>
                <td className="num">{inr(total("esi"))}</td>
                <td className="num">{inr(total("pt"))}</td>
                <td className="num">{inr(rows.reduce((t, r) => t + paysheetDeductions(r), 0))}</td>
                <td className="num">{inr(rows.reduce((t, r) => t + (r.bank ?? r.net), 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      )}
    </div>
  );
}
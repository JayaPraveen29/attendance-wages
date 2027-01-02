import { groupOf, CASUALS_GROUP } from "./employees";
import {
  collection, doc, setDoc, onSnapshot, query, where, serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";
import { usesLeaveSanctioned, isSundayDate } from "./attendance";
import { daysInMonth, datesOfMonth } from "./dates";

// ---------------- rules ----------------
// These follow the company paysheet (SIEC_WAGES_PAYSHEET_UNIT_II.xlsx):
//
//   LP (loss of pay days)  = working days - P - L   (an H.d leave sanctioned day = 0.5 in P + 0.5 in L, nothing in LP)
//   Paid days              = P + L                    (P counts a half day as 0.5)
//   Salary payable         = ROUND(Actual salary / 30 * paid days, 0)
//                            (Admin / Field staff: ROUND(Paysheet salary / working days * paid days, 0), they have no Actual salary)
//   OT amount              = ROUND(Actual salary / 30 / 8 * OT hours, 0)
//   Total                  = Salary payable + OT, rounded to nearest 10
//   PT                     = by Paysheet salary slab (editable per row), ONLY if "PT applicable" is ticked on the employee
//   EPF / ESI / PT can also be typed over by hand (double-click the cell; clear it to go back to automatic)
//   EPF                    = 12% of Paysheet salary, capped at the 25,000 wage ceiling (max 3,000), ONLY if "EPF applicable" is ticked on the employee
//                            Admin Staff: the 12% is taken on Salary payable (capped at 25,000) instead of Paysheet salary
//   ESI                    = 0.75% of Salary payable (Bank gross), rounded UP to the next rupee (74.1 -> 75), only if "ESI applicable" is ticked on the employee AND Paysheet salary is 21,000 or less
//
//   Bank / Cash split:
//     Paysheet per day     = Paysheet salary / working days
//     Bank days            = Total / Paysheet per day, rounded DOWN to the nearest 0.5
//     Bank gross           = ROUND(Paysheet per day * Bank days, 0)
//     Bank                 = Bank gross - PT - EPF - ESI
//     Cash                 = Total - Bank gross - Adv, rounded to nearest 10
//
// ---- Days in month / Working days ----
//   Days in month : calendar days of the month (payroll.actualDays when typed by hand)
//   Working days  : Workers (and every non Admin / Field category) = Days in month          (payroll.workerDays when typed by hand)
//                   Admin / Field staff = calendar days - Sundays; holidays are NOT removed (payroll.staffDays when typed by hand)
//   Casuals / Giri / Bihar with a monthly salary : salary / Days in month per day. Kanchan : salary / 30.
export const sundaysInMonth = (month) => datesOfMonth(month).filter(isSundayDate).length;
// ---- Days in month / Working days: EVERY REPORT HAS ITS OWN ----
//   payroll/{month}.reportDays.{report} = { days, working }     (null = automatic)
//   report: "abs" | "actual" | "paysheet" | "adminPaysheet" | "fieldPaysheet" | "directors" | "casuals" | "sep:Giri" ...
//   Saving one report never changes another.
//   Each Group + Unit also has its own days:  payroll/{month}.scopedDays.{report}.{"group|unit"} = { days, working }
//   A Group + Unit with nothing saved there uses the report-wide value above (saved before this change), else automatic.
//   Giri / Bihar / Kanchan ("sep:...") reports are already one group each, so they stay under reportDays.
//   Months saved before this change keep their old shared values (actualDays / workerDays / staffDays)
//   until that report is saved once; those old fields are no longer written.
const STAFF_DAY_REPORTS = ["adminPaysheet", "fieldPaysheet", "directors"];   // automatic Working days = month less Sundays
export const dayScopeKey = (employee) => {
  const norm = (v) => String(v || "").trim().toLowerCase();
  const group = norm(groupOf(employee));
  return `${group}|${group === norm(CASUALS_GROUP) ? "" : norm(employee?.unit)}`;   // casuals have no unit
};
// employee: whose days are wanted (their Group + Unit pick the saved value)
export function reportDaysFor(payroll, month, report, employee) {
  // Kanchan: the calendar days of the month, never above 30 (28 -> 28, 29 -> 29, 30 -> 30, 31 -> 30); nothing typed or saved is used
  if (report === "sep:Kanchan") { const n = Math.min(daysInMonth(month), PAY_DIVISOR); return { days: n, working: n }; }
  const scoped = employee && !report.startsWith("sep:") ? payroll?.scopedDays?.[report]?.[dayScopeKey(employee)] : null;
  const own = { ...payroll?.reportDays?.[report], ...scoped };
  const staff = STAFF_DAY_REPORTS.includes(report);
  const days = (own.days !== undefined ? own.days : payroll?.actualDays) ?? daysInMonth(month);
  const working = (own.working !== undefined ? own.working : staff ? payroll?.staffDays : payroll?.workerDays)
    ?? (staff ? daysInMonth(month) - sundaysInMonth(month) : days);
  return { days, working };
}
// Payslip, EPF / ESI / PT and Paysheet attendance have no day boxes: they follow the salary paysheet of the person's category
export const paysheetReportOf = (employee) =>
  ({ "Admin Staff": "adminPaysheet", "Field Staff": "fieldPaysheet", Casuals: "casuals" }[employee?.category] || "paysheet");
const isKanchan = (e) => String(e?.group || "").trim().toLowerCase() === "kanchan";
export const monthlyDivisorFor = (employee, days) => (isKanchan(employee) ? Math.min(days, PAY_DIVISOR) : days);

export const DEFAULT_WORKING_DAYS = 26; // only used by the old pages/GiriBihar screen (not linked in the app)

// Salary and OT are divided by the "Days in month" box (calendar days of the month unless typed by hand).
// Working days is used for the paysheet per-day rate and LP.
export const PAY_DIVISOR = 30;
export const OT_HOURS_PER_DAY = 8;
const roundTo10 = (n) => Math.round(n / 10) * 10;

// Approved "Leave" counts as a paid day (the sheet pays P + L).
export const LEAVE_IS_PAID = true;

export const EPF_RATE = 0.12;
// EPF wage ceiling: 15,000 up to Aug 2026, 25,000 from Sep 2026 (as in the paysheet).
export const EPF_WAGE_CAP_OLD = 15000;
export const EPF_WAGE_CAP_NEW = 25000;
export const EPF_NEW_CAP_FROM = "2026-09";
export const epfCapFor = (month) => (!month || month >= EPF_NEW_CAP_FROM ? EPF_WAGE_CAP_NEW : EPF_WAGE_CAP_OLD);

// EPF applies only when the Paysheet salary is up to this; above it no EPF is deducted.
export const EPF_PAYSHEET_LIMIT = 25000;
// ESI applies only when the Paysheet salary is up to this.
export const ESI_PAYSHEET_LIMIT = 21000;
export const ESI_RATE = 0.0075;         // 0.75% employee share
export const ESI_WAGE_CAP = 21000;      // contribution is calculated on at most this much

// Professional Tax slabs. The PT is looked up on the PAYSHEET salary (Statutory salary on the employee, or the Actual/Gross salary if that is blank).
export const PT_SLABS = [
  { upTo: 15000, pt: 0 },
  { upTo: 20000, pt: 150 },
  { upTo: Infinity, pt: 200 },
];
export const ptForSalary = (gross) => PT_SLABS.find((s) => gross <= s.upTo).pt;

// ---------------- maths ----------------
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
// EPF stops once the employee has completed this many years (ESI has no age limit). Age is counted on the 1st day of the payroll month
// (58th birthday on 10 Dec -> still deducted in Dec, removed from Jan). Needs the date of birth on the employee; no DOB = no change.
export const EPF_ESI_MAX_AGE = 58;
export function pastEpfEsiAge(employee, month) {
  const dob = String(employee?.dob || "");
  const [y, m, d] = dob.split("-").map(Number);
  const [py, pm] = String(month || "").split("-").map(Number);
  if (!y || !m || !d || !py || !pm) return false;
  let age = py - y;
  if (pm < m || (pm === m && 1 < d)) age -= 1;               // birthday not reached by the 1st of the payroll month
  return age >= EPF_ESI_MAX_AGE;
}

const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? 0 : Number(v));

// payDays = the "Days in month" box of the Actual report: the divisor for salary and OT (defaults to 30).
// epfOn: what the 12% EPF is taken on (always capped at the wage ceiling, same applicability rule):
//   "total"   -> the Total column (Salary payable + OT, nearest 10)   - Actual salary report
//   "payable" -> Salary payable (Bank gross)                          - WAGES-ABS and Paysheet salary report (Admin Staff always work this way)
//   (none)    -> the Paysheet salary
export function computeRow({ employee, counts, workingDays, payDays, entry, month, epfOn }) {
  const c = counts || { Present: 0, "Half day": 0, Leave: 0, Absent: 0 };
  const e = entry || {};
  // gross = Actual Salary (shown as is). paysheetSalary = Paysheet salary, which only PT is calculated on (earned salary and OT use gross / Actual Salary).
  const gross = num(employee.actualSalary) > 0 ? num(employee.actualSalary) : num(employee.grossSalary);
  const paysheetSalary = num(employee.statutorySalary) > 0 ? num(employee.statutorySalary) : gross;
  const wd = Math.max(1, num(workingDays));
  const divisor = Math.max(1, num(payDays) || PAY_DIVISOR);   // days the salary is divided by

  const hdLeave = c["HD Leave"] || 0;                        // H.d leave sanctioned (Admin / Field staff): 0.5 day present, 0.5 day sanctioned leave (not LP)
  const p = c.Present + 0.5 * c["Half day"] + 0.5 * hdLeave; // P
  // Only "Leave sanctioned" (LS) is paid leave (Holiday counts for nothing). A plain "Leave" is not paid: it falls in LP
  // (for every category).
  // The sanctioned half of an H.d leave sanctioned day is paid leave too, so it is NOT added to LP.
  const l = (c.LS || 0) + 0.5 * hdLeave;                    // L (Holiday counts for nothing)
  const med = 0.5 * (c.Medical || 0);                       // Medical (M) is paid at 50%; ESI leave (E) is not paid
  const lp = Math.max(0, wd - p - l - med);                  // LP (includes the unpaid half of M, and E)
  const lsShown = (c.LS || 0) + 0.5 * hdLeave;               // LS column: leave sanctioned + the sanctioned half of H.d leave (holidays are not shown here)
  const paidDays = p + med + (LEAVE_IS_PAID ? l : 0);              // Paid (not capped: salary is per day on a 30-day month)

  // Salary payable, whole rupees (same order of operations as the sheet: Gross / days * paid)
  // Admin / Field staff have no Actual salary: Salary payable = Paysheet salary / working days * paid days.
  // Everyone else: Actual salary / days in month * paid days.
  const isStaff = usesLeaveSanctioned(employee);
  const earned = isStaff
    ? Math.round((paysheetSalary / wd) * Math.min(paidDays, wd))   // paid days never go above the working days, so pay never exceeds the Paysheet salary
    : Math.round((gross / divisor) * paidDays);              // Salary payable, on Actual Salary
  const otHours = num(e.otHours);
  const otAmt = Math.round((gross / divisor / OT_HOURS_PER_DAY) * otHours); // OT is on Actual Salary
  const hra = 0; // HRA column removed from the sheet

  const ptOverridden = e.pt !== "" && e.pt != null;
  // PT is calculated only when "PT applicable" is ticked on the employee (a hand-typed PT still wins)
  const advance = r2(num(e.advance));

  const totalEarnings = roundTo10(earned + otAmt);           // Total (Salary payable + OT, nearest 10)

  // ---- Bank / Cash split ----
  const perDay = paysheetSalary / wd;                         // Paysheet salary / working days
  // P (bank days) can be typed over by hand in the Paysheet report (entry.bankDaysManual); empty = automatic
  const bankDaysManual = e.bankDaysManual !== "" && e.bankDaysManual != null && Number.isFinite(Number(e.bankDaysManual)) ? Math.min(Math.max(0, Number(e.bankDaysManual)), wd) : null;
  // Wages-Combined first "Days" column (e.g. 6.17): Total / per-day rate; can be typed over by hand (entry.exactDaysManual); empty = automatic
  const rawDays = perDay > 0 ? totalEarnings / perDay : 0;
  const exactDaysManual = e.exactDaysManual !== "" && e.exactDaysManual != null && Number.isFinite(Number(e.exactDaysManual)) ? Math.max(0, Number(e.exactDaysManual)) : null;
  const exactBasis = exactDaysManual !== null ? exactDaysManual : rawDays;
  const bankDays = bankDaysManual !== null ? bankDaysManual
    : perDay > 0 ? Math.min(Math.floor(exactBasis * 2 + 1e-9) / 2, wd) : 0; // down to nearest 0.5, never above the Working days box (so Salary payable never exceeds the Paysheet salary)
  // Salary payable can be typed over by hand (entry.salaryPayable > 0); 0 / empty = automatic
  const payableOverridden = num(e.salaryPayable) > 0;
  const bankGross = payableOverridden ? Math.round(num(e.salaryPayable))
    : isStaff ? earned                                        // Admin / Field staff: no bank-days rounding
    : Math.round(perDay * bankDays);
  // PT: only when PT applicable is ticked AND there is a Salary payable (Amount) above 0; a hand-typed PT still wins
  const pt = ptOverridden ? r2(num(e.pt)) : employee.ptApplicable === true && bankGross > 0 ? ptForSalary(paysheetSalary) : 0;
  // ESI is worked out on Salary payable (= Bank gross); EPF on the Paysheet salary (capped at 25,000)
  // EPF only when "EPF applicable" is ticked on the employee; the salary limit alone no longer switches it on
  const tooOld = pastEpfEsiAge(employee, month);              // 58 years completed (affects EPF only)
  const epfStopped = tooOld && employee.epfAbove58 !== true;  // no EPF, unless "Above 58 years EPF applicable" is ticked on the employee
  const epfApplies = employee.epf === true && !epfStopped;
  // EPF base: Admin Staff -> Salary payable (Bank gross); everyone else -> Paysheet salary. Capped at the wage ceiling (25,000 from Sep 2026).
  const epfBase = employee.category === "Admin Staff" ? bankGross
    : epfOn === "total" ? totalEarnings
    : epfOn === "payable" ? bankGross
    : paysheetSalary;
  // EPF / ESI can be typed over by hand (double-click the cell); empty = automatic. Same idea as the PT override.
  const epfOverridden = e.epf !== "" && e.epf != null;
  const esiOverridden = e.esi !== "" && e.esi != null;
  const epf = epfStopped ? 0 : epfOverridden ? r2(num(e.epf)) : epfApplies ? Math.round(Math.min(epfBase, epfCapFor(month)) * EPF_RATE) : 0;
  const esi = esiOverridden ? r2(num(e.esi)) : employee.esi === true && paysheetSalary <= ESI_PAYSHEET_LIMIT ? Math.ceil(r2(bankGross * ESI_RATE)) : 0; // any fraction rounds UP (74.1 -> 75); r2 first so 75.00000000000001 does not become 76
  const bank = r2(bankGross - pt - epf - esi);                // Bank = Bank gross - PT - EPF - ESI
  const cash = roundTo10(totalEarnings - bankGross - advance); // Cash = Total - Bank gross - Adv, nearest 10 (EPF / ESI already come off the bank amount)

  const totalDeductions = r2(advance + epf + esi + pt);      // Total deductions

  return {
    employeeId: employee.id,
    name: employee.name,
    group: employee.group || "",
    bankName: employee.bankName || "",
    accountNumber: employee.accountNumber || "",
    ifsc: employee.ifsc || "",
    gross, paysheetSalary, pastAge: tooOld, epfStopped,
    present: c.Present, halfDay: c["Half day"], medical: c.Medical || 0, hdLeave, leave: l, ls: lsShown, absent: c.Absent, lp,
    paidDays, earned, otHours, otAmt, hra, epf, esi, pt, ptOverridden, epfOverridden, esiOverridden, advance,
    totalEarnings, totalDeductions,
    perDay: r2(perDay), exactDays: exactDaysManual !== null ? exactDaysManual : r2(rawDays), exactDaysOverridden: exactDaysManual !== null, bankDays, bankDaysOverridden: bankDaysManual !== null, bankGross, payableOverridden, bank, cash,
    net: r2(bank + cash),                                      // total actually paid out (Bank + Cash)
  };
}

export const sumRows = (rows, key) => r2(rows.reduce((s, r) => s + num(r[key]), 0));

// ---------------- firestore ----------------
export function listenPayrollMonth(month, callback, onError) {
  return onSnapshot(
    doc(db, "payroll", month),
    (snap) => callback(snap.exists() ? snap.data() : null),
    onError
  );
}

export function savePayrollMonth(month, data) {
  return setDoc(doc(db, "payroll", month), data, { merge: true });
}

export function finalizeMonth(month, rows, byName) {
  return savePayrollMonth(month, {
    finalized: true, finalizedBy: byName, finalizedAt: serverTimestamp(), snapshot: rows,
  });
}

export function reopenMonth(month, byName) {
  return savePayrollMonth(month, {
    finalized: false, editedAfterFinalize: true, reopenedBy: byName, reopenedAt: serverTimestamp(),
  });
}

// map: employeeId -> { hra, advance, pt }
export function listenEntries(month, callback, onError) {
  const q = query(collection(db, "payrollEntries"), where("month", "==", month));
  return onSnapshot(
    q,
    (snap) => {
      const map = {};
      snap.forEach((d) => { map[d.data().employeeId] = d.data(); });
      callback(map);
    },
    onError
  );
}

export function saveEntry(month, employeeId, patch) {
  return setDoc(
    doc(db, "payrollEntries", `${month}_${employeeId}`),
    { month, employeeId, ...patch },
    { merge: true }
  );
}
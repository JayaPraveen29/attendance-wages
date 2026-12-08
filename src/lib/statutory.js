// lib/statutory.js — the EPF and ESI statements (built from the same figures as the Salaries paysheet).
//
// EPF statement (one line per employee on EPF):
//   Salary       = the employee's Paysheet salary (0 when there are no paid days at all in the month)
//   EPF Salary   = Salary, capped at the EPF wage ceiling (25,000)
//   EPF @ 12%    = EPF Salary x 12%, rounded UP to the next rupee (1722.24 -> 1723)
//   EPS @ 8.33%  = ROUND(EPF Salary x 8.33%)   (0 when "Pension (FPF 8.33%) not applicable" is ticked on the employee)
//   FPF @ 3.67%  = EPF @ 12% - EPS @ 8.33%   (above 58 years and kept on EPF: EPS @ 8.33% = 0 and this column = EPF @ 12%)
//   DAYS         = loss of pay days (working days - paid days)
// Totals block:
//   1  EPF (12% column total) + FPF @ 3.67% total
//   2  A/c No. 2   @ 0.50% on the total EPF Salary
//   3  A/c No. 10  @ 8.33% on the total EPF Salary of those with pension (= FPF @ 8.33% column total)
//   4  A/c No. 21  @ 0.50% on the total EPF Salary
// ESI statement (employees whose Paysheet salary is 21,000 or less):
//   Salary = Salary payable      ESI @ 0.75% = rounded UP to the next rupee      Days = paid days
//   Company contribution @ 3.25% of the total Salary       Total = ESI total + Company contribution
import { useEffect, useMemo, useState } from "react";
import { listenEmployees, isSeparateEmp } from "./employees";
import { listenAttendanceDetails, countsByEmployee, usesLeaveSanctioned } from "./attendance";
import {
  DEFAULT_WORKING_DAYS, computeRow, listenPayrollMonth, listenEntries,
  epfCapFor, ESI_PAYSHEET_LIMIT, ptForSalary,
} from "./payroll";
import { datesOfMonth, daysInMonth } from "./dates";

export const EPF_RATE_PCT = 0.12;
export const FPF_RATE = 0.0833;
export const ADMIN_RATE = 0.005;       // A/c No. 2 and A/c No. 21
export const ESI_EMPLOYER_RATE = 0.0325;

// Heading details per Group (blank = line left out). Fill the ST numbers here when you have them.
export const STATUTORY_COMPANIES = {
  SIEC: { name: "SIEC India Private Limited", epfId: "GRGNT0049434000", esiRegn: "62 00 035327 000 06 99" },
  ST: { name: "Standard Industrial Engineering Company", epfId: "", esiRegn: "" },
};
export const companyFor = (group) => STATUTORY_COMPANIES[String(group || "").trim().toUpperCase()] || (group ? { name: String(group).toUpperCase(), epfId: "", esiRegn: "" } : STATUTORY_COMPANIES.SIEC);
const ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V" };
export const unitRoman = (unit) => { const n = String(unit || "").match(/\d+/); return n ? (ROMAN[Number(n[0])] || n[0]) : ""; };

const STATUTORY_CATEGORIES = ["Workers", "Admin Staff", "Field Staff"];
const byCode = (a, b) =>
  String(a.code ?? "").localeCompare(String(b.code ?? ""), undefined, { numeric: true }) ||
  String(a.name ?? "").localeCompare(String(b.name ?? ""));
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (rows, k) => r2(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0));

// Loads the month's employees, attendance, entries and day boxes, and works out every employee's paysheet figures
export function useStatutoryData(month) {
  const [employees, setEmployees] = useState([]);
  const [attMap, setAttMap] = useState({});
  const [entries, setEntries] = useState({});
  const [payroll, setPayroll] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => listenEmployees((list) => setEmployees(list.filter((e) => !isSeparateEmp(e))), (e) => setError(e.message)), []); // Giri / Bihar are not in EPF / ESI / PT
  useEffect(() => {
    if (!month) return undefined;
    const days = datesOfMonth(month);
    const u1 = listenAttendanceDetails(days[0], days[days.length - 1], setAttMap, (e) => setError(e.message));
    const u2 = listenEntries(month, setEntries, (e) => setError(e.message));
    const u3 = listenPayrollMonth(month, setPayroll, (e) => setError(e.message));
    return () => { u1(); u2(); u3(); };
  }, [month]);

  const workingDays = payroll?.paysheetDays ?? DEFAULT_WORKING_DAYS;
  const actualDays = payroll?.actualDays ?? (month ? daysInMonth(month) : 30);

  const calcs = useMemo(() => {
    const statusMap = {};
    const otByEmp = {};
    Object.entries(attMap).forEach(([k, v]) => {
      statusMap[k] = v.status;
      if (v.status) { const id = k.slice(0, k.lastIndexOf("_")); otByEmp[id] = (otByEmp[id] || 0) + (Number(v.ot) || 0); }
    });
    const counts = countsByEmployee(statusMap);
    return employees
      .filter((e) => STATUTORY_CATEGORIES.includes(e.category))
      .filter((e) => e.active || (counts[e.id] && Object.values(counts[e.id]).some(Boolean)))
      .map((e) => {
        const calc = computeRow({
          employee: e, month, counts: counts[e.id], workingDays, payDays: actualDays,
          entry: { ...(entries[e.id] || {}), otHours: otByEmp[e.id] || 0 }, epfOn: "payable",
        });
        const staff = usesLeaveSanctioned(e);
        const paidShown = staff ? Math.min(calc.paidDays, workingDays) : (calc.bankDays ?? 0);
        return { employee: e, calc, paidDays: paidShown, lpDays: Math.max(0, workingDays - paidShown) };
      });
  }, [employees, attMap, entries, month, workingDays, actualDays]);

  return { employees, calcs, entries, month, workingDays, error };
}

// ---- EPF ----
// A hand-typed Days value (double-click on the report) is saved on the employee's payroll entry; "" / missing = automatic
const manualDays = (entry, key) => (entry && entry[key] !== undefined && entry[key] !== "" && entry[key] !== null && Number.isFinite(Number(entry[key])) ? Number(entry[key]) : null);

export function buildEpf(calcs, month, entries = {}) {
  const cap = epfCapFor(month);
  const rows = calcs
    .filter(({ calc, employee: e }) => e.epf === true && !calc.epfStopped && (calc.bankGross || 0) > 0)   // 58 years completed (and not ticked "Above 58 years EPF applicable"): not on the EPF statement; Salary payable = 0: person not shown (website, PDF and Excel all use these rows)
    .map(({ calc, employee: e, lpDays, paidDays }) => {
      const salary = paidDays > 0 ? calc.paysheetSalary || 0 : 0;
      const epfSalary = Math.min(calc.bankGross || 0, cap);   // EPF Salary = Salary payable, capped at the wage ceiling
      const epf12 = Math.ceil(r2(epfSalary * EPF_RATE_PCT));          // any fraction rounds UP (1722.24 -> 1723), as on the EPF statement
      const fpfExempt = e.fpfExempt === true;
      // "Above 58 years EPF applicable" ticked on the employee: no pension. EPS @ 8.33% is 0 and the "@ 3.67%" column
      // is a copy of the EPF @ 12% value.
      const above58 = e.epfAbove58 === true;   // the tick alone decides (the date of birth is not needed)
      const fpf833 = fpfExempt || above58 ? 0 : Math.round(epfSalary * FPF_RATE);
      const typed = manualDays(entries[e.id], "epfDays");
      return { id: e.id, code: e.code, name: e.name, uan: e.uan || "", salary, payable: calc.bankGross || 0, epfSalary, epf12, fpf833, fpf367: above58 ? epf12 : epf12 - fpf833, days: typed ?? lpDays, daysManual: typed !== null, fpfExempt, above58 };
    })
    .sort(byCode)
    .map((r, i) => ({ ...r, sno: i + 1 }));
  const t = { salary: sum(rows, "salary"), payable: sum(rows, "payable"), epfSalary: sum(rows, "epfSalary"), epf12: sum(rows, "epf12"), fpf833: sum(rows, "fpf833"), fpf367: sum(rows, "fpf367") };
  const pensionBase = r2(rows.filter((r) => !r.fpfExempt && !r.above58).reduce((s, r) => s + r.epfSalary, 0));
  const a1 = t.epf12 + t.fpf367;
  const a2 = Math.round(t.epfSalary * ADMIN_RATE);
  const a10 = t.fpf833;
  const a21 = Math.round(t.epfSalary * ADMIN_RATE);
  return { rows, totals: t, accounts: { epf: t.epf12, fpf: t.fpf367, a1, a2Base: t.epfSalary, a2, a10Base: pensionBase, a10, a21Base: t.epfSalary, a21, grand: a1 + a2 + a10 + a21 } };
}

// ---- ESI ----
export function buildEsi(calcs, entries = {}) {
  const rows = calcs
    .filter(({ calc, employee: e }) => e.esi === true && !calc.pastAge && calc.paysheetSalary <= ESI_PAYSHEET_LIMIT)
    .map(({ calc, employee: e, paidDays }) => {
      const typed = manualDays(entries[e.id], "esiDays");
      return { id: e.id, code: e.code, name: e.name, esiNo: e.esiNo || "", salary: calc.bankGross || 0, esi: calc.esi || 0, days: typed ?? paidDays, daysManual: typed !== null };
    })
    .sort(byCode)
    .map((r, i) => ({ ...r, sno: i + 1 }));
  const salary = sum(rows, "salary");
  const esi = sum(rows, "esi");
  const company = Math.round(salary * ESI_EMPLOYER_RATE);
  return { rows, totals: { salary, esi }, company, grand: esi + company };
}

// ---- Professional tax ----
// One line per employee who pays PT (PT above 0).
//   Paysheet salary = the Statutory salary on the employee (or the Actual / Gross salary when that is blank), as on the Paysheet report
//   PT              = the slab amount for that Paysheet salary only (ptForSalary in lib/payroll.js); 0 when there are no paid days
export function buildPt(calcs) {
  const rows = calcs
    .map(({ calc, employee: e, paidDays }) => {
      const salary = calc.paysheetSalary || 0;
      return { id: e.id, code: e.code, name: e.name, salary, pt: e.ptApplicable === true && (calc.bankGross || 0) > 0 ? ptForSalary(salary) : 0 };
    })
    .filter((r) => r.pt > 0)
    .sort(byCode)
    .map((r, i) => ({ ...r, sno: i + 1 }));
  return { rows, totals: { salary: sum(rows, "salary"), pt: sum(rows, "pt") } };
}
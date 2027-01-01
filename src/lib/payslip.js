// lib/payslip.js — turns one employee's month into payslip lines (earnings, deductions, net).
// Uses the same rules as the Salaries page: Workers (and other staff) through computeRow,
// Casuals and Directors with their own simple rules.

import { computeRow, PAY_DIVISOR, OT_HOURS_PER_DAY } from "./payroll";

const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? 0 : Number(v));
const roundTo10 = (n) => Math.round(n / 10) * 10;

// -> { daysLabel, earnings: [{label, amount}], deductions: [{label, amount}], gross, totalDeductions, net }
export function buildPayslip({ employee: e, counts, otHours, entry, workingDays, actualDays, snapshotRow, month, monthlyDivisor = PAY_DIVISOR }) {
  const c = counts || { Present: 0, "Half day": 0, Leave: 0, Absent: 0 };

  if (e.category === "Directors") {
    const income = num(e.grossSalary);
    const tds = num(entry?.tds);
    const others = num(entry?.others);                       // typed on the Directors paysheet; shown on the payslip's last deduction line
    return {
      daysLabel: "",
      paysheetSalary: income,
      lines: { basic: income, incentive: 0, other: 0, pt: 0, esi: 0, epf: 0, tds, advance: 0, others },
      earnings: [{ label: "Income", amount: income }],
      deductions: [{ label: "TDS", amount: tds }, { label: "Others", amount: others }],
      gross: income, totalDeductions: tds + others, net: income - tds - others,
    };
  }

  if (e.category === "Casuals") {
    const isDaily = num(e.daySalary) > 0;
    const rate = isDaily ? num(e.daySalary) : (num(e.monthlySalary) > 0 ? num(e.monthlySalary) : num(e.grossSalary));
    const dayRate = isDaily ? rate : rate / monthlyDivisor;
    const days = c.Present + 0.5 * c["Half day"] + 0.5 * (c.Medical || 0); // Medical = 50%
    const ot = entry?.casualOt !== undefined && entry?.casualOt !== "" ? num(entry.casualOt) : num(otHours);
    const dAmt = Math.round(dayRate * days);
    const otAmt = Math.round((dayRate / OT_HOURS_PER_DAY) * ot);
    const total = roundTo10(dAmt + otAmt);
    const earnings = [
      { label: `Days (${days} × ${rate})`, amount: dAmt },
      { label: `Overtime (${ot} hrs)`, amount: otAmt },
    ];
    if (total !== dAmt + otAmt) earnings.push({ label: "Rounding", amount: total - dAmt - otAmt });
    return {
      daysLabel: `${days} days`,
      paysheetSalary: rate,
      lines: { basic: dAmt, incentive: otAmt, other: total - dAmt - otAmt, pt: 0, esi: 0, epf: 0, tds: 0, advance: 0 },
      earnings, deductions: [], gross: total, totalDeductions: 0, net: total,
    };
  }

  // Workers and every other category
  const r = snapshotRow || computeRow({
    employee: e, month, counts: c, workingDays, payDays: actualDays,
    entry: { ...(entry || {}), otHours: num(otHours) },
    epfOn: "payable", // EPF on Salary payable, the same way as every Salaries report and the EPF statement
  });
  const earnings = [
    { label: `Salary (${r.paidDays} days)`, amount: r.earned },
    { label: `Overtime (${r.otHours} hrs)`, amount: r.otAmt },
  ];
  const rounding = r.totalEarnings - r.earned - r.otAmt;
  if (rounding) earnings.push({ label: "Rounding", amount: rounding });
  const deductions = [
    { label: "PT", amount: r.pt },
    { label: "EPF", amount: r.epf },
    { label: "ESI", amount: r.esi },
    { label: "Advance", amount: r.advance },
  ];
  const totalDeductions = deductions.reduce((t, d) => t + num(d.amount), 0);
  // Workers: Total Earnings = Basic Salary (Salary payable) shown above; everyone else keeps the paysheet Total
  const grossShown = e.category === "Workers" ? (r.bankGross ?? r.earned) : r.totalEarnings;
  return {
    daysLabel: `${r.paidDays} days`,
    // "Salary" shown on the payslip next to the pay period = the Paysheet salary of the paysheet (computeRow's paysheetSalary)
    paysheetSalary: r.paysheetSalary ?? (num(e.statutorySalary) > 0 ? num(e.statutorySalary) : num(e.actualSalary) > 0 ? num(e.actualSalary) : num(e.grossSalary)),
    // the fixed lines of the printed payslip form
    lines: { basic: e.category === "Workers" ? (r.bankGross ?? r.earned) : r.earned, incentive: r.otAmt, other: rounding, // Workers: Basic Salary = Salary payable of the wages paysheet; Incentive / Other are shown as "-" on the form until they are sorted out
            pt: r.pt, esi: r.esi, epf: r.epf, tds: 0, advance: r.advance },
    earnings, deductions,
    gross: grossShown, totalDeductions, net: grossShown - totalDeductions,
  };
}
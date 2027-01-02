// lib/sectionTotals.js — "All employees" report: adds "Total of <Unit>" after each unit's tables, and an Abstract and a Grand total at the end.
//
//   sections: [{ title, report, unit, columns, rows, totalHeaders }]
//   The added tables have summary: true (they are already totals, so they get no Sub-total row of their own).

// Columns added up in "Total of <Unit>" (only those that the unit's tables really have)
const UNIT_HEADERS = ["Paysheet salary", "Salary payable", "ADV", "EPF", "ESI", "PT", "Total deductions", "Bank transfer"];

const r2 = (n) => Math.round(n * 100) / 100;
const sum = (rows, value) => r2(rows.reduce((t, r) => t + (Number(value(r)) || 0), 0));

// blank first column + label column, so the text lines up under S.No / Name
const LABEL_COLUMNS = [
  { header: "", value: () => "" },
  { header: "Particulars", value: (r) => r.label },
];

function unitTotal(unit, tables) {
  const row = { employeeId: `total-${unit}`, label: `Total of ${unit}` };
  const headers = UNIT_HEADERS.filter((h) => tables.some((s) => s.columns.some((c) => c.header === h)));
  headers.forEach((h) => {
    row[h] = r2(tables.reduce((t, s) => {
      const col = s.columns.find((c) => c.header === h);
      return col ? t + sum(s.rows, col.value) : t;
    }, 0));
  });
  return {
    title: `Total of ${unit}`, summary: true, totalHeaders: [], rows: [row],
    columns: [...LABEL_COLUMNS, ...headers.map((h) => ({ header: h, value: (r) => r[h] }))],
  };
}

// S.No + label column for the Abstract and the Grand total
const NUMBERED_COLUMNS = [
  { header: "S.No", value: (r) => r.sno },
  { header: "Particulars", value: (r) => r.label },
];

// Abstract (gross and net salary) and Grand total (net payable) of everyone in the report, each person counted ONCE:
//   Workers are taken from "Wages - Combined" (Bank + Cash). The unit "Workers" tables show the same people again
//   (bank part only), so they are not added a second time. A Worker cum Admin's Admin row is never added: that person counts under Workers only.
//   Gross salary (before deductions): Directors = Income, Admin / Field = Salary payable, Workers = Total,
//   Casuals and the separate groups = Total (nothing is deducted there).
function summaryTables(sections) {
  const rowsOf = (report) => sections.filter((s) => s.report === report).flatMap((s) => s.rows);
  const workers = rowsOf("abs");
  const admin = rowsOf("adminPaysheet").filter((r) => !String(r.employeeId).endsWith("__admin"));   // Worker cum Admin: counted under Workers only
  const directors = rowsOf("directors"), field = rowsOf("fieldPaysheet"), casuals = rowsOf("casuals");
  const separate = sections.filter((s) => String(s.report).startsWith("sep:"));
  const total = (r) => r.total;
  const bankNet = (r) => r.bank ?? r.net;

  // ---- Abstract: [label, gross, net] ----
  const abstract = [
    ["Directors", sum(directors, (r) => r.income), sum(directors, total)],
    ["Admin Staff", sum(admin, (r) => r.bankGross), sum(admin, bankNet)],
    ["Field Staff", sum(field, (r) => r.bankGross), sum(field, bankNet)],
    ["Workers", sum(workers, (r) => r.totalEarnings), sum(workers, (r) => r.net)],
    ["Casuals", sum(casuals, total), sum(casuals, total)],
    ...separate.map((s) => [s.title, sum(s.rows, total), sum(s.rows, total)]),
  ];

  // ---- Grand total: [label, net payable], Workers split into Bank and Cash ----
  const lines = [
    ["Directors", sum(directors, total)],
    ["Admin Staff", sum(admin, bankNet)],
    ["Field Staff", sum(field, bankNet)],
    ["Workers (Bank)", sum(workers, (r) => r.bank)],
    ["Workers (Cash)", sum(workers, (r) => r.cash)],
    ["Casuals", sum(casuals, total)],
    ...separate.map((s) => [s.title, sum(s.rows, total)]),
  ];

  const table = (title, amountColumns, rows) => ({
    title, summary: true, totalHeaders: [],
    rows: rows.map((r, i) => ({ employeeId: `${title}-${i}`, ...r })),
    columns: [...NUMBERED_COLUMNS, ...amountColumns],
  });
  const add = (list, i) => r2(list.reduce((t, l) => t + l[i], 0));

  return [
    table("Abstract",
      [{ header: "Gross salary", value: (r) => r.gross }, { header: "Net salary", value: (r) => r.net }],
      [
        ...abstract.map(([label, gross, net], i) => ({ sno: i + 1, label, gross, net })),
        { sno: "", label: "Total", gross: add(abstract, 1), net: add(abstract, 2) },
      ]),
    table("Grand total",
      [{ header: "Net payable", value: (r) => r.amount }],
      [
        ...lines.map(([label, amount], i) => ({ sno: i + 1, label, amount })),
        { sno: "", label: "Grand total", amount: add(lines, 1) },
      ]),
  ];
}

export function addTotals(sections) {
  const out = [];
  sections.forEach((s, i) => {
    out.push(s);
    if (s.unit && sections[i + 1]?.unit !== s.unit) {
      const tables = sections.filter((x) => x.unit === s.unit);
      if (tables.some((x) => x.rows.length)) out.push(unitTotal(s.unit, tables));
    }
  });
  if (sections.some((s) => s.rows.length)) out.push(...summaryTables(sections));
  return out;
}
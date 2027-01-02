// lib/sectionTotals.js — "All employees" report: adds "Total of <Unit>" after each unit's tables and a Grand total at the end.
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

// Net payable of everyone in the report, each person counted ONCE:
//   Workers are taken from "Wages - Combined" (Bank and Cash, one line each). The unit "Workers" tables show the same people again
//   (bank part only), so they are not added a second time. The same goes for a Worker cum Admin's Admin row.
function grandTotal(sections) {
  const rowsOf = (report) => sections.filter((s) => s.report === report).flatMap((s) => s.rows);
  const workers = rowsOf("abs");
  const workerIds = new Set(workers.map((r) => r.employeeId));
  const admin = rowsOf("adminPaysheet").filter((r) => !workerIds.has(String(r.employeeId).replace("__admin", "")));
  const net = (r) => r.bank ?? r.net;

  const lines = [
    ["Directors", sum(rowsOf("directors"), (r) => r.total)],
    ["Admin Staff", sum(admin, net)],
    ["Field Staff", sum(rowsOf("fieldPaysheet"), net)],
    ["Workers (Bank)", sum(workers, (r) => r.bank)],
    ["Workers (Cash)", sum(workers, (r) => r.cash)],
    ["Casuals", sum(rowsOf("casuals"), (r) => r.total)],
    ...sections.filter((s) => String(s.report).startsWith("sep:")).map((s) => [s.title, sum(s.rows, (r) => r.total)]),
  ];
  lines.push(["Grand total", r2(lines.reduce((t, [, amount]) => t + amount, 0))]);
  return {
    title: "Grand total", summary: true, totalHeaders: [],
    rows: lines.map(([label, amount]) => ({ employeeId: `grand-${label}`, label, amount })),
    columns: [...LABEL_COLUMNS, { header: "Net payable", value: (r) => r.amount }],
  };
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
  if (sections.some((s) => s.rows.length)) out.push(grandTotal(sections));
  return out;
}
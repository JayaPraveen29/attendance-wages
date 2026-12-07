// pages/Epf/Epf.jsx — EPF statement for the month (same figures as the Salaries paysheet; see lib/statutory.js for the rules)
import { useMemo, useState } from "react";
import { thisMonth, monthLabel } from "../../lib/dates";
import { useStatutoryData, buildEpf, companyFor } from "../../lib/statutory";
import { exportStatutoryXlsx, exportStatutoryPdf } from "../../lib/exportStatutory";
import DaysCell from "../../components/DaysCell";
import { saveEntry } from "../../lib/payroll";
import StaffFilters, { NO_FILTER, matchesFilter } from "../../components/StaffFilters";
import "../Salaries/Salaries.css";

const inr = (n) => Number(n || 0).toLocaleString("en-IN");

export default function Epf() {
  const [month, setMonth] = useState(thisMonth());
  const [filters, setFilters] = useState(NO_FILTER);
  const [error, setError] = useState("");
  const { employees, calcs, entries, error: loadError } = useStatutoryData(month);

  const { rows, totals, accounts } = useMemo(
    () => buildEpf(calcs.filter(({ employee }) => matchesFilter(employee, filters)), month, entries),
    [calcs, filters, month, entries],
  );
  const co = companyFor(filters.group);
  const headLines = [
    co.name,
    `E P F Statement for the month of ${monthLabel(month).toUpperCase()}`,
    co.epfId ? `Establishment ID: ${co.epfId}` : "",
  ].filter(Boolean);

  const a = accounts;
  const columns = [
    { header: "S.No", value: (r) => r.sno, align: "left" },
    { header: "Name of\nEmployee", value: (r) => r.name, align: "left" },
    { header: "UAN\nNo", value: (r) => r.uan, align: "left" },
    { header: "Salary\npayable", value: (r) => r.payable },
    { header: "EPF\nSalary", value: (r) => r.epfSalary },
    { header: "EPF\n@ 12%", value: (r) => r.epf12 },
    { header: "EPS\n@ 8.33%", value: (r) => r.fpf833 },
    { header: "FPF\n@ 3.67%", value: (r) => r.fpf367 },
    { header: "DAYS", value: (r) => r.days },
  ];
  const totalsRow = ["", "", "", totals.payable, totals.epfSalary, totals.epf12, totals.fpf833, totals.fpf367, ""];
  // lines under the totals, laid out under the table columns (label | Rs. base under UAN | amounts under EPF @ 12% / EPS @ 8.33%)
  const blocks = [
    { cells: ["1", "EPF", "", "", "", a.epf, "", "", ""] },
    { cells: ["", "EPS", "", "", "", a.fpf, a.a1, "", ""] },
    { cells: ["2", "A/c No. 2 @ 0.50% on Rs.", a.a2Base, "", "", "", a.a2, "", ""] },
    { cells: ["3", "A/c No. 10 @ 8.33% on Rs.", a.a10Base, "", "", "", a.a10, "", ""] },
    { cells: ["4", "A/c No. 21 @ 0.50% on Rs.", a.a21Base, "", "", "", a.a21, "", ""] },
    { cells: ["", "Total", "", "", "", "", a.grand, "", ""], bold: true },
  ];
  const spec = { headLines, columns, rows, totals: totalsRow, blocks };
  const saveDays = (id, n) => saveEntry(month, id, { epfDays: n }).catch((e) => setError(e.message));
  const run = (fn, ext) => async () => { try { await fn(spec, `epf-${month}.${ext}`); } catch (e) { setError(e.message); } };

  return (
    <div className="page">
      <h1 className="no-print">EPF</h1>
      {(error || loadError) && <div className="msg error">{error || loadError}</div>}
      <div className="toolbar no-print">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <StaffFilters employees={employees} value={filters} onChange={setFilters} />
        <button className="btn secondary" onClick={run(exportStatutoryPdf, "pdf")} disabled={!rows.length}>Download PDF</button>
        <button className="btn secondary" onClick={run(exportStatutoryXlsx, "xlsx")} disabled={!rows.length}>Export Excel</button>
      </div>

      <div className="company-head">
        {headLines.map((l, i) => <div key={l} className={i === 0 ? "company-name" : ""} style={i > 0 ? { fontWeight: 600 } : undefined}>{l}</div>)}
      </div>

      <div className="table-wrap">
        <table className="data pay">
          <thead>
            <tr>
              <th>S.No</th><th>Name of Employee</th><th>UAN No</th>
              <th className="num">Salary payable</th><th className="num">EPF Salary</th><th className="num">EPF @ 12%</th>
              <th className="num">EPS @ 8.33%</th><th className="num">FPF @ 3.67%</th><th className="num">DAYS</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.sno}</td><td>{r.name}</td><td>{r.uan || "—"}</td>
                <td className="num">{inr(r.payable)}</td><td className="num">{inr(r.epfSalary)}</td><td className="num">{inr(r.epf12)}</td>
                <td className="num">{inr(r.fpf833)}</td><td className="num">{inr(r.fpf367)}</td><td className="num"><DaysCell value={r.days} manual={r.daysManual} onSave={(n) => saveDays(r.id, n)} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="empty">No employees on EPF for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3}>Total ({rows.length})</td>
                <td className="num">{inr(totals.payable)}</td><td className="num">{inr(totals.epfSalary)}</td><td className="num">{inr(totals.epf12)}</td>
                <td className="num">{inr(totals.fpf833)}</td><td className="num">{inr(totals.fpf367)}</td><td></td>
              </tr>
              {blocks.map((b, i) => (
                <tr key={i} style={b.bold ? { fontWeight: 700 } : undefined}>
                  {b.cells.map((c, j) => <td key={j} className={j >= 2 ? "num" : ""}>{c === "" ? "" : j >= 2 ? inr(c) : c}</td>)}
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </div>

    </div>
  );
}
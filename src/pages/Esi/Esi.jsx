// pages/Esi/Esi.jsx — ESI statement for the month (employees with Paysheet salary up to 21,000; see lib/statutory.js)
import { useMemo, useState } from "react";
import { thisMonth, monthLabel } from "../../lib/dates";
import { useStatutoryData, buildEsi, companyFor, unitRoman } from "../../lib/statutory";
import { exportStatutoryXlsx, exportStatutoryPdf } from "../../lib/exportStatutory";
import DaysCell from "../../components/DaysCell";
import { saveEntry } from "../../lib/payroll";
import StaffFilters, { NO_FILTER, matchesFilter } from "../../components/StaffFilters";
import "../Salaries/Salaries.css";

const inr = (n) => Number(n || 0).toLocaleString("en-IN");

export default function Esi() {
  const [month, setMonth] = useState(thisMonth());
  const [filters, setFilters] = useState(NO_FILTER);
  const [error, setError] = useState("");
  const { employees, calcs, entries, error: loadError } = useStatutoryData(month);

  const { rows, totals, company, grand } = useMemo(
    () => buildEsi(calcs.filter(({ employee }) => matchesFilter(employee, filters)), entries),
    [calcs, filters, entries],
  );
  const co = companyFor(filters.group);
  const unit = unitRoman(filters.unit);
  const headLines = [
    `${co.name}${unit ? ` - UNIT ${unit}` : ""}`,
    `ESI statement for the month of - ${monthLabel(month).toUpperCase()}`,
    co.esiRegn ? `REGN.NO: ${co.esiRegn}` : "",
  ].filter(Boolean);

  const columns = [
    { header: "S No.", value: (r) => r.sno, align: "left" },
    { header: "Name of\nEmployee", value: (r) => r.name, align: "left" },
    { header: "A/c No.", value: (r) => r.esiNo, align: "left" },
    { header: "Salary", value: (r) => r.salary },
    { header: "ESI\n@ 0.75%", value: (r) => r.esi },
    { header: "Days", value: (r) => r.days },
  ];
  const totalsRow = ["", "", "", totals.salary, totals.esi, ""];
  const blocks = [
    { cells: ["", "", "Company Contribution", "3.25%", company, ""] },
    { cells: ["", "", "", "Total", grand, ""], bold: true },
  ];
  const spec = { headLines, columns, rows, totals: totalsRow, blocks, pdfWidths: [11, 50, 30, 22, 22, 15] }; // compact PDF table (mm per column)
  const saveDays = (id, n) => saveEntry(month, id, { esiDays: n }).catch((e) => setError(e.message));
  const run = (fn, ext) => async () => { try { await fn(spec, `esi-${month}.${ext}`); } catch (e) { setError(e.message); } };

  return (
    <div className="page">
      <h1 className="no-print">ESI</h1>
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
              <th>S No.</th><th>Name of Employee</th><th>A/c No.</th>
              <th className="num">Salary</th><th className="num">ESI @ 0.75%</th><th className="num">Days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.sno}</td><td>{r.name}</td><td>{r.esiNo || "—"}</td>
                <td className="num">{inr(r.salary)}</td><td className="num">{inr(r.esi)}</td><td className="num"><DaysCell value={r.days} manual={r.daysManual} onSave={(n) => saveDays(r.id, n)} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="empty">No employees on ESI for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3}>Total ({rows.length})</td>
                <td className="num">{inr(totals.salary)}</td><td className="num">{inr(totals.esi)}</td><td></td>
              </tr>
              <tr><td colSpan={2}></td><td className="num">Company Contribution</td><td className="num">3.25%</td><td className="num">{inr(company)}</td><td></td></tr>
              <tr><td colSpan={3}></td><td className="num"><strong>Total</strong></td><td className="num"><strong>{inr(grand)}</strong></td><td></td></tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

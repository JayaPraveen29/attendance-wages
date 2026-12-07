// pages/ProfessionalTax/ProfessionalTax.jsx — Professional tax statement for the month.
// Shows the Paysheet salary and the PT worked out on that salary only (slabs: lib/payroll.js ptForSalary).
import { useMemo, useState } from "react";
import { thisMonth, monthLabel } from "../../lib/dates";
import { useStatutoryData, buildPt, companyFor, unitRoman } from "../../lib/statutory";
import { exportStatutoryXlsx, exportStatutoryPdf } from "../../lib/exportStatutory";
import StaffFilters, { NO_FILTER, matchesFilter } from "../../components/StaffFilters";
import "../Salaries/Salaries.css";

const inr = (n) => Number(n || 0).toLocaleString("en-IN");

export default function ProfessionalTax() {
  const [month, setMonth] = useState(thisMonth());
  const [filters, setFilters] = useState(NO_FILTER);
  const [error, setError] = useState("");
  const { employees, calcs, error: loadError } = useStatutoryData(month);

  const { rows, totals } = useMemo(
    () => buildPt(calcs.filter(({ employee }) => matchesFilter(employee, filters))),
    [calcs, filters],
  );
  const co = companyFor(filters.group);
  const unit = unitRoman(filters.unit);
  const headLines = [
    `${co.name}${unit ? ` - UNIT ${unit}` : ""}`,
    `Professional Tax statement for the month of - ${monthLabel(month).toUpperCase()}`,
  ];

  const columns = [
    { header: "S No.", value: (r) => r.sno, align: "left" },
    { header: "Name of\nEmployee", value: (r) => r.name, align: "left" },
    { header: "Paysheet\nSalary", value: (r) => r.salary },
    { header: "PT", value: (r) => r.pt },
  ];
  const spec = { headLines, columns, rows, totals: ["", "", totals.salary, totals.pt], blocks: [], pdfWidths: [12, 62, 28, 20] }; // compact PDF table (mm per column)
  const run = (fn, ext) => async () => { try { await fn(spec, `professional-tax-${month}.${ext}`); } catch (e) { setError(e.message); } };

  return (
    <div className="page">
      <h1 className="no-print">Professional tax</h1>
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
              <th>S No.</th><th>Name of Employee</th>
              <th className="num">Paysheet Salary</th><th className="num">PT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.sno}</td><td>{r.name}</td>
                <td className="num">{inr(r.salary)}</td><td className="num">{inr(r.pt)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="empty">No professional tax for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>Total ({rows.length})</td>
                <td className="num">{inr(totals.salary)}</td><td className="num">{inr(totals.pt)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
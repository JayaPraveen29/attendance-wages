// pages/GiriBihar/GiriBihar.jsx — paysheet for the Groups "Giri" and "Bihar".
// These two groups are reported ONLY here: they are left out of Salaries, EPF, ESI, Professional tax and Payslip
// (see isSeparateEmp in lib/employees.js). The table is the same as the Casuals paysheet:
//   S.No, Name, Rate, Days, OT, D.Amt, OT Amt, Total
//   Rate   = day salary, else monthly salary, else the salary entered on the employee
//   Days   = Present (a half day counts as 0.5); Leave and Holiday are not counted
//   OT     = OT hours: typed here (double-click), otherwise the OT hours from Attendance
//   D.Amt  = day rate x Days     OT Amt = day rate / 8 x OT     Total = D.Amt + OT Amt, rounded to the nearest 10
//            (day rate = Rate, or Rate / 30 when the Rate is a monthly salary)
import { useEffect, useMemo, useState } from "react";
import { listenEmployees, isSeparateEmp, SEPARATE_GROUPS } from "../../lib/employees";
import { listenAttendanceDetails, countsByEmployee } from "../../lib/attendance";
import { PAY_DIVISOR, OT_HOURS_PER_DAY, sumRows, listenEntries, saveEntry } from "../../lib/payroll";
import { thisMonth, datesOfMonth, monthLabel } from "../../lib/dates";
import { exportXlsx, exportPdf } from "../../lib/exportFile";
import "../Salaries/Salaries.css";

const inr = (n) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const byCode = (a, b) =>
  String(a.code ?? "").localeCompare(String(b.code ?? ""), undefined, { numeric: true }) ||
  String(a.name ?? "").localeCompare(String(b.name ?? ""));
const ALL = "All";

const COLUMNS = [
  { header: "S.No", value: (r) => r.sno },
  { header: "Name", value: (r) => r.name },
  { header: "Rate", value: (r) => r.rate },
  { header: "Days", value: (r) => r.days },
  { header: "OT", value: (r) => r.ot },
  { header: "D.Amt", value: (r) => r.dAmt },
  { header: "OT Amt", value: (r) => r.otAmt },
  { header: "Total", value: (r) => r.total },
];

export default function GiriBihar() {
  const [month, setMonth] = useState(thisMonth());
  const [group, setGroup] = useState(SEPARATE_GROUPS[0]);
  const [employees, setEmployees] = useState([]);
  const [attMap, setAttMap] = useState({});
  const [entries, setEntries] = useState({});
  const [drafts, setDrafts] = useState({});
  const [editCell, setEditCell] = useState(null); // id of the OT cell unlocked by double-click
  const [notice, setNotice] = useState({ type: "", text: "" });
  const fail = (e) => setNotice({ type: "error", text: e.message });

  useEffect(() => listenEmployees((list) => setEmployees(list.filter(isSeparateEmp)), fail), []);
  useEffect(() => {
    if (!month) return undefined;
    setDrafts({});
    const days = datesOfMonth(month);
    const u1 = listenAttendanceDetails(days[0], days[days.length - 1], setAttMap, fail);
    const u2 = listenEntries(month, setEntries, fail);
    return () => { u1(); u2(); };
  }, [month]);

  const counts = useMemo(() => {
    const statusMap = {};
    Object.entries(attMap).forEach(([k, v]) => { statusMap[k] = v.status; });
    return countsByEmployee(statusMap);
  }, [attMap]);
  // OT hours come from the Attendance page (only on marked days, same as the Casuals paysheet)
  const otByEmp = useMemo(() => {
    const out = {};
    Object.entries(attMap).forEach(([k, v]) => {
      if (!v.status) return;
      const id = k.slice(0, k.lastIndexOf("_"));
      out[id] = (out[id] || 0) + (Number(v.ot) || 0);
    });
    return out;
  }, [attMap]);

  const rows = useMemo(() => (
    employees
      .filter((e) => group === ALL || String(e.group).trim().toLowerCase() === group.toLowerCase())
      .filter((e) => e.active || (counts[e.id] && Object.values(counts[e.id]).some(Boolean)))
      .sort(byCode)
      .map((e) => {
        const c = counts[e.id] || { Present: 0, "Half day": 0, Leave: 0, Absent: 0 };
        const m = { ...(entries[e.id] || {}), ...(drafts[e.id] || {}) };
        const isDaily = Number(e.daySalary) > 0;
        const rate = isDaily ? Number(e.daySalary)
          : Number(e.monthlySalary) > 0 ? Number(e.monthlySalary)
          : Number(e.actualSalary) > 0 ? Number(e.actualSalary) : Number(e.grossSalary) || 0;
        const dayRate = isDaily ? rate : rate / PAY_DIVISOR;
        const days = c.Present + 0.5 * c["Half day"] + 0.5 * (c["HD Leave"] || 0);
        const ot = m.casualOt !== undefined && m.casualOt !== "" ? Number(m.casualOt) || 0 : (otByEmp[e.id] || 0);
        const dAmt = Math.round(dayRate * days);
        const otAmt = Math.round((dayRate / OT_HOURS_PER_DAY) * ot);
        return { employeeId: e.id, name: e.name, rate, days, ot, dAmt, otAmt, total: Math.round((dAmt + otAmt) / 10) * 10 };
      })
      .filter((r) => r.total !== 0)                               // nothing earned -> not listed
      .map((r, i) => ({ ...r, sno: i + 1 }))
  ), [employees, group, counts, otByEmp, entries, drafts]);
  const total = (k) => sumRows(rows, k);

  const setDraft = (id, k, v) => setDrafts((d) => ({ ...d, [id]: { ...(d[id] || {}), [k]: v } }));
  const commit = async (id, k) => {
    const v = drafts[id]?.[k];
    if (v === undefined) return;
    try {
      await saveEntry(month, id, { [k]: v === "" ? 0 : Number(v) });
      setDrafts((d) => { const n = { ...d, [id]: { ...d[id] } }; delete n[id][k]; return n; });
    } catch (e) { fail(e); }
  };

  const title = group === ALL ? "Giri & Bihar paysheet" : `${group} paysheet`;
  const exportOpts = () => ({
    title, monthText: `Wages for the month of ${monthLabel(month)}`, group: group === ALL ? "Giri & Bihar" : group, unit: "All",
    orientation: "portrait", columns: COLUMNS, rows,
  });
  const fileName = (ext) => `${group === ALL ? "giri-bihar" : group.toLowerCase()}-paysheet-${month}.${ext}`;
  const exportExcel = async () => { try { await exportXlsx(exportOpts(), fileName("xlsx")); } catch (e) { fail(e); } };
  const downloadPdf = async () => { try { await exportPdf(exportOpts(), fileName("pdf")); } catch (e) { fail(e); } };

  // OT cell: double-click to edit
  const otCell = (r) => {
    if (editCell === r.employeeId) {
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
      <span className="adv-cell" title="Double-click to edit" onDoubleClick={() => setEditCell(r.employeeId)}>
        {inr(r.ot)}
      </span>
    );
  };

  return (
    <div className="page">
      <h1 className="no-print">Giri &amp; Bihar</h1>
      {notice.text && <div className={`msg ${notice.type} no-print`}>{notice.text}</div>}

      <div className="toolbar no-print">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <label className="field">Group
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            {SEPARATE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            <option value={ALL}>Giri &amp; Bihar (both)</option>
          </select>
        </label>
        <button className="btn secondary" onClick={downloadPdf} disabled={!rows.length}>Download PDF</button>
        <button className="btn secondary" onClick={exportExcel} disabled={!rows.length}>Export Excel</button>
      </div>

      <h2 className="print-only">{title} — {monthLabel(month)}</h2>

      <div className="table-wrap">
        <table className="data pay">
          <thead>
            <tr>
              <th>S.No</th><th>Name</th>
              <th className="num">Rate</th><th className="num">Days</th><th className="num">OT</th>
              <th className="num">D.Amt</th><th className="num">OT Amt</th><th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employeeId}>
                <td>{r.sno}</td><td>{r.name}</td>
                <td className="num">{inr(r.rate)}</td>
                <td className="num">{inr(r.days)}</td>
                <td className="num">{otCell(r)}</td>
                <td className="num">{inr(r.dAmt)}</td>
                <td className="num">{inr(r.otAmt)}</td>
                <td className="num"><strong>{inr(r.total)}</strong></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="empty">No {group === ALL ? "Giri / Bihar" : group} employees to show for this month yet.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3}>Total ({rows.length})</td>
                <td className="num">{inr(total("days"))}</td>
                <td className="num">{inr(total("ot"))}</td>
                <td className="num">{inr(total("dAmt"))}</td>
                <td className="num">{inr(total("otAmt"))}</td>
                <td className="num">{inr(total("total"))}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

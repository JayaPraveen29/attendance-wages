// pages/AttendanceReports/ActualAttendance.jsx
// Actual attendance = exactly what was entered on the Attendance page, shown for a whole month:
// one row per employee, one column per day, with P / L / A / OT totals.
import { useEffect, useMemo, useState } from "react";
import { listenEmployees } from "../../lib/employees";
import { listenAttendanceDetails, STATUS_SHORT, calcStatus } from "../../lib/attendance";
import { thisMonth, datesOfMonth, monthLabel } from "../../lib/dates";
import { exportXlsx, exportPdf } from "../../lib/exportFile";
import EmployeePicker, { NO_PICK, pickEmployees } from "../../components/EmployeePicker";
import "../Attendance/Attendance.css";

const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const byCode = (a, b) =>
  String(a.code ?? "").localeCompare(String(b.code ?? ""), undefined, { numeric: true }) ||
  String(a.name ?? "").localeCompare(String(b.name ?? ""));

export default function ActualAttendance() {
  const [employees, setEmployees] = useState([]);
  const [pick, setPick] = useState(NO_PICK);
  const [month, setMonth] = useState(thisMonth());
  const [map, setMap] = useState({});
  const [error, setError] = useState("");

  useEffect(() => listenEmployees(setEmployees, (e) => setError(e.message)), []);
  useEffect(() => {
    if (!month) return undefined;
    const d = datesOfMonth(month);
    return listenAttendanceDetails(d[0], d[d.length - 1], setMap, (e) => setError(e.message), { raw: true });
  }, [month]);

  const days = month ? datesOfMonth(month) : [];
  const rows = useMemo(() => pickEmployees(employees, pick).sort(byCode), [employees, pick]);

  // per employee: P (half day = 0.5), L (leave / leave sanctioned), A, Holiday, OT hours
  const totals = useMemo(() => {
    const out = {};
    for (const [key, r] of Object.entries(map)) {
      const id = key.slice(0, key.lastIndexOf("_"));
      const t = (out[id] = out[id] || { present: 0, leave: 0, absent: 0, holiday: 0, ot: 0 });
      const st = calcStatus(r.status);   // CL / EL count as LS, HD CL / HD EL as HD Leave
      if (st === "Present") t.present += 1;
      else if (st === "Half day") t.present += 0.5;
      else if (st === "HD Leave") { t.present += 0.5; t.leave += 0.5; }
      else if (st === "LS" || st === "Leave") t.leave += 1;
      else if (st === "Absent") t.absent += 1;
      else if (st === "Holiday") t.holiday += 1;
      if (r.status) t.ot += r.ot || 0;
    }
    return out;
  }, [map]);

  // export: same rows and cells as the table on screen
  const exportInfo = () => {
    const dayCols = days.map((d) => ({ header: String(Number(d.slice(8))), value: (r) => r.cells[d] }));
    const columns = [
      { header: "Emp ID", value: (r) => r.code },
      { header: "Name", value: (r) => r.name },
      ...dayCols,
      { header: "P", value: (r) => r.p },
      { header: "L", value: (r) => r.l },
      { header: "A", value: (r) => r.a },
      { header: "HD", value: (r) => r.hd },
      { header: "OT", value: (r) => r.ot },
    ];
    const data = rows.map((e) => {
      const t = totals[e.id] || { present: 0, leave: 0, absent: 0, holiday: 0, ot: 0 };
      const cells = {};
      days.forEach((d) => { const st = map[`${e.id}_${d}`]?.status; cells[d] = st ? STATUS_SHORT[st] : ""; });
      return { code: e.code, name: e.name, cells, p: t.present, l: t.leave, a: t.absent, hd: t.holiday,
        ot: e.category === "Workers" || e.category === "Casuals" ? t.ot : "" };
    });
    const widths = { "Emp ID": 11, Name: 30, P: 7, L: 7, A: 7, HD: 7, OT: 7 };
    days.forEach((d) => { widths[String(Number(d.slice(8)))] = 5.8; });
    return {
      file: `actual-attendance-${month}`,
      opts: { title: "Actual attendance", monthText: monthLabel(month), group: pick.group || "All", unit: pick.unit || "All",
        columns, rows: data, orientation: "landscape", compact: true, columnWidths: widths },
    };
  };
  const run = async (fn, ext) => {
    const { file, opts } = exportInfo();
    try { await fn(opts, `${file}.${ext}`); } catch (e) { setError(e.message); }
  };

  return (
    <div className="page">
      <h1>Actual attendance</h1>
      {error && <div className="msg error">{error}</div>}

      <div className="toolbar">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <EmployeePicker employees={employees} value={pick} onChange={setPick} />
        <button className="btn secondary" onClick={() => run(exportPdf, "pdf")} disabled={!rows.length || !month}>Download PDF</button>
        <button className="btn secondary" onClick={() => run(exportXlsx, "xlsx")} disabled={!rows.length || !month}>Export Excel</button>
      </div>

      <div className="table-wrap">
        <table className="data grid">
          <thead>
            <tr>
              <th>Emp ID</th>
              <th>Name</th>
              {days.map((d) => <th key={d} className="num">{Number(d.slice(8))}</th>)}
              <th className="num">P</th><th className="num">L</th><th className="num">A</th>
              <th className="num">HD</th><th className="num">OT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const t = totals[e.id] || { present: 0, leave: 0, absent: 0, holiday: 0, ot: 0 };
              return (
                <tr key={e.id}>
                  <td>{e.code}</td>
                  <td>{e.name}</td>
                  {days.map((d) => {
                    const s = map[`${e.id}_${d}`]?.status;
                    return <td key={d} className={`cell ${s ? s.replace(" ", "") : ""}`}>{s ? STATUS_SHORT[s] : ""}</td>;
                  })}
                  <td className="num">{num(t.present)}</td>
                  <td className="num">{num(t.leave)}</td>
                  <td className="num">{t.absent}</td>
                  <td className="num">{t.holiday}</td>
                  <td className="num">{e.category === "Workers" || e.category === "Casuals" ? num(t.ot) : "—"}</td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={days.length + 7} className="empty">No employees match. Try a different search or filter.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

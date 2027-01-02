// pages/AttendanceReports/PaysheetAttendance.jsx
// Paysheet attendance: the Actual attendance copied, then adjusted so that P and LP match the Paysheet salary report
// (Sundays and holidays left out; leaves and absents copied from Actual). The rules live in lib/paysheetAttendance.js.
import { useEffect, useMemo, useState } from "react";
import { listenEmployees } from "../../lib/employees";
import { listenAttendanceDetails, STATUS_SHORT, usesLeaveSanctioned, calcStatus } from "../../lib/attendance";
import { computeRow, reportDaysFor, paysheetReportOf, sundaysInMonth, listenEntries, listenPayrollMonth } from "../../lib/payroll";
import { buildPaysheetAttendance } from "../../lib/paysheetAttendance";
import { thisMonth, datesOfMonth, monthLabel } from "../../lib/dates";
import { exportXlsx, exportPdf } from "../../lib/exportFile";
import EmployeePicker, { NO_PICK, pickEmployees } from "../../components/EmployeePicker";
import "../Attendance/Attendance.css";

const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const SHORT = { ...STATUS_SHORT, Sunday: "S", Off: "-" };
const byName = (a, b) =>
  String(a.name ?? "").localeCompare(String(b.name ?? ""));

export default function PaysheetAttendance() {
  const [employees, setEmployees] = useState([]);
  const [pick, setPick] = useState(NO_PICK);
  const [month, setMonth] = useState(thisMonth());
  const [map, setMap] = useState({});
  const [entries, setEntries] = useState({});
  const [payroll, setPayroll] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => listenEmployees(setEmployees, (e) => setError(e.message)), []);
  useEffect(() => {
    if (!month) return undefined;
    const d = datesOfMonth(month);
    const fail = (e) => setError(e.message);
    const u1 = listenAttendanceDetails(d[0], d[d.length - 1], setMap, fail, { raw: true });
    const u2 = listenEntries(month, setEntries, fail);
    const u3 = listenPayrollMonth(month, setPayroll, fail);
    return () => { u1(); u2(); u3(); };
  }, [month]);

  const days = useMemo(() => (month ? datesOfMonth(month) : []), [month]);
  const people = useMemo(() => pickEmployees(employees, pick).sort(byName), [employees, pick]);

  const rows = useMemo(() => {
    if (!month) return [];
    const sundays = sundaysInMonth(month);
    // the Actual attendance as entered, plus the counts the Paysheet salary report works from
    const statusMap = {};
    const ot = {};
    Object.entries(map).forEach(([k, v]) => { statusMap[k] = v.status; if (v.status) { const id = k.slice(0, k.lastIndexOf("_")); ot[id] = (ot[id] || 0) + (Number(v.ot) || 0); } });
    const counts = {};
    Object.entries(statusMap).forEach(([k, st]) => {
      const id = k.slice(0, k.lastIndexOf("_"));
      const c = (counts[id] = counts[id] || { Present: 0, "Half day": 0, "HD Leave": 0, LS: 0, Holiday: 0, Leave: 0, Medical: 0, ESI: 0, Absent: 0 });
      const cs = calcStatus(st);   // CL / EL count as LS, HD CL / HD EL as HD Leave
      if (cs in c) c[cs] += 1;
    });
    return people.map((e) => {
      const actual = {};
      days.forEach((d) => { actual[d] = statusMap[`${e.id}_${d}`]; });
      // Workers: P of the Paysheet salary report (the bank days). Everyone else is copied from Actual without adjusting.
      // The muster roll shows Sundays as "S", so its own working days are the salary Working days less the Sundays.
      // For workers (whose salary days include Sundays) the Sundays also come off P, so LP matches the salary report.
      const { days: monthDays, working: salaryDays } = reportDaysFor(payroll, month, paysheetReportOf(e), e);
      const musterDays = usesLeaveSanctioned(e) ? salaryDays : Math.max(0, salaryDays - sundays);
      let targetP = null;
      if (e.category === "Workers") {
        const { bankDays } = computeRow({
          employee: e, month, counts: counts[e.id], workingDays: salaryDays, payDays: monthDays,
          entry: { ...(entries[e.id] || {}), otHours: ot[e.id] || 0 }, epfOn: "payable",
        });
        targetP = Math.max(0, bankDays - sundays);
      }
      const res = buildPaysheetAttendance({ dates: days, actual, targetP, workingDays: musterDays, staff: usesLeaveSanctioned(e) });
      return { emp: e, ...res };   // not "e": res.e is the ESI day count and would replace the employee
    });
  }, [people, map, entries, payroll, month, days]);

  const exportInfo = () => {
    const dayCols = days.map((d) => ({ header: String(Number(d.slice(8))), value: (r) => r.cells[d] }));
    const columns = [
      { header: "Sl No", value: (r) => r.sno }, { header: "Name", value: (r) => r.name },
      ...dayCols,
      { header: "P", value: (r) => r.p }, { header: "CL", value: (r) => r.cl }, { header: "EL", value: (r) => r.el },
      { header: "M", value: (r) => r.m }, { header: "E", value: (r) => r.e },
      { header: "LP", value: (r) => r.lp },
    ];
    const data = rows.map((r, i) => {
      const cells = {};
      days.forEach((d) => { cells[d] = SHORT[r.cells[d].status] ?? ""; });
      return { sno: i + 1, name: r.emp.name, cells, p: r.p, cl: r.cl, el: r.el, m: r.m, e: r.e, lp: r.lp };
    });
    const widths = { "Sl No": 9, Name: 30, P: 8, CL: 8, EL: 8, M: 7, E: 7, LP: 8 };
    days.forEach((d) => { widths[String(Number(d.slice(8)))] = 5.8; });
    return {
      file: `paysheet-attendance-${month}`,
      opts: { title: "Paysheet attendance", monthText: monthLabel(month), group: pick.group || "All", unit: pick.unit || "All",
        columns, rows: data, orientation: "landscape", compact: true, columnWidths: widths, form25: true },
    };
  };
  const run = async (fn, ext) => {
    const { file, opts } = exportInfo();
    try { await fn(opts, `${file}.${ext}`); } catch (e) { setError(e.message); }
  };

  return (
    <div className="page">
      <h1>Paysheet attendance</h1>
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
              <th>Sl No</th>
              <th>Name</th>
              {days.map((d) => <th key={d} className="num">{Number(d.slice(8))}</th>)}
              <th className="num">P</th><th className="num">CL</th><th className="num">EL</th><th className="num">M</th><th className="num">E</th><th className="num">LP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ emp, cells, p, cl, el, m, e: esi, lp }, i) => (
              <tr key={emp.id}>
                <td>{i + 1}</td>
                <td>{emp.name}</td>
                {days.map((d) => {
                  const c = cells[d];
                  return (
                    <td key={d} className={`cell ${c.status ? c.status.replace(" ", "") : ""}`}
                      style={c.adjusted ? { textDecoration: "underline" } : undefined}
                      title={c.adjusted ? "Adjusted to match the Paysheet salary report" : undefined}>
                      {c.status ? SHORT[c.status] : ""}
                    </td>
                  );
                })}
                <td className="num">{num(p)}</td>
                <td className="num">{num(cl)}</td>
                <td className="num">{num(el)}</td>
                <td className="num">{m}</td>
                <td className="num">{esi}</td>
                <td className="num">{num(lp)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={days.length + 9} className="empty">No employees match. Try a different search or filter.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

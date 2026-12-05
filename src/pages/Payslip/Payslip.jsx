// pages/Payslip/Payslip.jsx — pick a month and an employee name, get that month's payslip
// in the company payslip form (letterhead by Group: SIEC / ST).
import { useEffect, useMemo, useState } from "react";
import { listenEmployees, isCasualEmp, isSeparateEmp } from "../../lib/employees";
import StaffFilters, { NO_FILTER, matchesFilter } from "../../components/StaffFilters";
import { listenAttendanceDetails, countsByEmployee } from "../../lib/attendance";
import { listenEntries, listenPayrollMonth, DEFAULT_WORKING_DAYS } from "../../lib/payroll";
import { buildPayslip } from "../../lib/payslip";
import { thisMonth, datesOfMonth, daysInMonth, monthLabel } from "../../lib/dates";
import "./Payslip.css";

// Whole rupees, Indian grouping; zero is left blank like the printed form (always = show 0 too)
const inr = (n, always) => (Number(n) || always ? Number(n || 0).toLocaleString("en-IN") : "");

// Letterhead by the employee's Group.  SIEC = SIEC India Private Limited, ST = Standard Industrial Engineering Company
const COMPANIES = {
  SIEC: {
    cls: "siec",
    name: "SIEC India Private Limited",
    address: ["Unit-2, RS No.: 512-513, NH-30", "A Konduru – 521 226, A Konduru Mandal", "NTR Dist., Andhra Pradesh"],
    unit1Address: ["32-9-7, Madhu Gardens,", "Mohalrajpuram, Vijayawada – 520 010"],
    lastDeduction: "Advance",
  },
  ST: {
    cls: "st",
    name: "Standard Industrial Engineering Company",
    address: ["Unit-2, RS No.: 311/1, NH-30", "Krishnaraopalem – 521 226", "A Konduru Mandal, NTR Dist., Andhra Pradesh"],
    unit1Address: ["32-9-6A, Madhu Gardens,", "Mohalrajpuram, Vijayawada – 520 010"],
    lastDeduction: "Others",
  },
};
// Unit 1 employees get the Vijayawada address; everyone else keeps the Unit-2 address
const companyOf = (emp) => {
  const c = COMPANIES[String(emp?.group || "").trim().toUpperCase()] || COMPANIES.SIEC;
  const isUnit1 = (String(emp?.unit || "").match(/\d+/) || [])[0] === "1";
  return isUnit1 ? { ...c, address: c.unit1Address } : c;
};

export default function Payslip() {
  const [month, setMonth] = useState(thisMonth());
  const [employees, setEmployees] = useState([]);
  const [empId, setEmpId] = useState("");
  const [filters, setFilters] = useState(NO_FILTER); // Group / Unit / Category
  const [attMap, setAttMap] = useState({});
  const [entries, setEntries] = useState({});
  const [payroll, setPayroll] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => listenEmployees(setEmployees, (e) => setError(e.message)), []);
  useEffect(() => {
    if (!month) return undefined;
    const days = datesOfMonth(month);
    const u1 = listenAttendanceDetails(days[0], days[days.length - 1], setAttMap, (e) => setError(e.message));
    const u2 = listenEntries(month, setEntries, (e) => setError(e.message));
    const u3 = listenPayrollMonth(month, setPayroll, (e) => setError(e.message));
    return () => { u1(); u2(); u3(); };
  }, [month]);

  // Casuals get no payslip: they are left out of the lists, so a person who is listed both as a regular employee and as a casual
  // appears here once (as the regular employee). The Group / Unit / Category dropdowns narrow the Employee name list.
  const staff = useMemo(() => employees.filter((e) => !isCasualEmp(e) && !isSeparateEmp(e)), [employees]); // Giri / Bihar get no payslip
  const shown = useMemo(
    () => staff.filter((e) => matchesFilter(e, filters)).sort((a, b) =>
      String(a.code ?? "").localeCompare(String(b.code ?? ""), undefined, { numeric: true }) || String(a.name ?? "").localeCompare(String(b.name ?? ""))),
    [staff, filters],
  );
  const changeFilters = (f) => { setFilters(f); setEmpId(""); };   // a new filter starts with no employee chosen
  const emp = shown.find((e) => e.id === empId);
  const co = companyOf(emp);

  const slip = useMemo(() => {
    if (!emp) return null;
    const statusMap = {};
    let otHours = 0;
    Object.entries(attMap).forEach(([k, v]) => {
      if (!k.startsWith(`${emp.id}_`)) return;
      statusMap[k] = v.status;
      if (v.status) otHours += Number(v.ot) || 0;
    });
    const counts = countsByEmployee(statusMap)[emp.id];
    const snapshotRow = payroll?.finalized ? (payroll.snapshot || []).find((r) => r.employeeId === emp.id) : undefined;
    return buildPayslip({
      employee: emp, counts, otHours, entry: entries[emp.id],
      workingDays: payroll?.paysheetDays ?? DEFAULT_WORKING_DAYS,
      actualDays: payroll?.actualDays ?? daysInMonth(month),
      snapshotRow, month,
    });
  }, [emp, attMap, entries, payroll, month]);

  // ST has "Others" where SIEC has "Advance" as the last deduction line
  const L = slip?.lines;
  const isDirector = emp?.category === "Directors"; // Directors: the last deduction line is "Others" (typed on the Directors paysheet)
  const lastDed = L ? (isDirector ? L.others : L.advance) : 0;

  return (
    <div className="page">
      <h1 className="no-print">Payslip</h1>
      {error && <div className="msg error no-print">{error}</div>}

      <div className="toolbar no-print">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <StaffFilters employees={staff} value={filters} onChange={changeFilters} hideCasuals />
        <label className="field">Employee name
          <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ minWidth: 260 }}>
            <option value="">Select an employee…</option>
            {shown.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}
          </select>
        </label>
        <button className="btn secondary" onClick={() => window.print()} disabled={!slip}>Print payslip</button>
      </div>

      {!slip ? (
        <div className="msg warn no-print">Choose an employee to see the payslip.</div>
      ) : (
        <div className={`payslip ${co.cls}`}>
          <table className="ps-head">
            <tbody>
              <tr>
                <td className="ps-company">
                  <div className="ps-name">{co.name}</div>
                  {co.address.map((a) => <div key={a}>{a}</div>)}
                </td>
                <td className="ps-title">PAYSLIP</td>
              </tr>
              <tr>
                <td className="ps-emp">
                  <div>Name of Employee: <strong>{emp.name}</strong></div>
                  <div className="ps-gap">Employee ID&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: <strong>{emp.code}</strong></div>
                </td>
                <td className="ps-emp">
                  <div>Designation: <strong>{emp.designation || ""}</strong></div>
                  <div className="ps-gap">Pay Period : <strong>{monthLabel(month)}</strong></div>
                </td>
              </tr>
            </tbody>
          </table>

          <table className="ps-grid">
            <colgroup><col style={{ width: "30%" }} /><col style={{ width: "20%" }} /><col style={{ width: "30%" }} /><col style={{ width: "20%" }} /></colgroup>
            <thead>
              <tr><th>Earnings</th><th>Amount – Rs.</th><th>Deductions</th><th>Amount – Rs.</th></tr>
            </thead>
            <tbody>
              <tr><td>Basic Salary</td><td className="amt">{inr(L.basic, true)}</td><td>Profession Tax</td><td className="amt">{inr(L.pt)}</td></tr>
              <tr><td>Incentive Pay</td><td className="amt">{inr(L.incentive)}</td><td>E S I</td><td className="amt">{inr(L.esi)}</td></tr>
              <tr><td>Other Allowances</td><td className="amt">{inr(L.other)}</td><td>E P F</td><td className="amt">{inr(L.epf)}</td></tr>
              <tr><td>&nbsp;</td><td></td><td>TDS</td><td className="amt">{inr(L.tds)}</td></tr>
              <tr><td>&nbsp;</td><td></td><td>{isDirector ? "Others" : co.lastDeduction}</td><td className="amt">{inr(lastDed)}</td></tr>
              <tr className="ps-total"><td className="ctr">Total Earnings</td><td className="amt">{inr(slip.gross, true)}</td><td className="ctr">Total Deductions</td><td className="amt">{inr(slip.totalDeductions, true)}</td></tr>
              <tr className="ps-net"><td></td><td></td><td className="rgt">Net Pay</td><td className="amt">{inr(slip.net, true)}</td></tr>
            </tbody>
          </table>

          <div className="ps-sign">
            <span>Prepared by:</span><span>Round Seal</span><span>Authorised Signatory</span>
          </div>
        </div>
      )}
    </div>
  );
}
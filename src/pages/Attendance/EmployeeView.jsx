// Employee view: pick ONE employee, then mark any day in a From–To range for them.
// Workers and Casuals also get an OT (hours) box for each day.
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { listenAttendanceDetails, setAttendance, setOvertime, clearAttendance, bulkStatusFor, statusesFor, statusLabel, hasLeaveButtons, isStatusOn, nextStatus, isSundayDate } from "../../lib/attendance";
import { thisMonth, datesOfMonth, dayLabel, todayStr } from "../../lib/dates";

const MAX_DAYS = 92;
const pad = (n) => String(n).padStart(2, "0");
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// from..to inclusive ([] if either is empty or from > to)
function datesBetween(from, to) {
  if (!from || !to || from > to) return [];
  const [y, m, d] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  const end = new Date(y2, m2 - 1, d2);
  const out = [];
  for (let t = new Date(y, m - 1, d); t <= end && out.length <= MAX_DAYS; t.setDate(t.getDate() + 1)) out.push(fmt(t));
  return out;
}

const monthDays = datesOfMonth(thisMonth());

export default function EmployeeView({ employees }) {
  const { profile } = useAuth();
  const [empId, setEmpId] = useState("");
  const [from, setFrom] = useState(monthDays[0]);
  const [to, setTo] = useState(monthDays[monthDays.length - 1]);
  const [map, setMap] = useState({});
  const [otDraft, setOtDraft] = useState({}); // date -> text being typed
  const [error, setError] = useState("");
  const [busyDate, setBusyDate] = useState(null);
  const [lastBulk, setLastBulk] = useState(null); // last "Mark all unmarked ..." : { status, empId, dates: [...], sets: { date: statusSet } }, for Undo

  const active = useMemo(() => employees.filter((e) => e.active), [employees]);
  const emp = employees.find((e) => e.id === empId);
  const worker = emp?.category === "Workers" || emp?.category === "Casuals"; // gets an OT box

  const days = useMemo(() => datesBetween(from, to), [from, to]);
  const tooLong = days.length > MAX_DAYS;

  useEffect(() => { setLastBulk(null); }, [empId, from, to]); // Undo only applies to the employee and range it was done on
  useEffect(() => {
    setOtDraft({});
    if (!days.length || tooLong) { setMap({}); return undefined; }
    return listenAttendanceDetails(days[0], days[days.length - 1], setMap, (e) => setError(e.message), { raw: true });
  }, [days, tooLong]);

  const rec = (d) => (emp ? map[`${emp.id}_${d}`] : undefined);
  const counts = { Present: 0, "Half day": 0, "HD Leave": 0, "HD CL": 0, "HD EL": 0, LS: 0, CL: 0, EL: 0, Leave: 0, Medical: 0, ESI: 0, Absent: 0, Holiday: 0 };
  let otTotal = 0;
  if (emp) {
    for (const d of days) {
      const r = rec(d);
      if (r?.status in counts) counts[r.status] += 1;
      if (r?.status) otTotal += r.ot || 0;
    }
  }
  // LP = (days in the range - Holiday days) - P - LS. Holiday days are not working days, so they never count as LP (same as the Salaries page).
  // H.d leave sanctioned = 0.5 in P + 0.5 sanctioned leave, so it adds nothing to LP.
  // CL / EL count exactly like LS, HD CL / HD EL exactly like H.d leave sanctioned
  const hdAll = counts["HD Leave"] + counts["HD CL"] + counts["HD EL"];       // H.d leave sanctioned days (any kind)
  const lsAll = counts.LS + counts.CL + counts.EL;                            // full leave sanctioned days (LS, CL, EL)
  const clDays = counts.CL + 0.5 * counts["HD CL"], elDays = counts.EL + 0.5 * counts["HD EL"];   // CL / EL cards include their half days
  const pDays = counts.Present + 0.5 * counts["Half day"] + 0.5 * hdAll;
  // "P + LS" card: P = Present + half of each Half day; LS = Leave sanctioned + half of each H.d leave sanctioned
  const pOnly = pDays; // Present + half of each Half day + the present half of each H.d leave sanctioned
  const lsPart = lsAll + 0.5 * hdAll;
  const lpDays = Math.max(0, (days.length - counts.Holiday) - pDays - 0.5 * counts.Medical - (hasLeaveButtons(emp) ? lsAll : counts.Leave + lsAll) - 0.5 * hdAll);
  const today = todayStr();

  // From can never be after To
  const changeFrom = (v) => { setFrom(v); if (v && to && v > to) setTo(v); };
  const changeTo = (v) => { setTo(v); if (v && from && v < from) setFrom(v); };

  const mark = async (date, clicked, cur) => {
    const status = nextStatus(cur, clicked, emp);
    setBusyDate(date); setError("");
    try { await setAttendance(emp.id, date, status, profile.name); }
    catch (e) { setError(e.message); }
    finally { setBusyDate(null); }
  };

  // Unmark: removes the posted attendance (and its OT) for that day
  const unmark = async (date) => {
    setBusyDate(date); setError("");
    try { await clearAttendance(emp.id, date); }
    catch (e) { setError(e.message); }
    finally { setBusyDate(null); }
  };

  // Mark every unmarked day in the range as Present for the selected employee (same as Day view's button)
  const markAll = async (status) => {
    if (!emp || tooLong) return;
    const todo = days.filter((d) => !rec(d)?.status);
    if (!todo.length) return;
    // Present on a Sunday becomes Holiday for everyone except Workers / Casuals
    const sets = Object.fromEntries(todo.map((d) => [d, bulkStatusFor(emp, d, status)]));
    const hol = todo.filter((d) => sets[d] !== status).length;
    if (!window.confirm(`Mark ${todo.length} unmarked day(s) as ${status}?` + (hol ? `\n\n${hol} Sunday(s) will be marked Holiday.` : ""))) return;
    setError("");
    try {
      await Promise.all(todo.map((d) => setAttendance(emp.id, d, sets[d], profile.name)));
      setLastBulk({ status, empId: emp.id, dates: todo, sets });
    }
    catch (e) { setError(e.message); }
  };

  // Undo the last "Mark all unmarked ...": removes exactly the days it marked (days changed by hand since then are left as they are)
  const undoBulk = async () => {
    if (!lastBulk || !emp || lastBulk.empId !== emp.id) return;
    const dates = lastBulk.dates.filter((d) => rec(d)?.status === lastBulk.sets[d]);
    if (!window.confirm(`Undo "Mark all unmarked ${lastBulk.status}"? This removes ${dates.length} day(s).`)) return;
    setError("");
    try { await Promise.all(dates.map((d) => clearAttendance(emp.id, d))); setLastBulk(null); }
    catch (e) { setError(e.message); }
  };

  const saveOt = async (date) => {
    const draft = otDraft[date];
    if (draft === undefined) return;
    const hours = draft === "" ? 0 : Number(draft);
    if (!Number.isFinite(hours) || hours < 0) return setError("OT hours must be 0 or more.");
    if (!rec(date)?.status) return setError(`Mark the status for ${dayLabel(date)} first, then enter OT.`);
    setError("");
    setOtDraft(({ [date]: _gone, ...rest }) => rest);
    try { await setOvertime(emp.id, date, hours, profile.name); }
    catch (e) { setError(e.message); }
  };

  return (
    <>
      <div className="toolbar">
        <label className="field">Employee
          <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ minWidth: 240 }}>
            <option value="">Select an employee…</option>
            {active.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <label className="field">From date
          <input type="date" value={from} onChange={(e) => changeFrom(e.target.value)} />
        </label>
        <label className="field">To date
          <input type="date" value={to} min={from} onChange={(e) => changeTo(e.target.value)} />
        </label>
        <button className="btn secondary" disabled={!emp || tooLong || !days.length} onClick={() => markAll("Present")}>Mark all unmarked Present</button>
        <button className="btn secondary" disabled={!emp || tooLong || !days.length} onClick={() => markAll("Absent")}>Mark all unmarked Absent</button>
        <button className="btn secondary" disabled={!lastBulk} onClick={undoBulk}
          title={lastBulk ? `Undo "Mark all unmarked ${lastBulk.status}"` : "Nothing to undo"}>Undo</button>
      </div>
      {tooLong && <div className="msg error">Please pick a range of up to {MAX_DAYS} days.</div>}
      {error && <div className="msg error">{error}</div>}

      {!emp ? (
        <div className="msg warn">Choose an employee to mark their attendance.</div>
      ) : (
        <>
          <p className="sub">
            {emp.name}{emp.group ? `, ${emp.group}` : ""}
            {days.length > 0 && !tooLong && <> — {dayLabel(days[0])}{days.length > 1 && <> to {dayLabel(days[days.length - 1])}</>} · {days.length} day{days.length > 1 ? "s" : ""}</>}
          </p>
          <div className="stats">
            <div className="stat present"><div className="label">{hasLeaveButtons(emp) ? "P + LS" : "Present"}</div><div className="value">{hasLeaveButtons(emp) ? `${pOnly} + ${lsPart} = ${pOnly + lsPart}` : pDays}</div></div>
            <div className="stat half"><div className="label">Half day</div><div className="value">{counts["Half day"]}</div></div>
            {hasLeaveButtons(emp) && <div className="stat half"><div className="label">H.d leave sanctioned</div><div className="value">{hdAll}</div></div>}
            {hasLeaveButtons(emp) && <div className="stat leave"><div className="label">CL</div><div className="value">{clDays}</div></div>}
            {hasLeaveButtons(emp) && <div className="stat leave"><div className="label">EL</div><div className="value">{elDays}</div></div>}
            {hasLeaveButtons(emp) && counts.LS > 0 && <div className="stat leave"><div className="label">Leave sanctioned</div><div className="value">{counts.LS}</div></div>}
            <div className="stat leave"><div className="label">Leave</div><div className="value">{counts.Leave + 0.5 * counts["Half day"]}</div></div>
            <div className="stat half"><div className="label">Medical</div><div className="value">{counts.Medical}</div></div>
            <div className="stat leave"><div className="label">ESI Leave</div><div className="value">{counts.ESI}</div></div>
            <div className="stat absent"><div className="label">Absent</div><div className="value">{counts.Absent}</div></div>
            <div className="stat absent"><div className="label">LP</div><div className="value">{lpDays}</div></div>
            {worker && <div className="stat"><div className="label">OT hours</div><div className="value">{otTotal}</div></div>}
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Date</th><th>Status</th>{worker && <th>OT (hrs)</th>}</tr></thead>
              <tbody>
                {!tooLong && days.map((d) => {
                  const r = rec(d);
                  const cur = r?.status;
                  return (
                    <tr key={d} className={[d === today ? "today-row" : "", isSundayDate(d) ? "sunday-row" : ""].join(" ").trim()}>
                      <td>{dayLabel(d)}{d === today && <> <span className="badge amber">Today</span></>}</td>
                      <td>
                        <div className="seg">
                          {statusesFor(emp).map((s) => (
                            <button key={s} disabled={busyDate === d}
                              className={`seg-btn ${isStatusOn(cur, s) ? "on " + s.replace(" ", "") : ""}`}
                              onClick={() => mark(d, s, cur)}>{statusLabel(s, emp)}</button>
                          ))}
                          <button disabled={busyDate === d || !cur} className="seg-btn unmark"
                            title="Remove the posted attendance" onClick={() => unmark(d)}>Unmark</button>
                        </div>
                      </td>
                      {worker && (
                        <td>
                          <input
                            type="number" min="0" step="0.5" style={{ width: 64 }}
                        onWheel={(ev) => ev.target.blur()} /* scrolling the page must not change the OT value */
                            value={otDraft[d] ?? (r?.ot ? String(r.ot) : "")}
                            placeholder="0"
                            onChange={(ev) => setOtDraft({ ...otDraft, [d]: ev.target.value })}
                            onBlur={() => saveOt(d)}
                            onKeyDown={(ev) => { if (ev.key === "Enter") ev.target.blur(); }}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
                {days.length === 0 && <tr><td colSpan={worker ? 3 : 2} className="empty">Pick a valid From and To date.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
// lib/paysheetAttendance.js
//
// Builds the PAYSHEET attendance of one employee for a month from the ACTUAL attendance.
//   - Sundays and holidays are left out (shown "S" / "HD"); they never count as P or LP.
//   - Leaves and absents are copied from Actual as they are.
//   - The number of P days is then adjusted to the P worked out on the Paysheet salary report:
//       more P needed -> Absent / unmarked working days (earliest first) become Present (or Half day for a .5)
//       less P needed -> Present / Half days (latest first) become Absent
//   - Any working day still unmarked becomes Absent. If the month has more working days than the
//     "Working days" box (e.g. 31 days less 4 Sundays = 27 against 26), the extra absent days show "-" and count for nothing.
//   LP = working days - P (- leave for Admin / Field staff, same as the Paysheet salary report).

// CL / EL count as LS, HD CL / HD EL as HD Leave (the cells keep their own name so the report can show CL / EL)
const norm = (st) => (st === "CL" || st === "EL" ? "LS" : st === "HD CL" || st === "HD EL" ? "HD Leave" : st);
const pval = (raw) => { const st = norm(raw); return (st === "Present" ? 1 : st === "Half day" ? 0.5 : st === "HD Leave" ? 0.5 : 0); };

// dates: ["YYYY-MM-DD", ...]   actual: { date: status }   targetP: number | null (null = no adjusting, plain copy)
export function buildPaysheetAttendance({ dates, actual, targetP, workingDays, staff = false }) {
  const cells = {};      // date -> { status, adjusted }
  const work = [];       // working dates (not Sunday, not holiday)
  dates.forEach((d) => {
    const [y, m, dd] = d.split("-").map(Number);
    const sunday = new Date(y, m - 1, dd).getDay() === 0;
    const st = actual[d];
    if (sunday) cells[d] = { status: "Sunday" };
    else if (st === "Holiday") cells[d] = { status: "Holiday" };
    else { cells[d] = { status: st || "" }; work.push(d); }
  });

  if (targetP !== null && targetP !== undefined) {
    const want = Math.round(Math.max(0, targetP) * 2) / 2;
    const cur = work.reduce((t, d) => t + pval(cells[d].status), 0);
    let diff = want - cur;
    if (diff > 0) {
      for (const d of work) {
        if (diff <= 0) break;
        const st = cells[d].status;
        if (st !== "" && st !== "Absent") continue;
        const add = diff >= 1 ? 1 : 0.5;
        cells[d] = { status: add === 1 ? "Present" : "Half day", adjusted: true };
        diff -= add;
      }
    } else if (diff < 0) {
      let cut = -diff;
      for (const d of [...work].reverse()) {
        if (cut <= 0) break;
        const st = cells[d].status;
        if (st !== "Present" && st !== "Half day") continue;
        const have = pval(st), take = Math.min(have, cut), left = have - take;
        cells[d] = { status: left === 1 ? "Present" : left === 0.5 ? "Half day" : "Absent", adjusted: true };
        cut -= take;
      }
    }
  }

  // unmarked working days are Absent in the paysheet attendance
  work.forEach((d) => { if (cells[d].status === "") cells[d] = { status: "Absent", adjusted: targetP != null }; });

  // more working days than the Working days box: the extra Absent days (latest first) are not counted
  if (targetP !== null && targetP !== undefined) {
    let extra = work.length - workingDays;
    for (const d of [...work].reverse()) {
      if (extra <= 0) break;
      if (cells[d].status === "Absent") { cells[d] = { status: "Off" }; extra -= 1; }
    }
  }

  let p = 0, l = 0;
  work.forEach((d) => {
    const st = norm(cells[d].status);
    p += pval(st);
    if (st === "LS" || st === "Leave") l += 1; else if (st === "HD Leave") l += 0.5;
  });
  const lp = Math.max(0, workingDays - p - (staff ? l : 0));
  return { cells, p, l, lp };
}

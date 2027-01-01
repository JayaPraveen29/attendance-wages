// lib/attendance.js
//
//   attendance/{employeeId}_{YYYY-MM-DD} { employeeId, date, status, ot (workers, hours), markedBy, updatedAt }
// The doc id makes "one status per employee per day" automatic.

import {
  collection, doc, setDoc, deleteDoc, getDocs, writeBatch, onSnapshot, query, where, serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";

export const STATUSES = ["Present", "Half day", "Leave", "Medical", "ESI", "Absent", "Holiday"];
export const STATUS_SHORT = { Present: "P", "Half day": "HD", "HD Leave": "HL", LS: "LS", CL: "CL", EL: "EL", "HD CL": "HCL", "HD EL": "HEL", Leave: "L", Absent: "A", Medical: "M", ESI: "E", Holiday: "HO" };
export const STATUS_BADGE = { Present: "green", "Half day": "amber", "HD Leave": "amber", "HD CL": "amber", "HD EL": "amber", LS: "grey", CL: "grey", EL: "grey", Leave: "grey", Absent: "red", Holiday: "amber", Medical: "amber", ESI: "grey" };

// Admin Staff and Field Staff get "Half day", "CL" (casual leave) and "EL" (earned leave) buttons.
// CL and EL are the two kinds of Leave sanctioned: in every calculation they count exactly like LS.
// Half day + CL (or EL) can be ON TOGETHER = one day stored as "HD CL" (or "HD EL"): 0.5 counts in P and the other 0.5 in LS (nothing in LP).
// "HD Leave" / "LS" are older records (before the CL / EL split); they still work and are counted the same way.
export const HD_LEAVE = "HD Leave";
export const CL = "CL", EL = "EL", HD_CL = "HD CL", HD_EL = "HD EL";
// The status all calculations (payroll, salary reports, statutory ...) work with: CL / EL -> LS, HD CL / HD EL -> HD Leave.
export const calcStatus = (st) => (st === CL || st === EL ? "LS" : st === HD_CL || st === HD_EL ? HD_LEAVE : st);

// "Mark all unmarked Present": a Sunday is kept as Holiday for everyone except Workers / Casuals (they get Present as usual).
const isWorkerOrCasual = (emp) => emp?.category === "Workers" || emp?.category === "Casuals";
export const isSundayDate = (date) => { const [y, m, d] = String(date).split("-").map(Number); return new Date(y, m - 1, d).getDay() === 0; };
export const bulkStatusFor = (emp, date, status) => (status === "Present" && isSundayDate(date) && !isWorkerOrCasual(emp) ? "Holiday" : status);
export const LEAVE_SANCTIONED = "LS"; // stored value of the "Leave sanctioned" button (paid; shown in the LS column)
// Older builds may have stored the button text itself; read it as LS.
const normStatus = (st) => (st === "Leave sanctioned" ? "LS" : st);
export const LS_CATEGORIES = ["Admin Staff", "Field Staff"];
export const usesLeaveSanctioned = (emp) => LS_CATEGORIES.includes(emp?.category);   // payroll rules: unchanged, Admin / Field staff only
// Attendance buttons (Half day, CL, EL, Leave sanctioned): Admin Staff, Field Staff and Directors.
// Directors only get the buttons; their pay is still worked out the way it was.
export const LS_BUTTON_CATEGORIES = [...LS_CATEGORIES, "Directors"];
export const hasLeaveButtons = (emp) => LS_BUTTON_CATEGORIES.includes(emp?.category);
// CL and EL stay as they are; the Leave sanctioned (LS) button comes right after Leave.
export const statusesFor = (emp) =>
  hasLeaveButtons(emp) ? ["Present", "Half day", CL, EL, "Leave", LEAVE_SANCTIONED, "Medical", "ESI", "Absent", "Holiday"] : STATUSES;

// Is this button lit for the stored status? Half day and Leave sanctioned both light up for "HD Leave".
export const isStatusOn = (cur, button) =>
  cur === button
  || (cur === HD_LEAVE && (button === "Half day" || button === LEAVE_SANCTIONED))
  || (cur === HD_CL && (button === "Half day" || button === CL))
  || (cur === HD_EL && (button === "Half day" || button === EL));

// What gets stored when `clicked` is pressed while `cur` is the current status (only Admin / Field staff see both buttons).
//   Leave sanctioned + click Half day  -> HD Leave      Half day + click Leave sanctioned -> HD Leave
//   HD Leave + click Half day          -> Leave sanctioned (half day switched off)
//   HD Leave + click Leave sanctioned  -> Half day (leave sanctioned switched off)
//   CL + click Half day -> HD CL     Half day + click CL -> HD CL     HD CL + click Half day -> CL     HD CL + click CL -> Half day
//   EL: the same with EL / HD EL.     HD CL + click EL -> HD EL (the leave kind is switched)
export const nextStatus = (cur, clicked, emp) => {
  if (!hasLeaveButtons(emp)) return clicked;
  if (clicked === LEAVE_SANCTIONED) {
    if (cur === "Half day") return HD_LEAVE;
    if (cur === HD_LEAVE) return "Half day";
    if (cur === HD_CL || cur === HD_EL) return HD_LEAVE;   // the leave kind is switched to plain Leave sanctioned
    return clicked;
  }
  if (clicked === "Half day") {
    if (cur === CL) return HD_CL;
    if (cur === EL) return HD_EL;
    if (cur === HD_CL) return CL;
    if (cur === HD_EL) return EL;
    return cur === LEAVE_SANCTIONED ? HD_LEAVE : cur === HD_LEAVE ? LEAVE_SANCTIONED : clicked;   // older records
  }
  if (clicked === CL || clicked === EL) {
    const hd = clicked === CL ? HD_CL : HD_EL;
    if (cur === "Half day" || cur === HD_LEAVE) return hd;
    if (cur === HD_CL || cur === HD_EL) return cur === hd ? "Half day" : hd;
    return clicked;
  }
  return clicked;
};
export const statusLabel = (status, emp) =>
  status === HD_LEAVE ? "H.d leave sanctioned"
    : status === HD_CL ? "H.d CL"
    : status === HD_EL ? "H.d EL"
    : status === LEAVE_SANCTIONED ? "Leave sanctioned"
    : status === "ESI" ? "ESI Leave"
    : status;

// merge:true so changing the status keeps an OT value already saved for that day.
// ot (hours) is optional and only used for workers.
export function setAttendance(employeeId, date, status, markedBy, ot) {
  return setDoc(
    doc(db, "attendance", `${employeeId}_${date}`),
    {
      employeeId, date, status, markedBy, updatedAt: serverTimestamp(),
      ...(ot === undefined ? {} : { ot: Number(ot) || 0 }),
    },
    { merge: true }
  );
}

// Unmark: remove the posted attendance for that day (status and any OT hours with it).
export function clearAttendance(employeeId, date) {
  return deleteDoc(doc(db, "attendance", `${employeeId}_${date}`));
}

// Every attendance doc, or only those in an inclusive date range when both dates are given.
async function attendanceDocs(startDate, endDate) {
  const col = collection(db, "attendance");
  const q = startDate && endDate
    ? query(col, where("date", ">=", startDate), where("date", "<=", endDate))
    : col;
  return (await getDocs(q)).docs;
}

// How many attendance records would be removed (used for the confirmation).
export async function countAttendance(startDate, endDate) {
  return (await attendanceDocs(startDate, endDate)).length;
}

// Bulk delete for ALL employees (status and OT with it). No dates = everything.
// Firestore batches hold up to 500 writes, so delete in chunks. Returns how many were removed.
export async function deleteAttendance(startDate, endDate) {
  const docs = await attendanceDocs(startDate, endDate);
  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(db);
    docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return docs.length;
}

// Save only the OT hours for a day (workers).
export function setOvertime(employeeId, date, ot, markedBy) {
  return setDoc(
    doc(db, "attendance", `${employeeId}_${date}`),
    { employeeId, date, ot: Number(ot) || 0, markedBy, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

// Live attendance for an inclusive date range ("YYYY-MM-DD" strings).
// callback gets a map: `${employeeId}_${date}` -> status
// By default CL / EL come back as LS and HD CL / HD EL as HD Leave, so every calculation works unchanged.
// options.raw = true keeps CL / EL / HD CL / HD EL (the Attendance pages and the attendance reports show them).
export function listenAttendance(startDate, endDate, callback, onError, options = {}) {
  const conv = (st) => (options.raw ? normStatus(st) : calcStatus(normStatus(st)));
  const q = query(
    collection(db, "attendance"),
    where("date", ">=", startDate),
    where("date", "<=", endDate)
  );
  return onSnapshot(
    q,
    (snap) => {
      const map = {};
      snap.forEach((d) => {
        const x = d.data();
        map[`${x.employeeId}_${x.date}`] = conv(x.status);
      });
      callback(map);
    },
    onError
  );
}

// Same as listenAttendance but each entry is { status, ot } (ot = OT hours, 0 if none).
export function listenAttendanceDetails(startDate, endDate, callback, onError, options = {}) {
  const conv = (st) => (options.raw ? normStatus(st) : calcStatus(normStatus(st)));
  const q = query(
    collection(db, "attendance"),
    where("date", ">=", startDate),
    where("date", "<=", endDate)
  );
  return onSnapshot(
    q,
    (snap) => {
      const map = {};
      snap.forEach((d) => {
        const x = d.data();
        map[`${x.employeeId}_${x.date}`] = { status: conv(x.status), ot: Number(x.ot) || 0 };
      });
      callback(map);
    },
    onError
  );
}

// Count statuses per employee from a listenAttendance map.
// -> { [employeeId]: { Present, "Half day", "HD Leave", Leave, Absent } }
export function countsByEmployee(map) {
  const out = {};
  for (const [key, raw] of Object.entries(map)) {
    const status = calcStatus(raw);   // works for raw and normalised maps
    const id = key.slice(0, key.lastIndexOf("_"));
    out[id] = out[id] || { Present: 0, "Half day": 0, "HD Leave": 0, LS: 0, Holiday: 0, Leave: 0, Medical: 0, ESI: 0, Absent: 0 };
    // Holiday is counted on its own only: it is not added to P, Leave / LS, or paid days.
    if (status in out[id]) out[id][status] += 1;
  }
  return out;
}
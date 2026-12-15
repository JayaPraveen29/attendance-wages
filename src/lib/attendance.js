// lib/attendance.js
//
//   attendance/{employeeId}_{YYYY-MM-DD} { employeeId, date, status, ot (workers, hours), markedBy, updatedAt }
// The doc id makes "one status per employee per day" automatic.

import {
  collection, doc, setDoc, deleteDoc, getDocs, writeBatch, onSnapshot, query, where, serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";

export const STATUSES = ["Present", "Half day", "Leave", "Absent", "Holiday"];
export const STATUS_SHORT = { Present: "P", "Half day": "H", "HD Leave": "HL", LS: "LS", Leave: "L", Absent: "A", Holiday: "HD" };
export const STATUS_BADGE = { Present: "green", "Half day": "amber", "HD Leave": "amber", LS: "grey", Leave: "grey", Absent: "red", Holiday: "amber" };

// Admin Staff and Field Staff get "Half day" and "Leave sanctioned" buttons that can be ON TOGETHER.
// Both on = one day stored as "HD Leave": 0.5 counts in P and the other 0.5 in LS (nothing in LP).
export const HD_LEAVE = "HD Leave";

// "Mark all unmarked Present": a Sunday is kept as Holiday for everyone except Workers / Casuals (they get Present as usual).
const isWorkerOrCasual = (emp) => emp?.category === "Workers" || emp?.category === "Casuals";
export const isSundayDate = (date) => { const [y, m, d] = String(date).split("-").map(Number); return new Date(y, m - 1, d).getDay() === 0; };
export const bulkStatusFor = (emp, date, status) => (status === "Present" && isSundayDate(date) && !isWorkerOrCasual(emp) ? "Holiday" : status);
export const LEAVE_SANCTIONED = "LS"; // stored value of the "Leave sanctioned" button (paid; shown in the LS column)
// Older builds may have stored the button text itself; read it as LS.
const normStatus = (st) => (st === "Leave sanctioned" ? "LS" : st);
export const LS_CATEGORIES = ["Admin Staff", "Field Staff"];
export const usesLeaveSanctioned = (emp) => LS_CATEGORIES.includes(emp?.category);
export const statusesFor = (emp) =>
  usesLeaveSanctioned(emp) ? ["Present", "Half day", LEAVE_SANCTIONED, "Leave", "Absent", "Holiday"] : STATUSES;

// Is this button lit for the stored status? Half day and Leave sanctioned both light up for "HD Leave".
export const isStatusOn = (cur, button) =>
  cur === button || (cur === HD_LEAVE && (button === "Half day" || button === LEAVE_SANCTIONED));

// What gets stored when `clicked` is pressed while `cur` is the current status (only Admin / Field staff see both buttons).
//   Leave sanctioned + click Half day  -> HD Leave      Half day + click Leave sanctioned -> HD Leave
//   HD Leave + click Half day          -> Leave sanctioned (half day switched off)
//   HD Leave + click Leave sanctioned  -> Half day (leave sanctioned switched off)
export const nextStatus = (cur, clicked, emp) => {
  if (!usesLeaveSanctioned(emp)) return clicked;
  if (clicked === "Half day") return cur === LEAVE_SANCTIONED ? HD_LEAVE : cur === HD_LEAVE ? LEAVE_SANCTIONED : clicked;
  if (clicked === LEAVE_SANCTIONED) return cur === "Half day" ? HD_LEAVE : cur === HD_LEAVE ? "Half day" : clicked;
  return clicked;
};
export const statusLabel = (status, emp) =>
  status === HD_LEAVE ? "H.d leave sanctioned"
    : status === LEAVE_SANCTIONED ? "Leave sanctioned"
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
export function listenAttendance(startDate, endDate, callback, onError) {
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
        map[`${x.employeeId}_${x.date}`] = normStatus(x.status);
      });
      callback(map);
    },
    onError
  );
}

// Same as listenAttendance but each entry is { status, ot } (ot = OT hours, 0 if none).
export function listenAttendanceDetails(startDate, endDate, callback, onError) {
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
        map[`${x.employeeId}_${x.date}`] = { status: normStatus(x.status), ot: Number(x.ot) || 0 };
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
  for (const [key, status] of Object.entries(map)) {
    const id = key.slice(0, key.lastIndexOf("_"));
    out[id] = out[id] || { Present: 0, "Half day": 0, "HD Leave": 0, LS: 0, Holiday: 0, Leave: 0, Absent: 0 };
    // Holiday is counted on its own only: it is not added to P, Leave / LS, or paid days.
    if (status in out[id]) out[id][status] += 1;
  }
  return out;
}
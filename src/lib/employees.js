// lib/employees.js
//
//   employees/{id} {
//     name, email, group, unit, category, grossSalary,
//     actualSalary, statutorySalary, professionalTax, otApplicable (Workers),
//     monthlySalary / daySalary (Casuals: only one of the two is filled),
//     gender, bloodGroup, dob, doj, designation, aadhar, pan,
//     address, pincode,
//     epf (bool), esi (bool),                 // is EPF / ESI deducted for this person
//     bankName, accountNumber, ifsc, phone,
//     active (bool), createdAt
//   }
// Email is just optional contact info. It is NOT linked to any login.

import {
  collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy,
  where, getDocs, writeBatch, serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";

const COL = "employees";

// "Casuals" is a Group of its own. A casual employee has no Unit and no Category to pick:
// choosing the Group "Casuals" is enough (internally category is stored as "Casuals" so payroll / attendance keep working).
export const CASUALS_GROUP = "Casuals";
const isCasualsName = (v) => String(v || "").trim().toLowerCase() === CASUALS_GROUP.toLowerCase();
// true for new casuals (group = Casuals) and for older records saved with category = Casuals
export const isCasualEmp = (e) => !!e && (isCasualsName(e.group) || isCasualsName(e.category));
// the group an employee is listed under (older casuals, whatever their old group was, now sit under Casuals)
// Giri and Bihar are reported only in the Salaries page (Report: "Giri / Bihar / Kanchan paysheet") and are left out of every other report.
export const SEPARATE_GROUPS = ["Giri", "Bihar", "Kanchan"];
export const isSeparateEmp = (e) => !!e && SEPARATE_GROUPS.some((g) => g.toLowerCase() === String(e.group || "").trim().toLowerCase());
export const groupOf = (e) => (isCasualEmp(e) ? CASUALS_GROUP : (e?.group || ""));

export const EMPTY_EMPLOYEE = {
  name: "", email: "", group: "", grossSalary: "",
  unit: "", category: "",
  actualSalary: "", statutorySalary: "", professionalTax: 0, otApplicable: true,
  monthlySalary: "", daySalary: "",
  gender: "", bloodGroup: "", dob: "", doj: "", designation: "",
  aadhar: "", pan: "",
  address: "", co: "", houseNo: "", village: "", postOffice: "", policeStation: "", mandal: "", district: "", state: "", pincode: "",
  uan: "", esiNo: "", fpfExempt: false, // UAN (EPF report), ESI number (ESI report), pension 8.33% not applicable
  workerAdmin: false, // Worker cum Admin: also listed in the Admin salary paysheet
  epf: false, esi: false, ptApplicable: false, epfAbove58: false, // epfAbove58: keep calculating EPF after age 58 (ESI has no age limit). EPF / ESI / PT applicable: ticked by hand; nothing is calculated for them unless ticked
  bankName: "", branchName: "", accountNumber: "", ifsc: "", phone: "", residencePhone: "",
};

const s = (v) => (v == null ? "" : String(v)).trim();

function clean(f) {
  const casual = isCasualEmp(f);
  return {
    name: s(f.name),
    email: s(f.email).toLowerCase(),
    group: casual ? CASUALS_GROUP : s(f.group),
    unit: casual ? "" : s(f.unit),
    category: casual ? "Casuals" : s(f.category),
    grossSalary: Number(f.grossSalary) || 0,
    actualSalary: Number(f.actualSalary) || 0,
    statutorySalary: Number(f.statutorySalary) || 0,
    professionalTax: Number(f.professionalTax) || 0,
    monthlySalary: Number(f.monthlySalary) || 0,
    daySalary: Number(f.daySalary) || 0,
    otApplicable: f.otApplicable !== false,
    gender: s(f.gender),
    bloodGroup: s(f.bloodGroup),
    dob: s(f.dob),
    doj: s(f.doj),
    designation: s(f.designation),
    aadhar: s(f.aadhar),
    pan: s(f.pan).toUpperCase(),
    address: s(f.address),
    co: s(f.co),
    houseNo: s(f.houseNo),
    village: s(f.village),
    postOffice: s(f.postOffice),
    policeStation: s(f.policeStation),
    mandal: s(f.mandal),
    district: s(f.district),
    state: s(f.state),
    pincode: s(f.pincode),
    uan: s(f.uan),
    esiNo: s(f.esiNo),
    fpfExempt: !!f.fpfExempt,
    workerAdmin: !casual && s(f.category) === "Workers" && !!f.workerAdmin,
    epf: !!f.epf,
    esi: !!f.esi,
    ptApplicable: !!f.ptApplicable,
    epfAbove58: !!f.epfAbove58,
    bankName: s(f.bankName),
    branchName: s(f.branchName),
    accountNumber: s(f.accountNumber),
    ifsc: s(f.ifsc).toUpperCase(),
    phone: s(f.phone),
    residencePhone: s(f.residencePhone),
  };
}

// Returns an error message, or "" if the form is valid.
export function validateEmployee(f, list, exceptId = null) {
  if (!s(f.name)) return "Name is required.";
  if (s(f.email) && !/^\S+@\S+\.\S+$/.test(s(f.email))) return "Email looks wrong.";
  if (!(Number(f.grossSalary) > 0)) return "Salary must be greater than 0.";
  if (s(f.phone) && !/^\+?[0-9 -]{7,15}$/.test(s(f.phone))) return "Phone number looks wrong.";
  if (s(f.residencePhone) && !/^\+?[0-9 -]{7,15}$/.test(s(f.residencePhone))) return "Resi. Phone looks wrong.";
  if (s(f.pincode) && !/^[1-9][0-9]{5}$/.test(s(f.pincode))) return "Pincode must be a valid 6-digit number.";
  return "";
}

export function addEmployee(form) {
  return addDoc(collection(db, COL), { ...clean(form), active: true, createdAt: serverTimestamp() });
}

export function updateEmployee(id, form) {
  return updateDoc(doc(db, COL, id), clean(form));
}

export function setWorkerAdmin(id, workerAdmin) {
  return updateDoc(doc(db, COL, id), { workerAdmin });
}

export function setEmployeeActive(id, active) {
  return updateDoc(doc(db, COL, id), { active });
}

// Deletes the employee and every attendance / payroll row that points to them.
export async function deleteEmployee(id) {
  const batch = writeBatch(db);
  for (const col of ["attendance", "payrollEntries"]) {
    const snap = await getDocs(query(collection(db, col), where("employeeId", "in", [id, `${id}__admin`])));
    snap.forEach((d) => batch.delete(d.ref));
  }
  batch.delete(doc(db, COL, id));
  await batch.commit();
}

export function listenEmployees(callback, onError) {
  const q = query(collection(db, COL), orderBy("name", "asc"));
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError
  );
}
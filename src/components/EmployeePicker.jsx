// components/EmployeePicker.jsx — Company + Unit + Category + Employee name dropdowns and a search box.
// Used by both Attendance reports pages so they always filter the same way.
//   employees = every employee (active or not; filtering to active is done here)
//   value     = { group, unit, category, employeeId, search }
//   onChange  = (newValue) => void
// "Company" is the employee Group (SIEC, ST, Casuals ...). Casuals have no Unit or Category, so both are hidden for them.
import { CASUALS_GROUP, groupOf, isCasualEmp } from "../lib/employees";

export const NO_PICK = { group: "", unit: "", category: "", employeeId: "", search: "" };

const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

// the employees that match Company / Unit / Name / search
export function pickEmployees(all, v) {
  const q = (v.search || "").trim().toLowerCase();
  return all.filter((e) => {
    if (!e.active) return false;
    if (v.group && groupOf(e) !== v.group) return false;
    if (v.group !== CASUALS_GROUP && v.unit && e.unit !== v.unit) return false;
    if (v.group !== CASUALS_GROUP && v.category && e.category !== v.category) return false;
    if (v.employeeId && e.id !== v.employeeId) return false;
    if (q && !`${e.name || ""} ${e.code || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export default function EmployeePicker({ employees, value, onChange }) {
  const active = employees.filter((e) => e.active);
  const isCasuals = value.group === CASUALS_GROUP;
  // the Name dropdown only lists people who match the Company / Unit chosen
  const nameChoices = active
    .filter((e) => (!value.group || groupOf(e) === value.group) && (isCasuals || !value.unit || e.unit === value.unit)
      && (isCasuals || !value.category || e.category === value.category))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  const patch = (p) => onChange({ ...value, ...p });
  return (
    <>
      <label className="field">Company
        <select className="staff-filter" value={value.group}
          onChange={(ev) => patch({ group: ev.target.value, unit: "", category: "", employeeId: "" })}>
          <option value="">All companies</option>
          {uniq([CASUALS_GROUP, ...active.map(groupOf)]).map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      {!isCasuals && (
        <>
        <label className="field">Unit
          <select className="staff-filter" value={value.unit}
            onChange={(ev) => patch({ unit: ev.target.value, employeeId: "" })}>
            <option value="">All units</option>
            {uniq(active.filter((e) => !isCasualEmp(e)).map((e) => e.unit)).map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label className="field">Category
          <select className="staff-filter" value={value.category}
            onChange={(ev) => patch({ category: ev.target.value, employeeId: "" })}>
            <option value="">All categories</option>
            {uniq(active.filter((e) => !isCasualEmp(e)).map((e) => e.category)).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        </>
      )}
      <label className="field">Name
        <select className="staff-filter" value={value.employeeId} onChange={(ev) => patch({ employeeId: ev.target.value })}>
          <option value="">All employees</option>
          {nameChoices.map((e) => <option key={e.id} value={e.id}>{e.name}{e.code ? ` (${e.code})` : ""}</option>)}
        </select>
      </label>
      <label className="field">Search
        <input value={value.search} onChange={(ev) => patch({ search: ev.target.value })}
          placeholder="name or employee ID" style={{ minWidth: 220 }} />
      </label>
    </>
  );
}

// components/StaffFilters.jsx — the Group, Unit and Category dropdowns used on the
// Attendance, Salaries and List of employees pages.
//   value    = { group, unit, category }   ("" = all)
//   onChange = (newValue) => void
// "Casuals" is a Group of its own: when it is chosen, Unit and Category are not shown (and not applied).
import { CASUALS_GROUP, groupOf, isCasualEmp } from "../lib/employees";
import "./StaffFilters.css";

export const NO_FILTER = { group: "", unit: "", category: "" };

export const matchesFilter = (e, f) => {
  if (f.group && groupOf(e) !== f.group) return false;
  if (f.group === CASUALS_GROUP) return true;              // casuals have no unit / category
  return (!f.unit || e.unit === f.unit) && (!f.category || e.category === f.category);
};

export const noFilterChosen = (f) => !f.group && !f.unit && !f.category;

const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b));

// hideCasuals: leave "Casuals" out of the Group list (e.g. the Payslip page, where casuals get no payslip)
export default function StaffFilters({ employees, value, onChange, hideCasuals = false }) {
  const set = (key) => (ev) => onChange({ ...value, [key]: ev.target.value });
  const onGroup = (ev) => {
    const group = ev.target.value;
    // choosing Casuals clears Unit / Category, which do not apply to casuals
    onChange(group === CASUALS_GROUP ? { group, unit: "", category: "" } : { ...value, group });
  };
  const isCasualsGroup = value.group === CASUALS_GROUP;
  const others = employees.filter((e) => !isCasualEmp(e));   // Unit / Category lists come from the non-casual staff
  return (
    <>
      <label className="field">Group
        <select className="staff-filter" value={value.group} onChange={onGroup}>
          <option value="">All groups</option>
          {uniq([...(hideCasuals ? [] : [CASUALS_GROUP]), ...employees.filter((e) => !hideCasuals || !isCasualEmp(e)).map(groupOf)]).map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      {!isCasualsGroup && (
        <>
          <label className="field">Unit
            <select className="staff-filter" value={value.unit} onChange={set("unit")}>
              <option value="">All units</option>
              {uniq(others.map((e) => e.unit)).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </label>
          <label className="field">Category
            <select className="staff-filter" value={value.category} onChange={set("category")}>
              <option value="">All categories</option>
              {uniq(others.map((e) => e.category)).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </>
      )}
    </>
  );
}
// pages/ManageEmployees/ManageEmployees.jsx — view full details, edit, deactivate/activate, delete
import { useEffect, useMemo, useRef, useState } from "react";
import { listenEmployees, updateEmployee, validateEmployee, setEmployeeActive, deleteEmployee, CASUALS_GROUP, groupOf, isCasualEmp } from "../../lib/employees";
import EmployeeForm from "../../components/EmployeeForm";
import { exportXlsx, exportPdf } from "../../lib/exportFile";

const UNITS = ["Unit 1", "Unit 2"];
const CATEGORIES = ["Directors", "Admin Staff", "Field Staff", "Workers"]; // Casuals is a Group, not a Category
const isWorker = (e) => e.category === "Workers";
// "123456789012" -> "1234 5678 9012"
const fmtAadhar = (v) => {
  const d = String(v || "").replace(/\D/g, "").slice(0, 12);
  return d ? d.replace(/(\d{4})(?=\d)/g, "$1 ") : "";
};
const inr = (n) => Number(n || 0).toLocaleString("en-IN");
const dash = (v) => (v === undefined || v === null || v === "" ? "—" : v);
// "2000-03-25" -> "25-03-2000"
const fmtDate = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split("-").reverse().join("-") : dash(d));

const detailGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: "14px 20px" };
const detailLabel = { fontSize: 12.5, color: "var(--text-muted)", marginBottom: 2 };
const detailValue = { fontSize: 15, fontWeight: 600, wordBreak: "break-word" };

function Detail({ label, value }) {
  return (
    <div>
      <div style={detailLabel}>{label}</div>
      <div style={detailValue}>{dash(value)}</div>
    </div>
  );
}

// Double-click to edit in place; Enter or clicking away saves, Esc cancels.
function EditableCell({ value, onSave, type = "text", inputMode, placeholder, children }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const done = useRef(false); // stops Enter + blur from saving twice
  const start = () => { done.current = false; setDraft(value || ""); setEditing(true); };
  const finish = (save) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    if (save && draft.trim() !== String(value || "").trim()) onSave(draft.trim());
  };
  if (!editing) {
    return (
      <td onDoubleClick={start} title="Double-click to edit" style={{ cursor: "text" }}>
        {children}
      </td>
    );
  }
  return (
    <td>
      <input
        autoFocus
        type={type}
        inputMode={inputMode}
        placeholder={placeholder}
        value={draft}
        onChange={(ev) => setDraft(ev.target.value)}
        onFocus={(ev) => ev.target.select()}
        onBlur={() => finish(true)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter") finish(true);
          else if (ev.key === "Escape") finish(false);
        }}
        style={{ width: "100%", minWidth: 150, padding: "4px 8px", font: "inherit" }}
      />
    </td>
  );
}

function Section({ title, children }) {
  return (
    <section style={{ marginBottom: 20 }}>
      <h3 style={{ margin: "0 0 10px", fontSize: 15, color: "var(--navy)", borderBottom: "1px solid var(--border)", paddingBottom: 6 }}>{title}</h3>
      <div style={detailGrid}>{children}</div>
    </section>
  );
}

export default function ManageEmployees() {
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState("all"); // all | active | inactive
  const [groupFilter, setGroupFilter] = useState("all");
  const [unitFilter, setUnitFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState({ type: "", text: "" });
  const [selectedIds, setSelectedIds] = useState([]); // ticked rows

  useEffect(
    () => listenEmployees(setEmployees, (e) => setNotice({ type: "error", text: e.message })),
    []
  );

  const groups = useMemo(() => [...new Set([CASUALS_GROUP, ...employees.map(groupOf)].filter(Boolean))].sort(), [employees]);
  const casualsGroup = groupFilter === CASUALS_GROUP; // Unit / Category do not apply to casuals

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .slice()
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }))
      .filter((e) => {
      if (show === "active" && !e.active) return false;
      if (show === "inactive" && e.active) return false;
      if (groupFilter !== "all" && groupOf(e) !== groupFilter) return false;
      if (!casualsGroup && unitFilter !== "all" && e.unit !== unitFilter) return false;
      if (!casualsGroup && categoryFilter !== "all" && e.category !== categoryFilter) return false;
      return (
        !q ||
        [e.name, e.email, groupOf(e), e.unit, e.category, e.designation, e.phone].some((v) => (v || "").toLowerCase().includes(q))
      );
    });
  }, [employees, search, show, groupFilter, unitFilter, categoryFilter]);

  // save one field (phone / email) straight from the table
  const saveField = (emp, field, value) => {
    const next = { ...emp, [field]: value };
    const err = validateEmployee(next, employees, emp.id);
    if (err) return setNotice({ type: "error", text: err });
    run(() => updateEmployee(emp.id, next), `${emp.name}'s ${field === "phone" ? "phone number" : "email"} was updated.`);
  };

  const run = async (fn, okText) => {
    try { await fn(); setNotice({ type: "ok", text: okText }); }
    catch (e) { setNotice({ type: "error", text: e.message }); }
  };

  // ---- PDF / Excel of the list on screen (same filters, same columns) ----
  const download = async (kind) => {
    const text = (header, get) => ({ header, value: get, align: "left" });
    const money = (header, get) => ({ header, value: get });
    const yes = (v) => (v ? "Yes" : "No");
    const columns = [
      money("S.No", (r) => r.sno),
      text("Name", (e) => e.name || ""),
      text("Group", (e) => groupOf(e) || ""),
      text("Unit", (e) => e.unit || ""),
      text("Category", (e) => (isWorker(e) && e.workerAdmin ? "Workers cum Admin" : e.category || "")),
      text("Designation", (e) => e.designation || ""),
      text("Phone", (e) => e.phone || ""),
      text("Email", (e) => e.email || ""),
      money("Salary", (e) => Number((isWorker(e) ? e.actualSalary ?? e.grossSalary : e.grossSalary) || 0)),
      money("Paysheet", (e) => (isWorker(e) ? Number(e.statutorySalary || 0) : "")),
      money("PT", (e) => (isWorker(e) ? Number(e.professionalTax || 0) : "")),
      text("EPF", (e) => yes(e.epf)),
      text("ESI", (e) => yes(e.esi)),
      text("OT", (e) => (isWorker(e) ? yes(e.otApplicable !== false) : "")),
      text("Status", (e) => (e.active ? "Active" : "Inactive")),
    ];
    // PDF: active employees only, without Phone / Email / Status, with equal gaps in all columns. Excel keeps everything.
    const pdf = kind === "pdf";
    const list = pdf ? rows.filter((e) => e.active) : rows;
    if (pdf && !list.length) return setNotice({ type: "error", text: "No active employees to put in the PDF." });
    const opts = {
      title: "Employee list", group: groupFilter === "all" ? "All" : groupFilter, unit: casualsGroup || unitFilter === "all" ? "All" : unitFilter,
      columns: pdf ? columns.filter((c) => !["Phone", "Email", "Status"].includes(c.header)) : columns,
      evenGaps: true,
      centerHeaders: ["S.No", "Unit", "PT", "EPF", "ESI", "OT"],
      rows: list.map((e, i) => ({ ...e, sno: i + 1 })), plain: true, centered: true,
    };
    try {
      if (kind === "pdf") await exportPdf(opts, "employees.pdf");
      else await exportXlsx(opts, "employees.xlsx");
    } catch (e) { setNotice({ type: "error", text: e.message }); }
  };

  // ---- tick boxes + the action bar above the table ----
  const selected = rows.filter((e) => selectedIds.includes(e.id)); // only rows that are still visible
  const one = selected.length === 1 ? selected[0] : null;
  // Only one row can be ticked: the latest tick replaces the older one (ticking the same row again clears it)
  const toggle = (id) => setSelectedIds((ids) => (ids.includes(id) ? [] : [id]));
  const anyActive = selected.some((e) => e.active);

  const toggleActive = () => {
    const targets = anyActive ? selected.filter((e) => e.active) : selected;
    const makeActive = !anyActive;
    run(
      () => Promise.all(targets.map((e) => setEmployeeActive(e.id, makeActive))),
      targets.length === 1
        ? `${targets[0].name} is now ${makeActive ? "active" : "inactive"}.`
        : `${targets.length} employees are now ${makeActive ? "active" : "inactive"}.`
    );
  };

  const removeSelected = () => {
    if (!selected.length) return;
    const what = selected.length === 1 ? selected[0].name : `${selected.length} employees`;
    if (!window.confirm(`Delete ${what}? This also removes their attendance and payroll entries and cannot be undone.\n\nTip: use Deactivate to keep history.`)) return;
    setViewing(null);
    const ids = selected.map((e) => e.id);
    run(() => Promise.all(ids.map((id) => deleteEmployee(id))), `${what} ${selected.length === 1 ? "was" : "were"} deleted.`)
      .then(() => setSelectedIds((cur) => cur.filter((id) => !ids.includes(id))));
  };

  // keep the open detail dialog in sync with live data
  const viewed = viewing ? employees.find((e) => e.id === viewing.id) || viewing : null;

  return (
    <div className="page">
      <h1>Manage employees</h1>
      <p className="sub">{employees.length} employees.</p>
      {notice.text && <div className={`msg ${notice.type}`}>{notice.text}</div>}

      <div className="toolbar">
        <label className="field">Search
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="name, ID, email, phone, designation" style={{ minWidth: 260 }} />
        </label>
        <label className="field">Group
          <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <option value="all">All groups</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        {!casualsGroup && (
          <>
            <label className="field">Unit
              <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
                <option value="all">All units</option>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </label>
            <label className="field">Category
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </>
        )}
        <label className="field">Show
          <select value={show} onChange={(e) => setShow(e.target.value)}>
            <option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
          </select>
        </label>
        <button className="btn secondary" disabled={!rows.length} onClick={() => download("pdf")}>Download PDF</button>
        <button className="btn secondary" disabled={!rows.length} onClick={() => download("xlsx")}>Export Excel</button>
      </div>

      {/* actions for the ticked rows; blanked out until a row is ticked */}
      {/* stays fixed at the top of the screen while the list is scrolled, so View / Edit / Deactivate / Delete are always in reach */}
      <style>{`
        .emp-actions { position: sticky; top: 0; z-index: 50; background: var(--bg); padding: 10px 0; margin-bottom: 10px; border-bottom: 1px solid var(--border); align-items: center; }
        @media (max-width: 720px) { .emp-actions { top: 64px; } }   /* below the mobile header */
      `}</style>
      <div className="toolbar emp-actions">
        <button className="btn small" disabled={!one} onClick={() => setViewing(one)}>View</button>
        <button className="btn small secondary" disabled={!one} onClick={() => setEditing(one)}>Edit</button>
        <button className="btn small secondary" disabled={!selected.length} onClick={toggleActive}>
          {selected.length && !anyActive ? "Activate" : "Deactivate"}
        </button>
        <button className="btn small danger" disabled={!selected.length} onClick={removeSelected}>Delete</button>
        <span style={{ color: "var(--text-muted)", fontSize: 14 }}>
          {selected.length ? `${selected.length} selected` : "Tick a row to use these options · double-click Phone or Email to edit"}
        </span>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th style={{ width: 36 }}></th>
              <th>S.No</th><th>Name</th><th>Group</th><th>Unit</th><th>Category</th><th>Designation</th><th>Phone</th><th>Email</th>
              <th className="num">Salary ₹</th><th className="num">Paysheet ₹</th><th className="num">PT ₹</th><th>EPF</th><th>ESI</th><th>OT</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e, i) => (
              <tr key={e.id} style={selectedIds.includes(e.id) ? { background: "#eef5f1" } : undefined}>
                <td><input type="checkbox" checked={selectedIds.includes(e.id)} onChange={() => toggle(e.id)} aria-label={`Select ${e.name}`} /></td>
                <td>{i + 1}</td>
                <td><strong>{e.name}</strong></td>
                <td>{dash(groupOf(e))}</td>
                <td>{dash(e.unit)}</td>
                <td>{dash(e.category)}</td>
                <td>{dash(e.designation)}</td>
                <EditableCell value={e.phone} inputMode="tel" placeholder="Phone" onSave={(v) => saveField(e, "phone", v)}>{dash(e.phone)}</EditableCell>
                <EditableCell value={e.email} type="email" inputMode="email" placeholder="Email" onSave={(v) => saveField(e, "email", v)}>{e.email || "—"}</EditableCell>
                <td className="num">{inr(isWorker(e) ? e.actualSalary ?? e.grossSalary : e.grossSalary)}</td>
                <td className="num">{isWorker(e) ? inr(e.statutorySalary) : "—"}</td>
                <td className="num">{isWorker(e) ? inr(e.professionalTax) : "—"}</td>
                <td>{e.epf ? "Yes" : "No"}</td><td>{e.esi ? "Yes" : "No"}</td>
                <td>{isWorker(e) ? (e.otApplicable === false ? "No" : "Yes") : "—"}</td>
                <td><span className={`badge ${e.active ? "green" : "grey"}`}>{e.active ? "Active" : "Inactive"}</span></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={16} className="empty">No employees match. Try a different search or filter.</td></tr>}
          </tbody>
        </table>
      </div>

      {/* ---------- full details ---------- */}
      {viewed && (
        <div className="modal-backdrop" onClick={() => setViewing(null)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
              <div>
                <h2 style={{ margin: 0 }}>{viewed.name}</h2>
                <div style={{ color: "var(--text-muted)", marginTop: 2 }}>
                  <span className={`badge ${viewed.active ? "green" : "grey"}`}>{viewed.active ? "Active" : "Inactive"}</span>
                </div>
              </div>
              <button className="btn small secondary" onClick={() => setViewing(null)}>Close</button>
            </div>

            <Section title="Personal">
              <Detail label="Gender" value={viewed.gender} />
              <Detail label="Blood group" value={viewed.bloodGroup} />
              <Detail label="Date of birth" value={fmtDate(viewed.dob)} />
              <Detail label="Phone" value={viewed.phone} />
              <Detail label="Email" value={viewed.email} />
            </Section>

            <Section title="Employment">
              <Detail label="Group" value={groupOf(viewed)} />
              <Detail label="Unit" value={viewed.unit} />
              <Detail label="Category" value={viewed.category} />
              <Detail label="Designation" value={viewed.designation} />
              <Detail label="Date of joining" value={fmtDate(viewed.doj)} />
              {isWorker(viewed) ? (
                <>
                  <Detail label="Salary (₹ / month)" value={inr(viewed.actualSalary ?? viewed.grossSalary)} />
                  <Detail label="Paysheet (₹ / month)" value={inr(viewed.statutorySalary)} />
                  <Detail label="Professional tax (₹ / month)" value={inr(viewed.professionalTax)} />
                  <Detail label="OT applicable" value={viewed.otApplicable === false ? "No" : "Yes"} />
                  <Detail label="Worker cum Admin" value={viewed.workerAdmin ? "Yes" : "No"} />
                </>
              ) : (
                <Detail label="Salary (₹ / month)" value={inr(viewed.grossSalary)} />
              )}
              <Detail label="EPF applicable" value={viewed.epf ? "Yes" : "No"} />
              <Detail label="ESI applicable" value={viewed.esi ? "Yes" : "No"} />
              <Detail label="PT applicable" value={viewed.ptApplicable ? "Yes" : "No"} />
              <Detail label="Above 58 years EPF applicable" value={viewed.epfAbove58 ? "Yes" : "No"} />
            </Section>

            <Section title="Identity">
              <Detail label="Aadhar number" value={fmtAadhar(viewed.aadhar)} />
              <Detail label="PAN number" value={(viewed.pan || "").toUpperCase()} />
            </Section>

            <Section title="Address">
              <Detail label="C/o" value={viewed.co} />
              <Detail label="H.No" value={viewed.houseNo} />
              <Detail label="Village/Town" value={viewed.village} />
              <Detail label="Post Office" value={viewed.postOffice} />
              <Detail label="Police station" value={viewed.policeStation} />
              <Detail label="Mandal/Tahsil" value={viewed.mandal} />
              <Detail label="District" value={viewed.district} />
              <Detail label="State" value={viewed.state} />
              <Detail label="Pin code" value={viewed.pincode} />
            </Section>

            <Section title="Bank">
              <Detail label="Bank name" value={viewed.bankName} />
              <Detail label="Branch name" value={viewed.branchName} />
              <Detail label="Account number" value={viewed.accountNumber} />
              <Detail label="IFSC" value={viewed.ifsc} />
            </Section>

            <div className="toolbar" style={{ marginBottom: 0 }}>
              <button className="btn" onClick={() => { setEditing(viewed); setViewing(null); }}>Edit</button>
              <button className="btn secondary" onClick={() => setViewing(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- edit ---------- */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(ev) => ev.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Edit {editing.name}</h2>
            <EmployeeForm
              initial={editing}
              existing={employees}
              exceptId={editing.id}
              submitLabel="Save changes"
              onCancel={() => setEditing(null)}
              onSubmit={async (form) => {
                await updateEmployee(editing.id, form);
                setNotice({ type: "ok", text: `${form.name.trim()} was updated.` });
                setEditing(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
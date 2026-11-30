// pages/Approvals/Approvals.jsx
// Admin / Director: approve or reject new accounts, change anyone's role
// (including your own), delete accounts (not your own).
import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { listenUsers, approveUser, rejectUser, changeRole, deleteUserAccess } from "../../lib/users";
import { ROLES, roleLabel, roleChangeBlockReason, deleteBlockReason } from "../../lib/permissions";
import { countAttendance, deleteAttendance } from "../../lib/attendance";
import { todayStr, dayLabel } from "../../lib/dates";

const TABS = [
  { label: "Pending", status: "pending" },
  { label: "Approved", status: "approved" },
  { label: "Rejected", status: "rejected" },
];

export default function Approvals() {
  const { profile } = useAuth();
  const [tab, setTab] = useState(TABS[0]);
  const [users, setUsers] = useState([]);
  const [drafts, setDrafts] = useState({}); // uid -> role chosen in the dropdown
  const [busyUid, setBusyUid] = useState(null);
  const [notice, setNotice] = useState({ type: "", text: "" });

  // Delete attendance (all employees)
  const [scope, setScope] = useState("all"); // "all" | "range"
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [wiping, setWiping] = useState(false);

  useEffect(() => listenUsers(setUsers, (e) => setNotice({ type: "error", text: e.message })), []);

  const list = users.filter((u) => u.status === tab.status);
  const roleFor = (u) => drafts[u.uid] || u.role || u.requestedRole || "Employee";

  const act = async (u, fn, okText) => {
    setBusyUid(u.uid);
    try { await fn(); setNotice({ type: "ok", text: okText }); }
    catch (e) { setNotice({ type: "error", text: e.message }); }
    finally { setBusyUid(null); }
  };

  const saveRole = (u) => {
    const role = roleFor(u);
    const block = roleChangeBlockReason(profile, u, role, users);
    if (block) return setNotice({ type: "error", text: block });
    act(u, () => changeRole(u.uid, role), `${u.name} is now ${roleLabel(role)}.`);
  };

  const remove = (u) => {
    const block = deleteBlockReason(profile, u);
    if (block) return setNotice({ type: "error", text: block });
    if (!window.confirm(`Delete the account of ${u.name} (${u.email})? They will lose all access.`)) return;
    act(u, () => deleteUserAccess(u.uid), `${u.name}'s account was deleted.`);
  };

  const changeFrom = (v) => { setFrom(v); if (v && to && v > to) setTo(v); };
  const changeTo = (v) => { setTo(v); if (v && from && v < from) setFrom(v); };

  // Removes the posted attendance (status + OT) of EVERY employee: all of it, or only a From–To range.
  const wipeAttendance = async () => {
    const ranged = scope === "range";
    if (ranged && (!from || !to)) return setNotice({ type: "error", text: "Pick a From and To date." });
    const label = ranged ? `${dayLabel(from)} to ${dayLabel(to)}` : "ALL dates";
    setWiping(true);
    setNotice({ type: "", text: "" });
    try {
      const n = await countAttendance(ranged ? from : undefined, ranged ? to : undefined);
      if (!n) return setNotice({ type: "ok", text: "There is no attendance to delete." });
      if (!window.confirm(`Delete ${n} attendance record(s) of all employees for ${label}? This cannot be undone.`)) return;
      if ((window.prompt("Type DELETE to confirm.") || "").trim() !== "DELETE") {
        return setNotice({ type: "error", text: "Not confirmed - nothing was deleted." });
      }
      const done = await deleteAttendance(ranged ? from : undefined, ranged ? to : undefined);
      setNotice({ type: "ok", text: `Deleted ${done} attendance record(s) for ${label}.` });
    } catch (e) { setNotice({ type: "error", text: e.message }); }
    finally { setWiping(false); }
  };

  return (
    <div className="page">
      <h1>Approvals</h1>
      <p className="sub">The role a person picked at sign-up is only a request — you can keep or change it.</p>
      {notice.text && <div className={`msg ${notice.type}`}>{notice.text}</div>}

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.status} className={`tab ${tab.status === t.status ? "active" : ""}`} onClick={() => setTab(t)}>
            {t.label} ({users.filter((u) => u.status === t.status).length})
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Name</th><th>Email</th><th>Requested</th><th>Role</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {list.map((u) => {
              const isMe = u.uid === profile.uid;
              const busy = busyUid === u.uid;
              return (
                <tr key={u.uid}>
                  <td>{u.name}{isMe && <> <span className="badge grey">you</span></>}</td>
                  <td>{u.email}</td>
                  <td>{roleLabel(u.requestedRole)}</td>
                  <td>
                    <select className="input" value={roleFor(u)} disabled={busy}
                      onChange={(e) => setDrafts({ ...drafts, [u.uid]: e.target.value })}>
                      {ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                    </select>
                  </td>
                  <td>
                    <div className="toolbar" style={{ margin: 0 }}>
                      {tab.status === "pending" && (
                        <>
                          <button className="btn small" disabled={busy}
                            onClick={() => act(u, () => approveUser(u.uid, roleFor(u), profile.name), `${u.name} approved as ${roleLabel(roleFor(u))}.`)}>Approve</button>
                          <button className="btn small secondary" disabled={busy}
                            onClick={() => act(u, () => rejectUser(u.uid, profile.name), `${u.name} was rejected.`)}>Reject</button>
                        </>
                      )}
                      {tab.status === "approved" && (
                        <button className="btn small" disabled={busy || roleFor(u) === u.role} onClick={() => saveRole(u)}>Save role</button>
                      )}
                      {tab.status === "rejected" && (
                        <button className="btn small" disabled={busy}
                          onClick={() => act(u, () => approveUser(u.uid, roleFor(u), profile.name), `${u.name} approved as ${roleLabel(roleFor(u))}.`)}>Approve</button>
                      )}
                      {!isMe && <button className="btn small danger" disabled={busy} onClick={() => remove(u)}>Delete</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={5} className="empty">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 style={{ marginTop: 32 }}>Delete attendance</h2>
      <p className="sub">Removes the posted attendance (status and OT hours) of all employees. This cannot be undone.</p>
      <div className="toolbar">
        <label className="field">Delete
          <select value={scope} onChange={(e) => setScope(e.target.value)} disabled={wiping}>
            <option value="all">All attendance (every date)</option>
            <option value="range">Only a date range</option>
          </select>
        </label>
        {scope === "range" && (
          <>
            <label className="field">From date
              <input type="date" value={from} onChange={(e) => changeFrom(e.target.value)} disabled={wiping} />
            </label>
            <label className="field">To date
              <input type="date" value={to} min={from} onChange={(e) => changeTo(e.target.value)} disabled={wiping} />
            </label>
          </>
        )}
        <button className="btn danger" disabled={wiping} onClick={wipeAttendance}>
          {wiping ? "Deleting…" : "Delete attendance of all employees"}
        </button>
      </div>
    </div>
  );
}
// components/NavBar.jsx
// Sidebar on desktop, hamburger drawer on mobile. Links come from ONE list.

import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  canManageEmployees, canApprove, canUseSalaries, roleLabel,
} from "../lib/permissions";
import "./NavBar.css";

const BRAND = "Payroll Management";
// pages that live under each button group
const SALARY_REPORT_PATHS = ["/salaries", "/epf", "/esi", "/professional-tax", "/payslip"];
const ATTENDANCE_REPORT_PATHS = ["/attendance-reports/actual", "/attendance-reports/paysheet"];
const inPaths = (paths, pathname) => paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));

const ICONS = {
  attendance: <path d="M8 2v3M16 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 11 2 2 4-4" />,
  create: <path d="M15 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm9-2v6m3-3h-6" />,
  employees: <path d="M17 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1m8-9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3.5 3.5 0 0 1 0 6.8" />,
  salaries: <path d="M6 4h12M6 9h12M9 4c5 0 6 5 0 5l7 8M4 4h0" />,
  epf: <path d="M12 3v18M7 8l5-5 5 5M5 21h14M8 14h8" />,
  esi: <path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10zM12 9v5M9.5 11.5h5" />,
  ptax: <path d="M5 4h14v16H5zM9 8h6M9 12h6M9 16h3" />,
  payslip: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  actual: <path d="M8 2v3M16 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 11 2 2 4-4" />,
  paysheet: <path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4" />,
  reports: <path d="M5 3h10l4 4v14H5zM14 3v5h5M8 13h8M8 17h8M8 9h3" />,
  biodata: <path d="M4 4h16v16H4zM9 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm-3 6c0-2 1.5-3 3-3s3 1 3 3M14 8h4M14 12h4" />,
  approvals: <path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6zm-3 9 2.2 2.2L15.5 10" />,
};
const Icon = ({ name }) => (
  <svg className="nav-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICONS[name]}
  </svg>
);
const initials = (n = "") => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

export default function NavBar() {
  const { profile, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  // each report group opens by itself when one of its pages is showing
  const onSalaryPage = inPaths(SALARY_REPORT_PATHS, pathname);
  const onAttendancePage = inPaths(ATTENDANCE_REPORT_PATHS, pathname);
  const [open, setOpen] = useState({ "Salaries Reports": onSalaryPage, "Attendance Reports": onAttendancePage });
  useEffect(() => { if (onSalaryPage) setOpen((o) => ({ ...o, "Salaries Reports": true })); }, [onSalaryPage]);
  useEffect(() => { if (onAttendancePage) setOpen((o) => ({ ...o, "Attendance Reports": true })); }, [onAttendancePage]);
  if (!profile) return null;

  const links = [
    { to: "/attendance", label: "Attendance", icon: "attendance", show: true },
    { to: "/employees/new", label: "Create employee", icon: "create", show: canManageEmployees(profile) },
    { to: "/employees", label: "Manage employees", icon: "employees", show: canManageEmployees(profile), end: true },
    {
      label: "Salaries Reports", icon: "reports", show: canUseSalaries(profile), active: onSalaryPage,
      children: [
        { to: "/salaries", label: "Salaries", icon: "salaries" },
        { to: "/epf", label: "EPF", icon: "epf" },
        { to: "/esi", label: "ESI", icon: "esi" },
        { to: "/professional-tax", label: "Professional tax", icon: "ptax" },
        { to: "/payslip", label: "Payslip", icon: "payslip" },
      ],
    },
    {
      label: "Attendance Reports", icon: "attendance", show: canUseSalaries(profile), active: onAttendancePage,
      children: [
        { to: "/attendance-reports/actual", label: "Actual attendance", icon: "actual" },
        { to: "/attendance-reports/paysheet", label: "Paysheet attendance", icon: "paysheet" },
      ],
    },
    { to: "/biodata", label: "List of employees", icon: "biodata", show: canManageEmployees(profile) },
    { to: "/approvals", label: "Approvals", icon: "approvals", show: canApprove(profile) },
  ].filter((l) => l.show);

  const close = () => setMenuOpen(false);
  const cls = ({ isActive }) => (isActive ? "active" : "");
  // one list for the sidebar and the mobile drawer; each report group is a button that opens its pages underneath
  const renderLinks = (onNavigate) => links.map((l) => (l.children ? (
    <div key={l.label} className="nav-group">
      <button type="button" className={`nav-group-btn ${l.active ? "has-active" : ""}`}
        onClick={() => setOpen((o) => ({ ...o, [l.label]: !o[l.label] }))} aria-expanded={!!open[l.label]}>
        <Icon name={l.icon} />{l.label}
        <svg className={`nav-chevron ${open[l.label] ? "open" : ""}`} viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open[l.label] && (
        <div className="nav-sub">
          {l.children.map((c) => (
            <NavLink key={c.to} to={c.to} className={cls} onClick={onNavigate}><Icon name={c.icon} />{c.label}</NavLink>
          ))}
        </div>
      )}
    </div>
  ) : (
    <NavLink key={l.to} to={l.to} end={l.end} className={cls} onClick={onNavigate}><Icon name={l.icon} />{l.label}</NavLink>
  )));
  const who = (
    <span className="who">
      <span className="avatar">{initials(profile.name)}</span>
      <span className="who-text"><strong>{profile.name}</strong><small>{roleLabel(profile.role)}</small></span>
    </span>
  );

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="sidebar-brand-name">{BRAND}</span>
        </div>
        <nav className="sidebar-links">
          {renderLinks()}
        </nav>
        <div className="sidebar-user">
          <span className="sidebar-role">{who}</span>
          <button type="button" className="sidebar-logout" onClick={logout}>Logout</button>
        </div>
      </aside>

      <header className="mobile-header">
        <button type="button" className="hamburger-btn" onClick={() => setMenuOpen(true)}
          aria-label="Open navigation menu" aria-expanded={menuOpen}>
          <span></span><span></span><span></span>
        </button>
        <div className="mobile-brand"><span className="mobile-brand-name">{BRAND}</span></div>
      </header>

      {menuOpen && <div className="mobile-menu-overlay" onClick={close} aria-hidden="true" />}

      <aside className={`mobile-drawer ${menuOpen ? "open" : ""}`} aria-hidden={!menuOpen}>
        <div className="mobile-drawer-header">
          <div className="mobile-drawer-brand"><span>{BRAND}</span></div>
          <button type="button" className="mobile-close-btn" onClick={close} aria-label="Close navigation menu">×</button>
        </div>
        <div className="mobile-drawer-divider"></div>
        <nav className="mobile-drawer-links">
          {renderLinks(close)}
        </nav>
        <div className="mobile-drawer-user">
          <span className="mobile-drawer-role">{who}</span>
          <button type="button" className="mobile-drawer-logout" onClick={() => { close(); logout(); }}>Logout</button>
        </div>
      </aside>
    </>
  );
}
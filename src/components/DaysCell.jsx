// components/DaysCell.jsx — a "Days" cell that can be typed over by hand: double-click, type, Enter (or click away) to save.
// Clearing the box goes back to the automatic value. A hand-typed value is shown in bold.
//   value  = number shown       manual = true when it was typed by hand
//   onSave = (number | "") => Promise   ("" = back to automatic)
import { useState } from "react";
import "../pages/Salaries/Salaries.css";

export default function DaysCell({ value, manual, onSave }) {
  const [draft, setDraft] = useState(null); // null = not editing
  const finish = async (save) => {
    const d = draft;
    setDraft(null);
    if (!save || d === null) return;
    const n = d === "" ? "" : Number(d);
    if (n !== "" && (!Number.isFinite(n) || n < 0)) return;
    if ((n === "" && !manual) || n === value) return;   // nothing changed
    await onSave(n);
  };
  if (draft !== null) {
    return (
      <input
        className="cell-input" type="number" min="0" step="0.5" autoFocus placeholder={String(value)}
        style={{ width: 64 }}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onWheel={(e) => e.target.blur()}
        onBlur={() => finish(true)}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") finish(false); }}
      />
    );
  }
  return (
    <span className="adv-cell" style={manual ? { fontWeight: 700 } : undefined}
      title={manual ? "Typed by hand (double-click to change; clear it to go back to automatic)" : "Double-click to type your own days"}
      onDoubleClick={() => setDraft(String(value))}>
      {value}
    </span>
  );
}

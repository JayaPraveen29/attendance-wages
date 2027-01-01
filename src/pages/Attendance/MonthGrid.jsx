// Month grid: one row per employee, one column per day (P / H / L / A), with PDF and Excel export.
// Totals: a half day (H) is 0.5 P and 0.5 L, then L, A and OT hours (workers and casuals).
import { useEffect, useMemo, useState } from "react";
import { listenAttendanceDetails, STATUS_SHORT, calcStatus, isSundayDate } from "../../lib/attendance";
import { thisMonth, datesOfMonth, monthLabel } from "../../lib/dates";
import { exportXlsx } from "../../lib/exportFile";
import { companyHeading, PDF_SIGNATURES } from "../../lib/exportFormat";

// "2027-01-04" -> "M" (first letter of the weekday)
const dayLetter = (d) => {
  const [y, m, dd] = d.split("-").map(Number);
  return "SMTWTFS"[new Date(y, m - 1, dd).getDay()];
};

// 3 -> "3", 2.5 -> "2.5"
const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export default function MonthGrid({ employees }) {
  const [month, setMonth] = useState(thisMonth());
  const [map, setMap] = useState({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (!month) return undefined;
    const days = datesOfMonth(month);
    return listenAttendanceDetails(days[0], days[days.length - 1], setMap, (e) => setError(e.message), { raw: true });
  }, [month]);

  const days = month ? datesOfMonth(month) : [];
  const active = employees.filter((e) => e.active);

  // per employee: { present (half day = 0.5), leave, absent, ot }
  const totals = useMemo(() => {
    const out = {};
    for (const [key, r] of Object.entries(map)) {
      const id = key.slice(0, key.lastIndexOf("_"));
      const t = (out[id] = out[id] || { present: 0, leave: 0, absent: 0, medical: 0, esi: 0, ot: 0 });
      const st = calcStatus(r.status);   // CL / EL count as LS, HD CL / HD EL as HD Leave
      if (st === "Present") t.present += 1;
      else if (st === "Half day") { t.present += 0.5; t.leave += 0.5; } // no leave sanctioned: the other half is L
      else if (st === "HD Leave") { t.present += 0.5; t.leave += 0.5; } // 0.5 P + 0.5 LS
      else if (st === "LS" || st === "Leave") t.leave += 1;
      else if (st === "Absent") t.absent += 1;
      else if (st === "Medical") t.medical += 1;
      else if (st === "ESI") t.esi += 1;
      if (r.status) t.ot += r.ot || 0;
    }
    return out;
  }, [map]);

  // ---- export: same rows and cells as the table on screen ----
  const exportData = () => {
    const rows = active.map((e, i) => {
      const t = totals[e.id] || { present: 0, leave: 0, absent: 0, medical: 0, esi: 0, ot: 0 };
      return {
        sno: i + 1, name: e.name,
        cells: days.map((d) => STATUS_SHORT[map[`${e.id}_${d}`]?.status] || ""),
        p: t.present, l: t.leave, m: t.medical, e: t.esi, a: t.absent,
        ot: e.category === "Workers" || e.category === "Casuals" ? t.ot : "-",
      };
    });
    const columns = [
      { header: "S.No", value: (r) => r.sno },
      { header: "Name", value: (r) => r.name },
      ...days.map((d, i) => ({ header: `${Number(d.slice(8))}\n${dayLetter(d)}`, value: (r) => r.cells[i] })),
      { header: "P", value: (r) => r.p },
      { header: "L", value: (r) => r.l },
      { header: "M", value: (r) => r.m },
      { header: "E", value: (r) => r.e },
      { header: "A", value: (r) => r.a },
      { header: "OT", value: (r) => r.ot },
    ];
    // company heading: used only when everyone listed is in the same Group / Unit
    const same = (key) => {
      const values = [...new Set(active.map((e) => e[key] || ""))];
      return values.length === 1 && values[0] ? values[0] : "All";
    };
    return { columns, rows, group: same("group"), unit: same("unit") };
  };

  const downloadPdf = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const autoTable = (await import("jspdf-autotable")).default;
      const { columns, rows, group, unit } = exportData();
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const left = 25, right = 10, top = 20;   // left / top space for filing
      const centre = (left + pageW - right) / 2;

      let y = top;
      const company = companyHeading(group, unit);
      if (company) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(14);
        doc.text(company.name, centre, y, { align: "center" }); y += 5.5;
        doc.setFont("helvetica", "normal"); doc.setFontSize(9);
        company.address.forEach((line) => { doc.text(line, centre, y, { align: "center" }); y += 4; });
      }
      doc.setFont("helvetica", "bold"); doc.setFontSize(12);
      doc.text(`Attendance for the month of ${monthLabel(month)}`, centre, y + 2, { align: "center" });

      // widths in mm; total columns are 7 wide, each day column 5.4
      const columnStyles = { 0: { cellWidth: 9 }, 1: { cellWidth: 34, halign: "left" } };
      days.forEach((_, i) => { columnStyles[i + 2] = { cellWidth: 5.4, cellPadding: { top: 1, bottom: 1, left: 0.2, right: 0.2 } }; });
      for (let i = days.length + 2; i < columns.length; i += 1) columnStyles[i] = { cellWidth: 7 };

      autoTable(doc, {
        startY: y + 5,
        head: [columns.map((c) => c.header)],
        body: rows.map((r) => columns.map((c) => String(c.value(r)))),
        theme: "grid",
        tableWidth: "wrap",
        margin: { left, right, top, bottom: 10 },
        styles: { font: "helvetica", fontSize: 7.2, cellPadding: 1, halign: "center", lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0] },
        headStyles: { fillColor: [232, 238, 234], textColor: [0, 0, 0], fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles,
        didParseCell: (c) => {   // Sunday columns in yellow
          const d = days[c.column.index - 2];
          if (d && isSundayDate(d)) c.cell.styles.fillColor = [255, 235, 59];
        },
      });

      let sy = doc.lastAutoTable.finalY + 16;
      if (sy > pageH - 10) { doc.addPage(); sy = top + 5; }
      const tableRight = left + doc.lastAutoTable.columns.reduce((t, c) => t + c.width, 0);
      doc.setFont("helvetica", "normal"); doc.setFontSize(10);
      doc.text(PDF_SIGNATURES.left, left, sy);
      doc.text(PDF_SIGNATURES.center, (left + tableRight) / 2, sy, { align: "center" });
      doc.text(PDF_SIGNATURES.right, tableRight, sy, { align: "right" });
      doc.save(`attendance-${month}.pdf`);
    } catch (e) { setError(e.message); }
  };

  const downloadExcel = async () => {
    try {
      const { columns, rows, group, unit } = exportData();
      await exportXlsx({ title: "Attendance", monthText: monthLabel(month), group, unit, columns, rows, plain: true, yellowColumns: days.flatMap((d, i) => (isSundayDate(d) ? [i + 3] : [])) }, `attendance-${month}.xlsx`);
    } catch (e) { setError(e.message); }
  };

  return (
    <>
      <div className="toolbar">
        <label className="field">Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <button className="btn secondary" onClick={downloadPdf} disabled={!month || !active.length}>Download PDF</button>
        <button className="btn secondary" onClick={downloadExcel} disabled={!month || !active.length}>Export Excel</button>
      </div>
      {month && (
        <p className="sub">
          {monthLabel(month)} — P present · HD half day · L leave · M medical (50% pay) · E ESI leave (no pay) · A absent · HO holiday. In the totals, a half day without sanctioned leave is 0.5 P and 0.5 L.
        </p>
      )}
      {error && <div className="msg error">{error}</div>}
      <div className="table-wrap">
        <table className="data grid month">
          <thead>
            <tr>
              <th>S.No</th>
              <th>Name</th>
              {days.map((d) => <th key={d} className={`day ${isSundayDate(d) ? "sunday-col" : ""}`}>{Number(d.slice(8))}<br />{dayLetter(d)}</th>)}
              <th className="num">P</th><th className="num">L</th><th className="num">M</th><th className="num">E</th><th className="num">A</th><th className="num">OT</th>
            </tr>
          </thead>
          <tbody>
            {active.map((e, i) => {
              const t = totals[e.id] || { present: 0, leave: 0, absent: 0, medical: 0, esi: 0, ot: 0 };
              return (
                <tr key={e.id}>
                  <td>{i + 1}</td>
                  <td>{e.name}</td>
                  {days.map((d) => {
                    const s = map[`${e.id}_${d}`]?.status;
                    return <td key={d} className={`cell ${s ? s.replace(" ", "") : ""} ${isSundayDate(d) ? "sunday-col" : ""}`}>{s ? STATUS_SHORT[s] : ""}</td>;
                  })}
                  <td className="num">{num(t.present)}</td>
                  <td className="num">{t.leave}</td>
                  <td className="num">{t.medical}</td>
                  <td className="num">{t.esi}</td>
                  <td className="num">{t.absent}</td>
                  <td className="num">{e.category === "Workers" || e.category === "Casuals" ? num(t.ot) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
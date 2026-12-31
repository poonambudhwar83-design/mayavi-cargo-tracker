import ExcelJS from "exceljs";
import { labels, color } from "./personalAccounts.mjs";
export async function excel(doc) {
  const book = new ExcelJS.Workbook();
  book.properties.date1904 = doc.date1904;
  for (const s of doc.sheets) {
    const ws = book.addWorksheet(s.name);
    const items = new Map(s.items.map((t) => [t.row, t]));
    const widths = Array(s.width).fill(14);
    s.rows.forEach((row, r) => {
      const target = ws.getRow(r + 1),
        t = items.get(r);
      row.forEach((c, i) => {
        if (!c) return;
        const cell = target.getCell(i + 1);
        cell.value = c.t === "e" ? { error: c.w } : c.v;
        if (c.z) cell.numFmt = c.z;
        widths[i] = Math.min(80, Math.max(widths[i], c.w.length + 3));
      });
      const header = s.headers.includes(r);
      if (header || t)
        (header ? labels : t.fields).forEach(
          (v, i) => (target.getCell(s.width + i + 1).value = v),
        );
      if (header) target.font = { bold: true };
      const bg = t && color(t);
      for (let i = 1; i <= s.width + (s.header >= 0 ? 3 : 0); i++) {
        const cell = target.getCell(i);
        cell.alignment = { wrapText: true, vertical: "middle" };
        if (bg)
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF" + bg.slice(1) },
          };
      }
    });
    if (s.header >= 0) widths.push(26, 42, 42);
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  }
  return book.xlsx.writeBuffer();
}

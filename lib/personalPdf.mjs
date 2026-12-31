import { PDFDocument, PDFTextField, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  transactions,
  labels,
  checkFields,
  color,
} from "./personalAccounts.mjs";
const key = (doc, t, i) =>
  "PA_" + doc.id + "_" + doc.version + "_" + t.id + "_" + i;
const ink = rgb(0.09, 0.18, 0.3),
  line = rgb(0.75, 0.8, 0.87);
function fill(hex) {
  return hex
    ? rgb(
        ...hex
          .slice(1)
          .match(/../g)
          .map((n) => parseInt(n, 16) / 255),
      )
    : rgb(1, 1, 1);
}
export async function createPDF(doc, fontBytes) {
  const pdf = await PDFDocument.create(),
    form = pdf.getForm();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes);
  const widths = new Map();
  const serials = new Map(transactions(doc).map((t, i) => [t.id, i + 1]));
  const textSize = 13,
    leading = 18;
  function wrap(value, width) {
    const lines = [];
    for (const part of value.replace(/\t/g, "    ").split(/\r\n?|\n/)) {
      let s = "",
        length = 0;
      for (const ch of part) {
        if (!widths.has(ch))
          widths.set(ch, font.widthOfTextAtSize(ch, textSize));
        const w = widths.get(ch);
        if (length + w > width - 12) {
          lines.push(s);
          s = "";
          length = 0;
        }
        s += ch;
        length += w;
      }
      lines.push(s);
    }
    return lines;
  }
  for (const sheet of doc.sheets) {
    if (!sheet.rows.length) continue;
    const sizes = Array.from({ length: sheet.width }, (_, i) => {
      let n = 0;
      for (const row of sheet.rows) n = Math.max(n, row[i]?.w.length || 0);
      return Math.max(112, Math.min(345, n * 7 + 24));
    });
    const has = sheet.header >= 0;
    if (has) {
      sizes.unshift(64);
      sizes.push(205, 280, 280);
    }
    const firstField = sheet.width + 1;
    const pageWidth = Math.max(1190, 56 + sizes.reduce((a, b) => a + b, 0));
    if (pageWidth > 14400) throw Error("Too many columns for a PDF page.");
    const uncertain = new Set(
      (doc.review || [])
        .filter((r) => doc.sheets[r.sheet] === sheet)
        .map((r) => r.row),
    );
    const items = new Map(sheet.items.map((t) => [t.row, t]));
    const columns = has
      ? [
          "Sr. No.",
          ...sheet.rows[sheet.header].map((c) => c?.w || ""),
          ...labels,
        ]
      : sizes.map((_, i) => "Column " + (i + 1));
    const header = columns.map((v, i) => wrap(v, sizes[i]));
    const height = (arr) =>
      Math.max(...arr.map((a) => a.length)) * leading + 12;
    const hh = height(header);
    const pageHeight = Math.max(960, hh + 230);
    if (pageHeight >= pageWidth)
      throw Error("Heading too long for landscape PDF.");
    let page, y;
    function draw(lines, h, bg, t) {
      let x = 28;
      sizes.forEach((width, i) => {
        page.drawRectangle({
          x,
          y: y - h,
          width,
          height: h,
          color: bg,
          borderWidth: 0.45,
          borderColor: line,
        });
        (lines[i] || []).forEach((text, j) =>
          page.drawText(text, {
            font,
            size: textSize,
            x: x + 5,
            y: y - 19 - j * leading,
            color: ink,
          }),
        );
        if (t && i >= firstField) {
          const k = i - firstField,
            field = form.createTextField(key(doc, t, k));
          field.enableMultiline();
          field.addToPage(page, {
            x: x + 3,
            y: y - h + 3,
            width: width - 6,
            height: h - 6,
            backgroundColor: bg,
            borderColor: line,
            borderWidth: 0.5,
            textColor: ink,
            font,
          });
          field.setFontSize(textSize);
          field.setText(t.fields[k]);
          field.updateAppearances(font);
        }
        x += width;
      });
      y -= h;
    }
    function next() {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - 44;
      page.drawText(
        "Personal Accounts    /    " +
          sheet.name +
          "    /    Page " +
          pdf.getPageCount(),
        { font, size: 12, x: 28, y: y + 16, color: ink },
      );
      draw(header, hh, fill("#E6EFFA"));
    }
    next();
    for (const [r, row] of sheet.rows.entries()) {
      // Give the browser time to paint and handle input on long statements.
      if (r % 12 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      if (sheet.headers.includes(r)) continue;
      const t = items.get(r);
      const lines = row.map((c, i) =>
        wrap(c?.w || "", sizes[i + (has ? 1 : 0)]),
      );
      if (has) lines.unshift([t ? String(serials.get(t.id)) : ""]);
      if (!t && row.every((c) => !c)) continue;
      const bg = fill(t ? color(t) : uncertain.has(r) ? "#FFF0B5" : "");
      const writing = t
        ? Math.max(
            80,
            height(t.fields.map((s, i) => wrap(s, sizes[firstField + i]))) + 14,
          )
        : 0;
      if (writing > pageHeight - hh - 72)
        throw Error("Entry too long for one form field on row " + (r + 1));
      while (height(lines) > pageHeight - hh - 72) {
        const n = Math.floor((y - 40) / leading);
        if (n > 0)
          draw(
            lines.map((a) => a.splice(0, n)),
            n * leading + 12,
            bg,
          );
        next();
      }
      const h = Math.max(writing, height(lines));
      if (y - h < 28) next();
      draw(lines, h, bg, t);
    }
  }
  return pdf.save({ updateFieldAppearances: false });
}
export async function readPDF(doc, bytes) {
  const pdf = await PDFDocument.load(bytes),
    fields = pdf.getForm().getFields();
  const map = new Map(fields.map((f) => [f.getName(), f]));
  const rows = transactions(doc);
  if (fields.length !== rows.length * 3 || map.size !== fields.length)
    throw Error(
      "Missing or duplicate PDF fields. Use the original fillable PDF.",
    );
  const edits = {};
  for (const t of rows) {
    const values = labels.map((_, i) => {
      const f = map.get(key(doc, t, i));
      if (!(f instanceof PDFTextField))
        throw Error("Wrong statement or outdated PDF. Download a fresh copy.");
      return f.getText() ?? "";
    });
    checkFields(t, values, true);
    edits[t.id] = values;
  }
  return edits;
}

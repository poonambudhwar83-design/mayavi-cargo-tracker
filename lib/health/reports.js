import { nutrients, metrics } from './model.mjs';

const columns = [['date', 'Date'], ...Object.entries({...nutrients, ...metrics}).map(([key, [label, unit]]) =>
  [key, String(label) + ' (' + unit + ')']), ['incomplete', 'Partial nutrients']];
const format = value => value == null ? '—' : typeof value === 'number' ? Number(value.toFixed(2)) : value;

export async function exportReport(formatName, rows) {
  if (formatName === 'xlsx') {
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Daily totals', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map(([, header]) => ({ header, width: Math.max(14, header.length + 3) }));
    sheet.getRow(1).font = { bold: true };
    rows.forEach(row => sheet.addRow(columns.map(([key]) => row[key] ?? null)));
    sheet.addRow([]);
    sheet.addRow(['Nutrition values are estimates. Blank nutrient cells indicate unavailable values.']);
    return [await book.xlsx.writeBuffer(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  }
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let offset = 0; offset < rows.length; offset += 20) {
    const page = pdf.addPage([1120, 550]);
    const draw = (value, x, y, size = 10, font = normal) => page.drawText(String(value), { x, y, size, font, color: rgb(.08, .17, .16) });
    draw('Mayavi Health | Nutrition and weight progress', 28, 512, 23, bold);
    draw(rows[0].date + ' to ' + rows.at(-1).date + ' | Nutrition values are estimates', 28, 488, 11);
    const headers = ['Date', 'kcal', 'Protein g', 'Carbs g', 'Fat g', 'Fibre g', 'Sugar g', 'Sodium mg', 'Calcium mg', 'Iron mg', 'Water ml', 'Walk min', 'Steps', 'Yoga min', 'Exercise min', 'Weight kg', 'Partial'];
    headers.forEach((header, index) => draw(header, 28 + index * 64, 453, 8, bold));
    rows.slice(offset, offset + 20).forEach((row, index) => columns.forEach(([key], col) =>
      draw(key === 'incomplete' ? row[key] ? 'Yes' : '' : format(row[key]), 28 + col * 64, 430 - index * 19, 9)));
  }
  return [await pdf.save(), 'application/pdf'];
}

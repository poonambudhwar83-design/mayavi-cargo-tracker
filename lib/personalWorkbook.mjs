import * as XLSX from "@e965/xlsx";
import { transaction, transactions } from "./personalAccounts.mjs";
const clean = (v) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
function columns(row) {
  const h = row.map((c) => clean(c?.w));
  const find = (re) => h.findIndex((x) => re.test(x));
  const primary = find(/narration|particular|description|^narr$/);
  const note =
    primary >= 0 ? primary : find(/details|remarks|^transactiontext$/);
  const credit = find(
    /^(?:txn|transaction)?(?:credit(?:s|ed)?|cr|deposit(?:s)?|moneyin|receipts?)(?:amount|amt|inr|rs|cr|in|rupees|credit|deposit|s)*$|^(?:amount|amt)cr$/,
  );
  const debit = find(
    /^(?:txn|transaction)?(?:debit(?:s|ed)?|dr|withdrawa?ls?|moneyout|payments?)(?:amount|amt|inr|rs|dr|in|rupees|debit|withdrawal|s)*$|^(?:amount|amt)dr$/,
  );
  const amount = find(/^(txn|transaction)?(amt|amount)(inr|rs)?$/);
  const side = find(
    /^(crdr|drcr|type|txntype|transactiontype|debitcredit|creditdebit|dc|cd|drcrindicator)$/,
  );
  const date = find(/date|^(?:txn|tran|trans|transaction)?dt$/);
  return note >= 0 && ((credit >= 0 && debit >= 0) || amount >= 0)
    ? { note, credit, debit, amount, side, date }
    : null;
}
function money(cell) {
  const raw = String(cell?.v ?? "")
    .trim()
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/(?:inr|rs\.?|₹|[cd]\.?r\.?|,|\s|\(|\)|\/-$)/gi, "");
  if (!raw || /^(?:[-–—]+|nil|n\/?a|\*+|=+)$/i.test(raw)) return 0;
  const n = Math.abs(Number(raw)) * 100;
  if (
    !Number.isSafeInteger(Math.round(n)) ||
    Math.abs(n - Math.round(n)) > 0.001
  )
    return null;
  return Math.round(n);
}
function month(cell, date1904) {
  if (!cell) return "";
  if (typeof cell.v === "number") {
    const d = XLSX.SSF.parse_date_code(cell.v, { date1904 });
    return d ? d.y + "-" + String(d.m).padStart(2, "0") : "";
  }
  const s = cell.w.trim(),
    m = s.match(/^(\d{1,4})[-/. ](\d{1,2}|[a-z]+)[-/. ](\d{2,4})/i);
  if (!m) return "";
  let y = m[1].length === 4 ? m[1] : m[3];
  let mo =
    Number(m[2]) ||
    "jan feb mar apr may jun jul aug sep oct nov dec"
      .split(" ")
      .indexOf(m[2].toLowerCase().slice(0, 3)) + 1;
  return mo > 0 && mo <= 12
    ? (y.length === 2 ? "20" : "") + y + "-" + String(mo).padStart(2, "0")
    : "";
}
export function parse(bytes, id, title) {
  const wb = XLSX.read(bytes, { type: "array", cellNF: true, cellText: true });
  const date1904 = !!wb.Workbook?.WBProps?.date1904;
  const review = [];
  let budget = 500000;
  const sheets = wb.SheetNames.map((name, index) => {
    const sheet = wb.Sheets[name],
      range = XLSX.utils.decode_range(sheet["!ref"] || "A1");
    const width = range.e.c + 1;
    if (width > 16381 || (budget -= width * (range.e.r + 1)) < 0)
      throw Error("Workbook too large. Upload a shorter statement.");
    let header = -1,
      cols;
    const rows = [],
      items = [],
      headers = [];
    for (let r = 0; r <= range.e.r; r++) {
      const row = Array.from({ length: width }, (_, c) => {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        if (cell?.f && cell.v == null)
          throw Error("Recalculate formulas in Excel before uploading.");
        if (cell?.v == null) return null;
        return { v: cell.v, w: cell.w ?? String(cell.v), z: cell.z, t: cell.t };
      });
      rows.push(row);
      const found = columns(row);
      if (found) {
        cols = found;
        if (header < 0) header = r;
        headers.push(r);
        continue;
      }
      if (!cols) continue;
      const { note, credit, debit, date, side, amount } = cols;
      const text = row[note]?.w || "";
      if (
        !row[date]?.w &&
        row.some((c) =>
          /^\s*(?:statement summary|opening balance|closing balance|total withdrawals?|total deposits?|end of statement)\b/i.test(
            c?.w,
          ),
        )
      )
        continue;
      if (
        row.some((c) =>
          /^\s*(?:(?:grand |sub )?totals?|(?:opening|closing) balance|statement summary|total (?:amount|credit|debit)|balance (?:brought|carried) forward)\s*[:.-]?\s*$/i.test(
            c?.w,
          ),
        )
      )
        continue;
      const unresolved = () =>
        review.push({
          id: index + "_" + (r + 1),
          sheet: index,
          row: r,
          dateValue: row[date]?.v,
          note: text,
          month: month(row[date], date1904),
        });
      let cr = 0,
        dr = 0;
      if (credit >= 0 && debit >= 0) {
        cr = money(row[credit]);
        dr = money(row[debit]);
      } else {
        const n = money(row[amount]);
        if (n === null) {
          unresolved();
          continue;
        }
        const type = clean(row[side]?.w || row[amount]?.w).replace(
          /^(inr|rs)/,
          "",
        );
        if (
          /^(dr|debit|d|withdrawal)$/.test(type) ||
          (!type &&
            (Number(row[amount]?.v) < 0 || /^\s*[-(]/.test(row[amount]?.w)))
        )
          dr = n;
        else if (/^(cr|credit|c|deposit)$/.test(type) || (!type && side < 0))
          cr = n;
        else if (n) {
          unresolved();
          continue;
        }
      }
      if (cr === null || dr === null || (cr && dr)) {
        unresolved();
        continue;
      }
      if (!cr && !dr) continue;
      const t = transaction(
        index + "_" + (r + 1),
        text,
        cr,
        dr,
        month(row[date], date1904),
      );
      t.row = r;
      t.dateValue = row[date]?.v;
      items.push(t);
    }
    return { name, width, header, headers, rows, items };
  });
  const doc = { id, title, date1904, sheets, review, version: 1 };
  markDuplicates(doc);
  if (!review.length && !transactions(doc).length)
    throw Error("No transactions found. Check narration and amount headings.");
  return doc;
}

function markDuplicates(doc) {
  const seen = new Map();
  for (const t of transactions(doc)) {
    const key = JSON.stringify([
      t.dateValue,
      t.note.toLowerCase().trim(),
      t.credit,
      t.debit,
    ]);
    if (seen.has(key)) {
      t.duplicate = true;
      seen.get(key).duplicate = true;
    }
    seen.set(key, t);
  }
}
export function resolveRows(doc, decisions) {
  if (!doc.review?.length) throw Error("No rows awaiting review.");
  for (const pending of doc.review) {
    const { side, value } = decisions?.[pending.id] || {};
    if (side === "info") continue;
    const n = money({ v: value });
    if (
      !["credit", "debit"].includes(side) ||
      !n ||
      !/^\d+(?:\.\d{1,2})?$/.test(value)
    )
      throw Error(
        "Check row " + (pending.row + 1) + " and enter the amount in rupees.",
      );
    const t = transaction(
      pending.id,
      pending.note,
      side === "credit" ? n : 0,
      side === "debit" ? n : 0,
      pending.month,
    );
    doc.sheets[pending.sheet].items.push({
      ...t,
      row: pending.row,
      dateValue: pending.dateValue,
    });
  }
  if (!transactions(doc).length) throw Error("No transactions identified.");
  for (const sheet of doc.sheets) sheet.items.sort((a, b) => a.row - b.row);
  markDuplicates(doc);
  doc.review = [];
}

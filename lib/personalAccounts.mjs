export const owner = (s) =>
  s?.username === "admin" && s.role === "admin" && !s.branchScope;
export const labels = ["Name", "Credit Remarks", "Debit Remarks"];
const people = ["Ritu", "Kapil", "Monika"];
const matches = (text) =>
  people.filter((n) => new RegExp("\\b" + n + "\\b", "i").test(text));
export function color(t) {
  const names = matches(t.note + " " + t.fields[0]);
  return names.includes("Ritu")
    ? "#FCE7F3"
    : names.includes("Kapil")
      ? "#DBEAFE"
      : "";
}
export function extract(note) {
  const normalized = note
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b(?:UPI|IMPS|NEFT|RTGS)(?=\d{5,})/gi, "$& ")
    .replace(/\b(UPI|IMPS|NEFT|RTGS)(CR|DR)\b/gi, "$1 $2");
  const transfer =
    /\b(?:UPI|NEFT|RTGS|IMPS|TRF|TRANSFER|FT|TFR|INB|MBK|IFT)\b/i;
  if (
    !transfer.test(normalized) &&
    !matches(normalized).length &&
    !/^(from|to)\b/i.test(normalized)
  )
    return "";
  const candidates = normalized
    .split(/[/|:*#;,()\-]+/)
    .map((part) =>
      part
        .trim()
        .replace(
          /^(?:(?:upi|neft|rtgs|imps|bank transfer|fund transfer|transfer|trf|ft|tfr|inb|mbk|ift|by|cr|dr|p2a|p2p|p2m|received|paid|payment|from|to|via|mr|mrs|ms|\w*\d{5,}\w*)\.?\s+)+/i,
          "",
        )
        .replace(/\s+(?:\S*\d{5,}\S*|via|ref|upi|neft|imps|rtgs)\b.*$/i, "")
        .trim(),
    )
    .filter(
      (x) =>
        /^[\p{L}][\p{L} .'’]{1,70}$/u.test(x) &&
        !transfer.test(x) &&
        !/\b(?:bank|hdfc|axis|sbi|icici|kotak|pnb|yes|inr|barb|utib|idfb|sbin|paytm|google|phonepe|upi|ref|utr|debit|credit|cr|dr|payment|transfer|funds?|charges?|return|refund|cash|atm|salary|interest|unknown|transaction|online|self|to|from|paid|received|sent|rent|bill|collect|na|pay|mobile|purchase|account|savings|reversal|balance|successful|success|failed|test|by|transfer|remark|remarks|narration|no|reference|not|available|misc|other|merchant|deposits?|withdrawal|mandate|autopay|recharge|txn|transaction|netbanking)\b/i.test(
          x,
        ),
    );
  const named = candidates.filter((x) => matches(x).length);
  return named.length === 1
    ? named[0]
    : candidates.length === 1
      ? candidates[0]
      : "";
}
export function transaction(id, note, credit, debit, month) {
  const names = matches(note);
  const remark = (amount, side) =>
    amount
      ? [
          ...names,
          ...(amount > 10000000 ? [side + " above ₹1,00,000"] : []),
        ].join(" · ")
      : "";
  return {
    id,
    note,
    credit,
    debit,
    month,
    fields: [extract(note), remark(credit, "Credit"), remark(debit, "Debit")],
  };
}
export const pending = (t) => !t.fields[t.credit ? 1 : 2].trim();
export function checkFields(t, fields, protect = false) {
  if (
    !Array.isArray(fields) ||
    fields.length !== 3 ||
    fields.some(
      (v) =>
        typeof v !== "string" ||
        v.length > 32767 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),
    )
  )
    throw Error("Invalid or oversized entry at " + t.id);
  if (fields[t.credit ? 2 : 1].trim())
    throw Error("Remark in wrong column at " + t.id);
  if (protect && fields.some((v, i) => !v.trim() && t.fields[i].trim()))
    throw Error("Missing existing name or remark at " + t.id);
}
export function transactions(doc) {
  return doc.sheets.flatMap((s) => s.items);
}
export function summary(rows) {
  const groups = new Map();
  for (const t of rows) {
    const name = t.fields[0].trim() || "Unidentified",
      key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, credit: 0, debit: 0 });
    const g = groups.get(key);
    g.credit += t.credit;
    g.debit += t.debit;
  }
  return [...groups.values()];
}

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
      : [t.note, t.fields[0]].some((text) => /\bazad[\s.-]*singh\b/i.test(text))
        ? "#DCFCE7"
        : [t.note, t.fields[0]].some((text) =>
              /\banup[\s.-]*singh\b/i.test(text),
            )
          ? "#EDE9FE"
          : "";
}
export function extract(note) {
  const normalized = note
    .replace(/\s+/g, " ")
    .replace(/\s+AT\s+\d{3,8}\b.*$/i, "")
    .replace(/^(?:WDL|DEP)\s+TFR\s*/i, "")
    .trim()
    .replace(/\b(?:UPI|IMPS|NEFT|RTGS)(?=\d{5,})/gi, "$& ")
    .replace(/\b(UPI|IMPS|NEFT|RTGS)(CR|DR)\b/gi, "$1 $2");
  const known = normalized.match(/\b(?:azad|anup)[\s.-]+singh\b/gi);
  if (known?.length === 1 && !/\b(?:UPI|IMPS|NEFT|RTGS)\b/i.test(normalized))
    return known[0];
  const transfer =
    /\b(?:UPI|NEFT|RTGS|IMPS|TRF|TRANSFER|FT|TFR|INB|MBK|IFT)\b/i;
  if (
    !transfer.test(normalized) &&
    !matches(normalized).length &&
    !/^(from|to)\b/i.test(normalized)
  )
    return "";
  // SBI UPI includes the payee between the reference and the bank code.
  // Ignore the UPI address, payment message and branch following that code.
  const upi = normalized.match(
    /\bUPI\s*\/\s*(?:CR|DR)\s*\/\s*\d{6,}\s*\/\s*([^/]+?)\s*\/\s*[A-Z0-9]{3,11}(?=\s*(?:\/|$))/i,
  );
  const candidates = (upi ? upi[1] : normalized)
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
        !/\b(?:bank|hdfc|axis|sbi|icici|icic|punb|kkbk|cbin|ubin|cnrb|indb|airp|fdrl|aubl|yesb|branch|at|tfr|wdl|dep|kotak|pnb|yes|inr|barb|utib|idfb|sbin|paytm|google|phonepe|upi|ref|utr|debit|credit|cr|dr|payment|transfer|funds?|charges?|return|refund|cash|atm|salary|interest|unknown|transaction|online|self|to|from|paid|received|sent|rent|bill|collect|na|pay|mobile|purchase|account|savings|reversal|balance|successful|success|failed|test|by|transfer|remark|remarks|narration|no|reference|not|available|misc|other|merchant|deposits?|withdrawal|mandate|autopay|recharge|txn|transaction|netbanking)\b/i.test(
          x,
        ),
    );
  const named = candidates.filter(
    (x) => matches(x).length || /\b(?:azad|anup)[\s.-]+singh\b/i.test(x),
  );
  return named.length === 1
    ? named[0]
    : candidates.length === 1
      ? candidates[0]
      : "";
}
function payroll(note, credit) {
  if (!credit) return null;
  const ato = /\bA[.\s-]*T[.\s-]*O[.\s:/-]*GOHANA\b/i.test(note);
  const salary = /\bsalary\b/i.test(note),
    arrear = /\barrears?\b/i.test(note);
  if (
    !ato &&
    !/\b(?:by|inb|cemtex\s+dep(?:\s+by)?)\s+(?:salary|arrears?)\b/i.test(note)
  )
    return null;
  const employer = note
    .replace(/\s+/g, " ")
    .match(/\b\d+\s+OF\s+([a-z][a-z .&'-]+?)\s+AT\s+\d+\b/i)?.[1];
  return {
    name: ato ? "ATO Gohana" : employer || "",
    remark: arrear ? "Arrear" : salary ? "Salary" : "Salary / Arrear",
  };
}

// Earlier statements can have a blank name/remark or just the threshold note.
// Keep the owner's text and apply these defaults only once.
export function applyStatementDefaults(doc) {
  if (doc.defaultsVersion >= 2) return doc;
  for (const t of transactions(doc)) {
    if (
      doc.defaultsVersion === 1 &&
      !/\bINB\s+(?:salary|arrears?)\b/i.test(t.note)
    )
      continue;
    const pay = payroll(t.note, t.credit);
    if (!t.fields[0].trim()) t.fields[0] = pay?.name || extract(t.note);
    if (!pay) continue;

    const previous = [
      ...matches(t.note),
      ...(t.credit > 10000000 ? ["Credit above ₹1,00,000"] : []),
    ].join(" · ");
    if (!t.fields[1].trim() || t.fields[1] === previous)
      t.fields[1] = [pay.remark, previous].filter(Boolean).join(" · ");
  }
  doc.defaultsVersion = 2;
  return doc;
}
export function transaction(id, note, credit, debit, month) {
  const pay = payroll(note, credit);
  const names = matches(note);
  const remark = (amount, side) =>
    amount
      ? [
          ...(pay ? [pay.remark] : []),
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
    fields: [
      pay?.name || extract(note),
      remark(credit, "Credit"),
      remark(debit, "Debit"),
    ],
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

const tracked = ["Ritu", "Kapil", "Monika", "Azad Singh", "Anup Singh"];
export function balances(rows) {
  const groups = new Map();
  function group(name) {
    const key = name.toLowerCase();
    if (!groups.has(key))
      groups.set(key, { name, credit: 0, debit: 0, net: 0, rows: [] });
    return groups.get(key);
  }
  tracked.forEach(group);
  for (const t of rows) {
    const name = t.fields[0].trim().replace(/\s+/g, " ");
    const source = name || t.note;
    const matches = tracked.filter((person) =>
      new RegExp("\\b" + person.replace(" ", "[\\s.-]*") + "\\b", "i").test(
        source,
      ),
    );
    const g = group(matches.length === 1 ? matches[0] : name || "Unidentified");
    g.rows.push(t);
    g.credit += t.credit;
    g.debit += t.debit;
    g.net = g.credit - g.debit;
  }
  return Array.from(groups.values());
}

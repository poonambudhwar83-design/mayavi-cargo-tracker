import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as X from "@e965/xlsx";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import {
  owner,
  extract,
  transactions,
  labels,
  summary,
  pending,
  color,
} from "../lib/personalAccounts.mjs";
import { parse } from "../lib/personalWorkbook.mjs";
import { excel } from "../lib/personalExport.mjs";
import { createPDF, readPDF } from "../lib/personalPdf.mjs";
import * as route from "../app/api/personal-accounts/route.js";
import { createSessionToken, sessionCookie } from "../lib/mayaviAuth.js";
const font = readFileSync("public/personal/DejaVuSans.ttf");
const data = [
  ["Statement"],
  [
    "Date",
    "Narration",
    "Ref",
    "Withdrawal Amt.",
    "Deposit Amt.",
    "Balance",
    "Ref",
  ],
  [
    "01/03/2026",
    "UPI/CR/123456789/riTu   Sharma/HDFC",
    "0002",
    null,
    120000,
    140000,
    "1",
  ],
  [
    "02/03/2026",
    "neft -  kapil singh - HDFC1234567",
    "003",
    100000,
    null,
    40000,
    "2",
  ],
  ["02/04/2026", "IMPS/P2A/12234567890/MONIKA", "004", 100000.01, null, 0, "3"],
  [
    "03/04/2026",
    "RTGS CR-SBIN123456789-Ajay Dev",
    "005",
    null,
    100000,
    100000,
    "4",
  ],
  ["04/04/2026", "BY TRANSFER FROM Ritu", "006", 5, null, 0, "5"],
  ["04/04/2026", "KAPIL", "007", null, 10, 0, "6"],
  ...Array.from({ length: 20 }, () => [
    "05/04/2026",
    "ATM CASH",
    "012",
    20,
    null,
    0,
    "7",
  ]),
  ["06/04/2026", "test ".repeat(900) + "END", "013", null, 2, 0, "8"],
];
function fixture(bookType, arr = data) {
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(arr), "Bank");
  return X.write(wb, { type: "buffer", bookType });
}
for (const type of ["xls", "xlsx"])
  test(type + " full editable PDF round trip", async () => {
    const source = fixture(type);
    const original = X.utils.sheet_to_json(X.read(source).Sheets.Bank, {
      header: 1,
      defval: null,
    });
    assert.equal(original.length, data.length);
    const doc = parse(source, "one", "bank." + type),
      rows = transactions(doc);
    assert.equal(rows.length, data.length - 2);
    assert.deepEqual(
      rows.slice(0, 6).map((t) => t.fields[0]),
      ["riTu Sharma", "kapil singh", "MONIKA", "Ajay Dev", "Ritu", "KAPIL"],
    );
    assert.deepEqual(rows[0].fields.slice(1), [
      "Ritu · Credit above ₹1,00,000",
      "",
    ]);
    assert.deepEqual(rows[1].fields.slice(1), ["", "Kapil"]);
    assert.deepEqual(rows[2].fields.slice(1), [
      "",
      "Monika · Debit above ₹1,00,000",
    ]);
    assert.ok(pending(rows[3]));
    assert.equal(rows[3].month, "2026-04");
    assert.equal(rows.filter((t) => t.duplicate).length, 20);
    assert.equal(
      summary(rows).find((g) => g.name === "Unidentified").debit,
      40000,
    );
    const bytes = await createPDF(doc, font),
      pdf = await PDFDocument.load(bytes),
      form = pdf.getForm();
    assert.ok(pdf.getPageCount() > 2);
    assert.ok(pdf.getPages().every((p) => p.getWidth() > p.getHeight()));
    assert.equal(form.getFields().length, rows.length * 3);
    const expected = rows.map((t) => t.fields.slice());
    for (const [i, t] of rows.entries()) {
      if (!pending(t)) continue;
      const k = t.credit ? 1 : 2;
      expected[i][k] = "Manual " + i + "\nSecond line";
      expected[i][0] = "Customer " + i;
      for (const j of [0, k])
        form.getTextField("PA_one_1_" + t.id + "_" + j).setText(expected[i][j]);
    }
    const filled = await pdf.save(),
      edits = await readPDF(doc, filled);
    await assert.rejects(readPDF({ ...doc, version: 2 }, filled));
    await assert.rejects(readPDF({ ...doc, id: "other" }, filled));
    form.removeField(form.getFields()[0]);
    await assert.rejects(readPDF(doc, await pdf.save()));
    rows.forEach((t, i) => {
      assert.deepEqual(edits[t.id], expected[i]);
      t.fields = edits[t.id];
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await excel(doc));
    const ws = wb.worksheets[0];
    assert.equal(ws.rowCount, data.length);
    assert.equal(ws.columnCount, 10);
    original.forEach((row, r) =>
      row.forEach((v, c) => assert.equal(ws.getCell(r + 1, c + 1).value, v)),
    );
    assert.deepEqual(ws.getRow(2).values.slice(8), labels);
    rows.forEach((t, i) => {
      const row = ws.getRow(t.row + 1);
      assert.deepEqual(row.values.slice(8), expected[i]);
      if (color(t))
        for (let c = 1; c <= 10; c++)
          assert.equal(
            row.getCell(c).fill.fgColor.argb,
            "FF" + color(t).slice(1),
          );
    });
  });
test("split direction and unknown transfer", () => {
  const rows = transactions(
    parse(
      fixture("xlsx", [
        ["Txn Date", "Particulars", "Dr/Cr", "Amount"],
        ["12-Dec-26", "UPI/123456789/ICICI", "Cr", "1,00,000.01"],
      ]),
    ),
  );
  assert.equal(rows[0].credit, 10000001);
  assert.equal(rows[0].fields[0], "");
  assert.equal(extract("UPI/123456789/ABC/XYZ"), "");
});
test("deny anonymous, employees, scoped accounts and other admins", async () => {
  process.env.MAYAVI_SESSION_SECRET = "local-test-only";
  for (const s of [
    null,
    { username: "employee" },
    { username: "other", role: "admin" },
    { username: "admin", role: "admin", branchScope: "JIND" },
  ]) {
    assert.ok(!owner(s));
    for (const method of ["GET", "PUT", "POST", "DELETE"]) {
      const req = new Request("https://localhost/api/personal-accounts", {
        method,
        headers: { cookie: s ? sessionCookie(createSessionToken(s)) : "" },
      });
      assert.equal((await route[method](req)).status, 403);
    }
  }
});
test("name variants, direction and signed amounts", () => {
  assert.equal(
    extract("NEFT   CR   1234567890   Sanjay   Kumar"),
    "Sanjay Kumar",
  );
  assert.equal(extract("UPI/123456789/Payment Successful"), "");
  assert.equal(extract("BANK TRANSFER TO   Asha Devi"), "Asha Devi");
  const rows = transactions(
    parse(
      fixture("xlsx", [
        ["Txn Date", "Particulars", "Amount"],
        ["12-Dec-26", "UPI/123456789/ICICI", -100000.01],
      ]),
    ),
  );
  assert.equal(rows[0].debit, 10000001);
  assert.deepEqual(rows[0].fields, ["", "", "Debit above ₹1,00,000"]);
});
test("row 626 amount review retains originals and restores transaction order", async () => {
  const { resolveRows } = await import("../lib/personalWorkbook.mjs");
  const input = [
    ["Date", "Narration", "Credit", "Debit"],
    ...Array.from({ length: 624 }, (_, i) => [
      "01/12/26",
      "NEFT/Ritu/" + i,
      50,
      null,
    ]),
    ["02/12/26", "IMPS/Kapil", "unclear", null],
    ["03/12/26", "UPI/Monika", "NIL", "₹1,00,000.10 Dr."],
    ["", "Closing Balance", "*****", "-"],
  ];
  const d = parse(fixture("xlsx", input), "large", "large.xlsx");
  assert.equal(d.review.length, 1);
  assert.equal(d.review[0].id, "0_626");
  assert.throws(() => resolveRows(d, {}));
  resolveRows(d, { "0_626": { side: "credit", value: "101000.99" } });
  const rows = transactions(d);
  assert.equal(rows.length, 626);
  assert.equal(rows[624].credit, 10100099);
  assert.equal(rows[625].debit, 10000010);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await excel(d));
  assert.equal(wb.worksheets[0].getCell("C626").value, "unclear");
  assert.equal(
    wb.worksheets[0].getCell("F626").value,
    "Kapil · Credit above ₹1,00,000",
  );
});
test("Details, ATO Gohana and existing owner edits", async () => {
  const { applyStatementDefaults, transaction } =
    await import("../lib/personalAccounts.mjs");
  const upi =
    "DEP TFR UPI/CR/123456789012/ANUP SINGH/HDFC/xyz@upi/THANK YOU AT 14272 GOHANA";
  assert.equal(extract(upi), "ANUP SINGH");
  assert.equal(
    extract("WDL TFR UPI/DR/123456789012/ZOMATO/HDFC/pay AT 14272 GOHANA"),
    "ZOMATO",
  );
  const credit = (note) => transaction("1", note, 11000000, 0, "2026-01");
  assert.deepEqual(credit(upi).fields, [
    "ANUP SINGH",
    "Credit above ₹1,00,000",
    "",
  ]);
  assert.deepEqual(credit("NEFT/ATO GOHANA/ARREARS").fields, [
    "ATO Gohana",
    "Arrear · Credit above ₹1,00,000",
    "",
  ]);
  assert.equal(
    credit("CEMTEX DEP BY SALARY").fields[1],
    "Salary · Credit above ₹1,00,000",
  );
  const doc = {
    sheets: [
      {
        items: [
          { ...credit(upi), fields: ["", "", ""] },
          {
            ...credit("ATO GOHANA"),
            fields: ["", "Credit above ₹1,00,000", ""],
          },
          { ...credit("ATO GOHANA"), fields: ["My name", "Manual entry", ""] },
        ],
      },
    ],
  };
  const rows = transactions(applyStatementDefaults(doc));
  assert.equal(rows[0].fields[0], "ANUP SINGH");
  assert.deepEqual(rows[1].fields, [
    "ATO Gohana",
    "Salary / Arrear · Credit above ₹1,00,000",
    "",
  ]);
  assert.deepEqual(rows[2].fields, ["My name", "Manual entry", ""]);
  rows[0].fields[0] = "";
  assert.equal(transactions(applyStatementDefaults(doc))[0].fields[0], "");
});

test("Azad Singh highlights complete credit and debit rows without adding remarks", async () => {
  const d = parse(
    fixture("xlsx", [
      ["Date", "Details", "Debit", "Credit"],
      ["01/01/26", "UPI/DR/123456789012/aZAd   SiNGH/SBIN", 5, null],
      ["02/01/26", "NEFT/Azad Singh", null, 100],
      ["03/01/26", "IMPS/Azad Singhal", 25, null],
    ]),
    "az",
    "az.xlsx",
  );
  const rows = transactions(d);
  assert.deepEqual(rows.map(color), ["#DCFCE7", "#DCFCE7", ""]);
  assert.ok(rows.every(pending));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await excel(d));
  for (const r of [2, 3])
    for (let i = 1; i <= 7; i++)
      assert.equal(
        wb.worksheets[0].getCell(r, i).fill.fgColor.argb,
        "FFDCFCE7",
      );
  rows[2].fields[0] = "Azad Singh";
  assert.equal(color(rows[2]), "#DCFCE7");
});
test("Anup Singh from Details or edited name uses lavender", () => {
  assert.equal(extract("ANUP SINGH"), "ANUP SINGH");
  assert.equal(color({ note: "NEFT / anup   SiNGH", fields: [""] }), "#EDE9FE");
  assert.equal(color({ note: "", fields: ["Anup Singh"] }), "#EDE9FE");
  assert.equal(color({ note: "ANUP SINGHAL", fields: [""] }), "");
});

test("balances group by person once with negative, positive and zero nets", async () => {
  const { balances, transaction } = await import("../lib/personalAccounts.mjs");
  const rows = [
    ["Ritu Sharma", 15005, 0],
    ["ritu", 0, 9900],
    ["Kapil", 0, 500],
    ["Monika", 100, 0],
    ["Azad Singh", 0, 400],
    ["Anup Singh", 700, 0],
    ["Other", 0, 800],
  ].map(([name, c, d], i) => {
    const t = transaction(String(i), "", c, d, "2026-01");
    t.fields[0] = name;
    return t;
  });
  const groups = balances(rows);
  assert.deepEqual(
    groups.map((g) => g.net),
    [5105, -500, 100, -400, 700, -800],
  );
  assert.equal(groups.flatMap((g) => g.rows).length, rows.length);
  assert.equal(balances([])[0].net, 0);
});
test("INB salary credits use only the stated employer, preserving corrections", async () => {
  const { transaction, applyStatementDefaults } =
    await import("../lib/personalAccounts.mjs");
  const note =
    "DEP TFR   INB Salary for November 2026\n 123456 OF EXAMPLE CO PRIVATE L AT 14272 GOHANA";
  const t = transaction("1", note, 8000000, 0, "2026-11");
  assert.deepEqual(t.fields, ["EXAMPLE CO PRIVATE L", "Salary", ""]);
  assert.deepEqual(
    transaction("2", " CEMTEX DEP \n BY SALARY", 8556500, 0, "2025-01").fields,
    ["", "Salary", ""],
  );
  assert.equal(transaction("3", note, 0, 200, "2026-11").fields[2], "");
  const doc = {
    defaultsVersion: 1,
    sheets: [
      {
        items: [
          { ...t, fields: ["Corrected", "Personal note", ""] },
          { ...t, fields: ["", "", ""] },
        ],
      },
    ],
  };
  assert.deepEqual(
    transactions(applyStatementDefaults(doc)).map((t) => t.fields),
    [["Corrected", "Personal note", ""], t.fields],
  );
});

test("IMPS R / ITU line wraps count every independent transfer once", async () => {
  const { applyStatementDefaults, transaction, balances } =
    await import("../lib/personalAccounts.mjs");
  const items = Array.from({ length: 14 }, (_, k) => ({
    ...transaction(
      String(k),
      "DEP TFR INB IMPS/" +
        (123456789000 + k) +
        "/ICI-XX640-R\n ITU ./Family  123456 AT 14272 GOHANA",
      10000000,
      0,
      "2025-01",
    ),
    fields: ["", "", ""],
  }));
  const doc = { defaultsVersion: 2, sheets: [{ items }] };
  applyStatementDefaults(doc);
  assert.deepEqual(items[0].fields, ["Ritu", "Ritu", ""]);
  assert.equal(color(items[0]), "#FCE7F3");
  assert.equal(balances(items)[0].credit, 140000000);
  assert.equal(items[0].note.includes("R\n ITU"), true);
  assert.equal(extract("IMPS/123456789012/ICI-XX640-R\n ITU ./Family"), "Ritu");
  assert.equal(extract("UPI/DR/123456789012/AZA\nD SINGH/SBIN"), "Azad Singh");
});
test("wrapped NEFT names and fully reconciled bank summary", async () => {
  const { applyStatementDefaults, balances } =
    await import("../lib/personalAccounts.mjs");
  const input = [
    ["Date", "Details", "Ref", "Debit", "Credit", "Balance"],
    [
      "15/04/2026",
      "DEP TFR NEFT*ICIC1234*IN1*K\n APIL BUDHWAR*B 123456 AT 14272 GOHANA",
      "",
      null,
      5000000,
      5000000,
    ],
    ["16/04/2026", "UPI/DR/123456789/KAPIL/ICIC", "", 200000, null, 4800000],
    [
      "Brought Forward (₹)",
      "Dr Count",
      "Cr Count",
      "Total Debits (₹)",
      "Total Credits (₹)",
      "Closing Balance (₹)",
    ],
    ["0", "1", "1", "2,00,000.00", "50,00,000.00", "48,00,000.00"],
  ];
  const d = parse(fixture("xlsx", input), "one", "s.xlsx");
  d.sheets[0].items[0].fields = [
    "K APIL BUDHWAR",
    "Credit above ₹1,00,000",
    "",
  ];
  applyStatementDefaults(d);
  assert.equal(d.review.length, 0);
  const t = transactions(d)[0];
  assert.equal(t.fields[0], "Kapil BUDHWAR");
  assert.equal(t.fields[1], "Kapil · Credit above ₹1,00,000");
  assert.equal(balances(transactions(d))[1].net, 480000000);
  input[4][1] = "2";
  assert.equal(
    applyStatementDefaults(parse(fixture("xlsx", input), "two", "s.xlsx"))
      .review.length,
    2,
  );
});

test("balance analysis uses wrapped bank names across reloads and preserves manual remarks", async () => {
  const { balances, applyStatementDefaults } =
    await import("../lib/personalAccounts.mjs");
  const entries = Array.from({ length: 14 }, (_, i) => ({
    id: String(i),
    note: "IMPS/" + (100000 + i) + "/ICI-XX000-R\n ITU ./Family",
    fields: [i < 3 ? "" : "Ritu", i < 3 ? "RITU" : "Ritu", ""],
    credit: 10000000,
    debit: 0,
  }));
  entries.push({
    id: "a",
    note: "NEFT*K\n APIL BUDHWAR*B",
    fields: ["K APIL BUDHWAR", "existing remark", ""],
    credit: 500000000,
    debit: 0,
  });
  const doc = { defaultsVersion: 3, sheets: [{ items: entries }] };
  const [ritu, kapil] = balances(transactions(applyStatementDefaults(doc)));
  assert.equal(ritu.rows.length, 14);
  assert.equal(ritu.credit, 140000000);
  assert.equal(kapil.credit, 500000000);
  assert.equal(kapil.rows[0].fields[1], "existing remark");
});

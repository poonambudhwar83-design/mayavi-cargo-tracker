"use client";
import { useEffect, useState } from "react";
import {
  transactions,
  summary,
  color,
  pending,
  labels,
} from "../lib/personalAccounts.mjs";
import styles from "./personal.module.css";
const money = (n) =>
  (n / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const api = async (path = "", options = {}) => {
  const res = await fetch("/api/personal-accounts" + path, {
    cache: "no-store",
    ...options,
  });
  if (res.status === 413)
    throw Error("File too large. Choose a statement under 4 MB.");
  const data = await res.json();
  if (!res.ok && !data.passwordRequired) throw Error(data.error);
  return data;
};
function download(doc, bytes, ext) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([bytes], {
      type:
        ext === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  link.download = doc.title.replace(/\.xlsx?$/i, "") + "-personal." + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
async function output(doc) {
  const { excel } = await import("../lib/personalExport.mjs");
  download(doc, await excel(doc), "xlsx");
}
function Picker({ accept, children, onPick, disabled }) {
  return (
    <label className={styles.pick}>
      {children}
      <input
        disabled={disabled}
        type="file"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
    </label>
  );
}
const previews = new WeakMap();
function renderPDF(doc) {
  if (!previews.has(doc)) {
    const task = (async () => {
      const { createPDF } = await import("../lib/personalPdf.mjs");
      const font = await fetch("/personal/DejaVuSans.ttf");
      if (!font.ok) throw Error("PDF font unavailable.");
      return createPDF(doc, await font.arrayBuffer());
    })();
    previews.set(doc, task);
    task.catch(() => previews.delete(doc));
  }
  return previews.get(doc);
}
function StatementPreview({ doc, dirty }) {
  const [link, setLink] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true,
      url;
    renderPDF(doc)
      .then((bytes) => {
        if (!active) return;
        url = URL.createObjectURL(
          new Blob([bytes], { type: "application/pdf" }),
        );
        setLink(url);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id, doc.version]);
  return (
    <div className={styles.preview}>
      <h2>Editable PDF · {doc.title}</h2>
      <p>
        {transactions(doc).length} transactions · Complete statement, all
        months. Use the PDF toolbar to zoom, search or save a copy with your
        edits. Upload that copy using <b>Upload Completed PDF</b> before
        switching statements or saving table changes.
      </p>
      {!!doc.review?.length && (
        <p>
          <b>
            Rows awaiting review are shown in yellow. Upload any PDF edits
            before confirming the rows below. Review is required for final
            Excel.
          </b>
        </p>
      )}
      {dirty && (
        <p>
          <b>
            The PDF shows your last saved version. Saving table changes will
            replace the preview.
          </b>
        </p>
      )}
      {link ? (
        <iframe
          title="Complete editable statement"
          src={link + "#zoom=page-width&toolbar=1"}
        />
      ) : (
        <p role="status">{error || "Preparing complete PDF…"}</p>
      )}
    </div>
  );
}
function Review({ doc, submit }) {
  const [decisions, setDecisions] = useState({});
  return (
    <form
      className={styles.review}
      onSubmit={(e) => {
        e.preventDefault();
        submit(decisions);
      }}
    >
      <h2>Review {doc.review.length} statement row(s)</h2>
      <p>
        These rows have unclear amounts. They are preserved in the statement and
        excluded from totals until confirmed. Choose a direction and enter the
        amount, or mark a heading, total or footer as information only.
      </p>
      {doc.review.map((r) => {
        const sheet = doc.sheets[r.sheet],
          d = decisions[r.id] || {};
        const change = (next) =>
          setDecisions((prev) => ({ ...prev, [r.id]: { ...d, ...next } }));
        return (
          <div key={r.id}>
            <b>
              {sheet.name} · Excel row {r.row + 1}
            </b>
            <p>
              {sheet.rows[r.row].map((c, i) =>
                c?.w ? (
                  <span key={i}>
                    {sheet.rows[sheet.header][i]?.w || "Column " + (i + 1)} —{" "}
                    {c.w}{" "}
                  </span>
                ) : null,
              )}
            </p>
            <section>
              <select
                aria-label={"Row " + (r.row + 1) + " type"}
                required
                value={d.side || ""}
                onChange={(e) => change({ side: e.target.value })}
              >
                <option value="">Choose row type</option>
                <option value="info">Information only / total</option>
                <option value="credit">Credit</option>
                <option value="debit">Debit</option>
              </select>
              {["credit", "debit"].includes(d.side) && (
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount in ₹"
                  aria-label={"Row " + (r.row + 1) + " amount"}
                  value={d.value || ""}
                  onChange={(e) => change({ value: e.target.value })}
                />
              )}
            </section>
          </div>
        );
      })}
      <button type="submit">Confirm rows and refresh PDF</button>
    </form>
  );
}
export default function PersonalAccounts() {
  const [doc, setDoc] = useState(null),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [msg, message] = useState(""),
    [q, search] = useState(""),
    [month, setMonth] = useState(""),
    [name, setName] = useState(""),
    [filter, setFilter] = useState("");
  async function run(fn) {
    setBusy(true);
    message("");
    try {
      await fn();
    } catch (e) {
      message(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setHistory((await api()).history);
  }
  useEffect(() => {
    run(refresh);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function select(d) {
    setDoc(d);
    search("");
    setName("");
    setMonth("");
    setFilter("");
    setDirty(false);
  }
  const [editing, setEditing] = useState(null);
  const rows = doc ? transactions(doc) : [];
  const uniques = (values) => [...new Set(values.filter(Boolean))].sort();
  const names = summary(rows)
    .map((g) => g.name)
    .sort();
  const months = uniques(rows.map((t) => t.month));
  const visible = new Set();
  const shown =
    doc?.sheets.map((s) =>
      s.items.filter((t) => {
        const matches =
          t.id === editing ||
          ((!month || t.month === month) &&
            (!name ||
              (t.fields[0].trim() || "Unidentified").toLowerCase() ===
                name.toLowerCase()) &&
            (!filter || (filter === "duplicate" ? t.duplicate : pending(t))) &&
            (!q ||
              [...s.rows[t.row].map((c) => c?.w), ...t.fields]
                .join(" ")
                .toLowerCase()
                .includes(q.toLowerCase())));
        if (matches) visible.add(t);
        return matches;
      }),
    ) || [];
  const list = [...visible],
    missing = list.filter(pending).length;
  const total = (k) => money(list.reduce((a, t) => a + t[k], 0));
  function edit(target, i, value) {
    setDoc({
      ...doc,
      sheets: doc.sheets.map((s) => ({
        ...s,
        items: s.items.map((t) =>
          t === target
            ? { ...t, fields: t.fields.map((v, j) => (i === j ? value : v)) }
            : t,
        ),
      })),
    });
    setDirty(true);
  }
  async function save(edits) {
    if (!dirty && !edits) return doc;
    const result = await api("?id=" + doc.id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: doc.version,
        edits: edits || Object.fromEntries(rows.map((t) => [t.id, t.fields])),
      }),
    });
    setDoc(result.doc);
    setDirty(false);
    message("Changes saved.");
    return result.doc;
  }
  const [locked, setLocked] = useState(null);
  async function upload(file, password) {
    if (file.size > 4000000) throw Error("Upload a statement under 4 MB.");
    const form = new FormData();
    form.append("statement", file);
    if (password) form.append("password", password);
    const data = await api("?title=" + encodeURIComponent(file.name), {
      method: "POST",
      headers: password
        ? { "X-Statement-Upload": "1" }
        : { "Content-Type": "application/octet-stream" },
      body: password ? form : file,
    });
    if (data.passwordRequired) {
      setLocked(file);
      message(data.error || "Enter the Excel password to import this file.");
      return;
    }
    setLocked(null);
    select(data.doc);
    message(
      data.duplicate
        ? "Already imported. Opened saved copy."
        : "Statement saved.",
    );
    await refresh();
  }
  async function pdf() {
    const d = await save();
    download(d, await renderPDF(d), "pdf");
  }
  async function confirmRows(decisions) {
    const result = await api("?id=" + doc.id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: doc.version, decisions }),
    });
    select(result.doc);
    message("All rows reviewed. Original values preserved.");
  }
  async function complete(file) {
    const { readPDF } = await import("../lib/personalPdf.mjs");
    const edits = await readPDF(doc, await file.arrayBuffer());
    const d = await save(edits);
    const all = transactions(d);
    if (
      all.length !== rows.length ||
      all.some((t) => t.fields.some((v, i) => v !== edits[t.id][i]))
    )
      throw Error("Failed to verify saved fields.");
    if (d.review?.length) {
      message(
        "PDF edits saved. Confirm the unclear rows to enable final Excel.",
      );
      return;
    }
    await output(d);
    message(
      all.length +
        " transactions verified. " +
        all.filter(pending).length +
        " pending remarks. Excel downloaded.",
    );
  }
  return (
    <main className={styles.root}>
      <h1>Personal Accounts</h1>
      <fieldset disabled={busy}>
        {locked && (
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const field =
                e.currentTarget.elements.namedItem("statementPassword");
              const password = field.value;
              field.value = "";
              run(() => upload(locked, password));
            }}
          >
            <p>
              <b>{locked.name}</b> is protected. The password is used once on
              the server. Saved statements and downloads do not keep the Excel
              password protection.
            </p>
            <section>
              <input
                aria-label="Excel password"
                type="password"
                name="statementPassword"
                autoComplete="off"
                required
                autoFocus
                placeholder="Excel password"
              />
              <button type="submit">Unlock and import</button>
              <button
                type="button"
                onClick={() => {
                  setLocked(null);
                  message("");
                }}
              >
                Cancel
              </button>
            </section>
          </form>
        )}
        <section>
          <Picker
            disabled={dirty || !!locked}
            accept=".xls,.xlsx"
            onPick={(f) => run(() => upload(f))}
          >
            Upload Excel
          </Picker>
          <select
            aria-label="Saved statements"
            disabled={dirty || !!locked}
            value={doc?.id || ""}
            onChange={(e) => {
              const id = e.target.value;
              run(async () => select(id ? (await api("?id=" + id)).doc : null));
            }}
          >
            <option value="">Saved statements</option>
            {history.map((h) => (
              <option key={h.id} value={h.id}>
                {h.title} · {new Date(h.updated).toLocaleString("en-IN")}
              </option>
            ))}
          </select>
          {doc && !locked && (
            <>
              <button disabled={!dirty} onClick={() => run(() => save())}>
                Save changes
              </button>
              <button onClick={() => run(pdf)}>Download Editable PDF</button>
              <Picker
                disabled={dirty || !!locked}
                accept=".pdf"
                onPick={(f) => run(() => complete(f))}
              >
                Upload Completed PDF
              </Picker>
              <button
                disabled={!!doc.review?.length}
                onClick={() => run(async () => output(await save()))}
              >
                Download Final Excel
              </button>
            </>
          )}
        </section>
        <p role="status">
          {busy ? "Processing…" : msg}{" "}
          {dirty
            ? "Unsaved edits. Save before leaving or uploading another file."
            : ""}
        </p>
        {doc && !locked && (
          <StatementPreview
            key={doc.id + "-" + doc.version}
            doc={doc}
            dirty={dirty}
          />
        )}
        {doc && !locked && !!doc.review?.length && (
          <Review
            key={doc.id}
            doc={doc}
            submit={(decisions) => run(() => confirmRows(decisions))}
          />
        )}
        {!doc || locked ? (
          <p>
            Choose an Excel bank statement up to 4 MB or reopen a saved
            statement. Only the main Admin can access this history.
          </p>
        ) : (
          <>
            <h2>
              {doc.review?.length
                ? "Provisional totals · review required"
                : "Transaction analysis"}
            </h2>
            <section>
              <input
                aria-label="Search"
                placeholder="Search transactions"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              >
                <option value="">All months</option>
                {months.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <select
                aria-label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              >
                <option value="">All names</option>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <select
                aria-label="Status"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">All transactions</option>
                <option value="pending">Pending remarks</option>
                <option value="duplicate">
                  Possible duplicates ({rows.filter((t) => t.duplicate).length})
                </option>
              </select>
              <button
                onClick={() => {
                  search("");
                  setMonth("");
                  setName("");
                  setFilter("");
                }}
              >
                Clear filters
              </button>
            </section>
            <section>
              {Object.entries({
                "Total Credit": total("credit"),
                "Total Debit": total("debit"),
                "Total Transactions": list.length,
                "Pending Remarks": missing,
                "Completed Remarks": list.length - missing,
              }).map(([key, v]) => (
                <article key={key}>
                  {key}
                  <strong>{v}</strong>
                </article>
              ))}
            </section>
            <details>
              <summary>Name-wise credit and debit summary</summary>
              <div className={styles.grid}>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Credit</th>
                      <th>Debit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary(list).map((g) => (
                      <tr key={g.name}>
                        <td>{g.name}</td>
                        <td>{money(g.credit)}</td>
                        <td>{money(g.debit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p>
              Downloads include all {rows.length} transactions. Save the filled
              PDF without printing it. Upload it here to save edits and download
              Excel.
            </p>
            {doc.sheets.map((s, j) =>
              shown[j].length ? (
                <div key={s.name}>
                  <h3>{s.name}</h3>
                  <div className={styles.grid}>
                    <table>
                      <thead>
                        <tr>
                          {[
                            ...s.rows[s.header].map((c) => c?.w),
                            ...labels,
                          ].map((v, i) => (
                            <th key={i}>{v}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {shown[j].map((t) => (
                          <tr
                            key={t.id}
                            style={{ backgroundColor: color(t) || "#fff" }}
                          >
                            {s.rows[t.row].map((c, i) => (
                              <td key={i}>{c?.w}</td>
                            ))}
                            {t.fields.map((v, i) => (
                              <td key={i}>
                                <textarea
                                  aria-label={labels[i] + " " + t.id}
                                  maxLength={32767}
                                  value={v}
                                  readOnly={
                                    !!doc.review?.length ||
                                    i === (t.credit ? 2 : 1)
                                  }
                                  onFocus={() => setEditing(t.id)}
                                  onBlur={() => setEditing(null)}
                                  onChange={(e) => edit(t, i, e.target.value)}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null,
            )}
            {!list.length && <p>No matching transactions.</p>}
          </>
        )}
      </fieldset>
    </main>
  );
}

"use client";
import { memo, useCallback, useEffect, useState } from "react";
import {
  transactions,
  balances,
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
const StatementRow = memo(function StatementRow({
  t,
  cells,
  serial,
  edit,
  setEditing,
  changed,
  saved,
}) {
  return (
    <tr style={{ "--row": color(t) || "#fff" }}>
      <td>
        {serial}
        <span className={t.credit ? styles.credit : styles.debit}>
          {t.credit ? "Credit" : "Debit"}
        </span>
        <small>{money(t.credit || t.debit)}</small>
        <span className={styles.person}>{t.fields[0]}</span>
      </td>
      {cells.map((c, i) => (
        <td key={i}>{c?.w}</td>
      ))}
      {t.fields.map((v, i) => {
        const inactive = i === (t.credit ? 2 : 1);
        return (
          <td key={i} className={styles.entry}>
            {inactive ? (
              <span aria-label="Not applicable">—</span>
            ) : (
              <textarea
                aria-label={labels[i] + " " + t.id}
                maxLength={32767}
                value={v}
                placeholder={i ? "Add remark" : "Enter name"}
                onFocus={() => setEditing(t.id)}
                onBlur={() => setEditing(null)}
                onChange={(e) => edit(t.id, i, e.target.value)}
              />
            )}
          </td>
        );
      })}
      <td className={styles.actions}>
        <button
          type="button"
          onClick={(event) => {
            const input = event.currentTarget
              .closest("tr")
              .querySelectorAll("textarea")[1];
            input.scrollIntoView({ block: "nearest", inline: "center" });
            input.focus({ preventScroll: true });
          }}
        >
          Edit
        </button>
        <button type="button" disabled={!changed} data-save={t.id}>
          Save
        </button>
        <small aria-live="polite">
          {changed ? "Unsaved" : saved ? "Saved ✓" : ""}
        </small>
      </td>
    </tr>
  );
});
function StatementPreview({ doc }) {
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
      <h2>PDF preview · {doc.title}</h2>
      <p>
        To save directly in Mayavi, use Edit here. For changes made inside the
        PDF viewer, save a copy with the viewer toolbar and use Upload Completed
        PDF.
      </p>
      {link ? (
        <iframe
          title="Complete editable statement"
          src={link + "#zoom=100&toolbar=1"}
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
      <button type="submit">Confirm rows and refresh statement</button>
    </form>
  );
}
function BalanceAnalysis({ doc, months, serials, dirty, refreshBalances }) {
  const [period, setPeriod] = useState(""),
    [person, setPerson] = useState(""),
    [all, setAll] = useState(false);
  const groups = balances(
    transactions(doc).filter((t) => !period || t.month === period),
  );
  const displayed = all ? groups : groups.slice(0, 5);
  const selected = displayed.find((g) => g.name === person);
  const dates = new Map(
    doc.sheets.flatMap((s) => {
      const col = s.rows[s.header]?.findIndex((c) => /date|^dt$/i.test(c?.w));
      return s.items.map((t) => [t.id, s.rows[t.row][col]?.w || "—"]);
    }),
  );
  return (
    <div className={styles.analysis}>
      <section style={{ alignItems: "center" }}>
        <h2>Balance Analysis</h2>
        <button onClick={refreshBalances} disabled={dirty}>
          Refresh balances
        </button>
        <span>
          {transactions(doc).length} transactions · {doc.review?.length || 0}{" "}
          awaiting review · Revision {doc.version}
        </span>
      </section>
      <p>
        Net balance = received minus paid back. Every debit to a person counts
        as paid back here. A negative balance means you sent more than you
        received.
      </p>
      <p>
        Entries use Name, or Details when Name is blank. Select a name to check
        individual transfers. {dirty ? "Includes unsaved edits. " : ""}
        {doc.review?.length
          ? doc.review.length + " rows awaiting review are excluded."
          : ""}
      </p>
      <section>
        <select
          aria-label="Analysis month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          <option value="">All months</option>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <button onClick={() => setAll(!all)}>
          {all ? "Show five names" : "Show all names"}
        </button>
      </section>
      <div className={styles.grid}>
        <table aria-label="Person balances">
          <thead>
            <tr>
              <th>Name</th>
              <th>Entries</th>
              <th>Received</th>
              <th>Paid back</th>
              <th>Net balance</th>
            </tr>
          </thead>
          <tbody>
            {displayed.map((g) => (
              <tr
                key={g.name}
                style={{
                  "--row": color({ note: g.name, fields: [""] }) || "#fff",
                }}
              >
                <td>
                  <button
                    aria-pressed={person === g.name}
                    onClick={() => setPerson(person === g.name ? "" : g.name)}
                  >
                    {g.name}
                  </button>
                </td>
                <td>{g.rows.length}</td>
                <td>{money(g.credit)}</td>
                <td>{money(g.debit)}</td>
                <td>
                  <b className={g.net < 0 ? styles.debit : styles.credit}>
                    {money(g.net)}
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && (
        <>
          <h3>
            {person} · {selected.rows.length} transactions
          </h3>
          <div className={styles.grid}>
            <table>
              <thead>
                <tr>
                  <th>Sr. No.</th>
                  <th>Date</th>
                  <th>Details</th>
                  <th>Received</th>
                  <th>Paid back</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {selected.rows.map((t) => (
                  <tr key={t.id}>
                    <td>{serials.get(t.id)}</td>
                    <td>{dates.get(t.id)}</td>
                    <td>{t.note}</td>
                    <td>{t.credit ? money(t.credit) : "—"}</td>
                    <td>{t.debit ? money(t.debit) : "—"}</td>
                    <td>{t.fields[t.credit ? 1 : 2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function PersonalAccounts() {
  const [doc, setDoc] = useState(null),
    [history, setHistory] = useState([]),
    [busy, setBusy] = useState(false),
    [modified, setModified] = useState(new Set()),
    [savedRows, setSavedRows] = useState(new Set()),
    [msg, message] = useState(""),
    [q, search] = useState(""),
    [month, setMonth] = useState(""),
    [name, setName] = useState(""),
    [filter, setFilter] = useState("");
  const dirty = modified.size > 0;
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
    run(async () => {
      const { history } = await api();
      setHistory(history);
      if (history.length) select((await api("?id=" + history[0].id)).doc);
    });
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
    setAnalysis(false);
    setPreview(false);
    setDoc(d);
    search("");
    setName("");
    setMonth("");
    setFilter("");
    setModified(new Set());
    setSavedRows(new Set());
  }
  const [analysis, setAnalysis] = useState(false);
  const [preview, setPreview] = useState(false);
  const [fontSize, setFontSize] = useState(16);
  const [editing, setEditing] = useState(null);
  const rows = doc ? transactions(doc) : [];
  const serials = new Map(rows.map((t, i) => [t.id, i + 1]));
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
          modified.has(t.id) ||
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
  const edit = useCallback((target, i, value) => {
    setDoc((doc) => ({
      ...doc,
      sheets: doc.sheets.map((s) => ({
        ...s,
        items: s.items.map((t) =>
          t.id === target
            ? { ...t, fields: t.fields.map((v, j) => (i === j ? value : v)) }
            : t,
        ),
      })),
    }));
    setPreview(false);
    setModified((current) => new Set(current).add(target));
  }, []);
  function refreshBalances() {
    if (dirty) {
      // Keep local drafts and their revision together for conflict detection.
      setAnalysis(true);
      message(
        "Showing your edits. Save all changes in Transactions before refreshing balances.",
      );
      return;
    }
    run(async () => {
      const { doc: latest } = await api("?id=" + encodeURIComponent(doc.id));
      if (latest.id !== doc.id || latest.version < doc.version)
        throw Error("Could not verify the latest statement. Please retry.");
      if (latest.version !== doc.version) setSavedRows(new Set());
      setDoc(latest);
      setAnalysis(true);
      message("Balances refreshed from the saved statement.");
    });
  }
  async function saveRow(rowId) {
    const row = rows.find((r) => r.id === rowId);
    if (!row || !modified.has(rowId)) return;
    const result = await api("?id=" + doc.id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: doc.version, rowId, fields: row.fields }),
    });
    if (result.rowId !== rowId || result.version !== doc.version + 1)
      throw Error("Could not verify save. Reopen the statement.");
    setDoc((current) => ({ ...current, version: result.version }));
    setModified((current) => {
      const next = new Set(current);
      next.delete(rowId);
      return next;
    });
    setSavedRows((current) => new Set(current).add(rowId));
    message("Row " + serials.get(rowId) + " saved.");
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
    setPreview(false);
    setDoc(result.doc);
    setSavedRows(new Set(modified));
    setModified(new Set());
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
  async function removeStatement() {
    if (
      !window.confirm(
        "Permanently delete " +
          doc.title +
          " from Personal Accounts? This removes all " +
          rows.length +
          " transactions, saved remarks and any stored workbook. This cannot be undone.",
      )
    )
      return;
    const { deleted } = await api("?id=" + doc.id, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmId: doc.id, version: doc.version }),
    });
    if (deleted !== doc.id) throw Error("Statement was not deleted.");
    select(null);
    setHistory((list) => list.filter((item) => item.id !== deleted));
    message("Statement deleted.");
  }
  async function originalWorkbook() {
    const res = await fetch(
      "/api/personal-accounts?id=" + doc.id + "&original=1",
      { cache: "no-store" },
    );
    if (!res.ok) throw Error("Original workbook unavailable.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = doc.title;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function pdf() {
    const d = await save();
    download(d, await renderPDF(d), "pdf");
  }
  async function confirmRows(decisions) {
    const saved = await save();
    const result = await api("?id=" + doc.id, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: saved.version, decisions }),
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
        {doc && !locked && (
          <section className={styles.tabs}>
            <button aria-pressed={!analysis} onClick={() => setAnalysis(false)}>
              Transactions
            </button>
            <button aria-pressed={analysis} onClick={refreshBalances}>
              Balance Analysis
            </button>
            <span>{doc.title}</span>
          </section>
        )}
        <p role="status">
          {busy ? "Processing…" : msg}{" "}
          {dirty
            ? "Unsaved edits. Save before leaving or uploading another file."
            : ""}
        </p>
        {doc && !locked && analysis ? (
          <BalanceAnalysis
            doc={doc}
            months={months}
            serials={serials}
            dirty={dirty}
            refreshBalances={refreshBalances}
          />
        ) : !doc || locked ? (
          <p>
            Choose an Excel bank statement up to 4 MB or reopen a saved
            statement. Only the main Admin can access this history.
          </p>
        ) : (
          <>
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
            {!!doc.review?.length && (
              <p>
                {doc.review.length} rows awaiting review below are excluded from
                these totals.
              </p>
            )}
            {doc && (
              <div
                className={styles.editor}
                data-wide={fontSize > 20}
                style={{ "--reading-size": fontSize + "px" }}
              >
                <div className={styles.bar}>
                  <b>
                    {list.length} of {rows.length} transactions
                  </b>
                  <button
                    aria-label="Smaller text"
                    disabled={fontSize <= 14}
                    onClick={() => setFontSize(fontSize - 2)}
                  >
                    A−
                  </button>
                  <span>{fontSize} px</span>
                  <button
                    aria-label="Larger text"
                    disabled={fontSize >= 28}
                    onClick={() => setFontSize(fontSize + 2)}
                  >
                    A+
                  </button>
                  <button onClick={() => run(() => save())} disabled={!dirty}>
                    Save all changes
                  </button>
                </div>
                {doc.sheets.map((s, j) =>
                  shown[j].length ? (
                    <div key={s.name}>
                      {doc.sheets.length > 1 && <h3>{s.name}</h3>}
                      <div className={styles.grid}>
                        <table
                          aria-label={"Edit " + s.name}
                          onClick={(e) => {
                            const id = e.target.dataset.save;
                            if (id) run(() => saveRow(id));
                          }}
                        >
                          <thead>
                            <tr>
                              <th>
                                Sr. No.
                                <br />
                                Type / Amount
                              </th>
                              {s.rows[s.header].map((c, i) => (
                                <th
                                  key={i}
                                  className={
                                    /narr|particular|description|details|remarks/i.test(
                                      c?.w,
                                    )
                                      ? styles.narration
                                      : undefined
                                  }
                                >
                                  {c?.w}
                                </th>
                              ))}
                              {labels.map((label) => (
                                <th key={label}>{label}</th>
                              ))}
                              <th className={styles.actions}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {shown[j].map((t) => (
                              <StatementRow
                                key={t.id}
                                t={t}
                                cells={s.rows[t.row]}
                                serial={serials.get(t.id)}
                                edit={edit}
                                setEditing={setEditing}
                                changed={modified.has(t.id)}
                                saved={savedRows.has(t.id)}
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null,
                )}
                <p>
                  Type directly in a row and select Save. Use Edit to jump to
                  its remarks. Downloads include all transactions.
                </p>
              </div>
            )}
            {doc && !locked && !!doc.review?.length && (
              <Review
                key={doc.id}
                doc={doc}
                submit={(decisions) => run(() => confirmRows(decisions))}
              />
            )}
            {!list.length && <p>No matching transactions.</p>}
          </>
        )}
        <h2>Statements and downloads</h2>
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
              <button
                onClick={() =>
                  run(async () => {
                    await save();
                    setPreview(!preview);
                  })
                }
              >
                {preview ? "Close PDF preview" : "PDF preview"}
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
              {doc.hasOriginal && (
                <button onClick={() => run(originalWorkbook)}>
                  Download original Excel
                </button>
              )}
              <button
                className={styles.remove}
                disabled={dirty}
                onClick={() => run(removeStatement)}
              >
                Delete statement
              </button>
            </>
          )}
        </section>
        {doc && !locked && preview && (
          <>
            <StatementPreview key={doc.id + "-" + doc.version} doc={doc} />
          </>
        )}
      </fieldset>
    </main>
  );
}

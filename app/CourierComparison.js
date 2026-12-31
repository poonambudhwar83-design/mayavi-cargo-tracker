"use client";
import { useEffect, useMemo, useState } from "react";
import { compareCouriers, comparisonRows } from "../lib/courierComparison.mjs";
import styles from "./courierComparison.module.css";
const kg = (grams) =>
  (grams / 1000).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const title = (m) =>
  new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
function Ranking({ report }) {
  const [all, setAll] = useState(false),
    [q, setQ] = useState("");
  const { base, flow, entries, baseline, ahead } = report;
  const shown = comparisonRows(report, all).filter(
    (e) =>
      e.courier.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <section>
      <h3>
        {flow === "EXPORT" ? "Exports" : "Imports"} · {base}
      </h3>
      {baseline ? (
        <p>
          <b>
            {ahead} of {entries.length - 1}
          </b>{" "}
          other couriers carried more than {base}. {base} carried{" "}
          <b>{kg(baseline.grams)} kg</b> and ranked #
          {entries.find((e) => e.key === base).rank}.
        </p>
      ) : (
        <p>No {base} load recorded this month. Differences are unavailable.</p>
      )}
      {ahead === 0 && !all && entries.length > 1 && (
        <p>
          <b>Top {Math.min(5, entries.length - 1)} other couriers</b> by load.
          Negative differences show how far each courier trails {base}.
        </p>
      )}
      <div>
        <input
          type="search"
          aria-label={"Search " + flow + " couriers"}
          value={q}
          placeholder="Search courier"
          onChange={(e) => setQ(e.target.value)}
        />
        {baseline && (
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => setAll(e.target.checked)}
            />{" "}
            Show all couriers
          </label>
        )}
      </div>
      <div className={styles.scroll}>
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Courier</th>
              <th>Load (kg)</th>
              <th>vs {base} (kg)</th>
              <th>vs {base} (%)</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr
                key={e.key}
                style={{ background: e.key === base ? "#deebff" : "white" }}
              >
                <td>{e.rank}</td>
                <td>{e.courier}</td>
                <td>{kg(e.grams)}</td>
                <td
                  style={{
                    color: e.delta > 0 ? "#087453" : "inherit",
                    fontWeight: 700,
                  }}
                >
                  {e.delta === null
                    ? "—"
                    : (e.delta > 0 ? "+" : "") + kg(e.delta)}
                </td>
                <td>
                  {e.percentage === null
                    ? "—"
                    : (e.percentage > 0 ? "+" : "") +
                      e.percentage.toFixed(2) +
                      "%"}
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={5}>
                  {q
                    ? "No matching couriers."
                    : "No courier exceeded " + base + "."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export default function CourierComparison() {
  const [rows, setRows] = useState(null),
    [error, setError] = useState(""),
    [choice, choose] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/country-analysis?comparison=monthly", { cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (active) setRows(data.rows);
      })
      .catch(() => {
        if (active)
          setError(
            "Could not load monthly comparisons. Reopen this tab to retry.",
          );
      });
    return () => {
      active = false;
    };
  }, []);
  const reports = useMemo(() => compareCouriers(rows || []), [rows]);
  const months = [...new Set(reports.map((r) => r.month))],
    month = choice || months[0];
  if (!reports.length)
    return (
      <p>
        {error ||
          (!rows
            ? "Loading monthly comparisons…"
            : "Upload a monthly workbook to compare couriers.")}
      </p>
    );
  return (
    <div className={styles.root}>
      <section>
        <h2>Monthly comparison</h2>
        <p>
          All origins by flight month. Exports use Krishna Couriers And Cargo
          (KCC). Imports use PV Cargo Carrier INC (PV). Select a month for the
          courier names and differences.
        </p>
        <div className={styles.scroll}>
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>KCC export (kg)</th>
                <th>Above KCC</th>
                <th>PV import (kg)</th>
                <th>Above PV</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr
                  key={m}
                  style={{ background: m === month ? "#deebff" : "white" }}
                >
                  <td>
                    <button
                      type="button"
                      aria-pressed={m === month}
                      onClick={() => choose(m)}
                    >
                      {title(m)}
                    </button>
                  </td>
                  {["EXPORT", "IMPORT"].flatMap((flow) => {
                    const r = reports.find(
                      (g) => g.month === m && g.flow === flow,
                    );
                    return [
                      <td key={flow}>
                        {r?.baseline
                          ? kg(r.baseline.grams)
                          : r
                            ? "Missing"
                            : "No data"}
                      </td>,
                      <td key={flow + "count"}>{r?.ahead ?? "—"}</td>,
                    ];
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <h2>{title(month)} · Courier rankings</h2>
      <div className={styles.pair}>
        {["EXPORT", "IMPORT"].map((flow) => {
          const r = reports.find((g) => g.month === month && g.flow === flow);
          return r ? (
            <Ranking key={flow + month} report={r} />
          ) : (
            <section key={flow}>
              No {flow.toLowerCase()} data for {title(month)}.
            </section>
          );
        })}
      </div>
    </div>
  );
}

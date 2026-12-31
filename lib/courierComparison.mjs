const aliases = {
  KCC: new Set(["KCC", "KRISHNACOURIERSANDCARGO", "KRISHNACOURIERSCARGO"]),
  PV: new Set(["PV", "PVCARGOCARRIERINC", "PVCARGO"]),
};
function identity(name) {
  const compact = name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    Object.keys(aliases).find((code) => aliases[code].has(compact)) ||
    name.trim().replace(/\s+/g, " ").toLowerCase()
  );
}
export function compareCouriers(rows) {
  const groups = new Map();
  for (const { flow, month, courier, kg } of rows) {
    const id = month + flow;
    if (!groups.has(id))
      groups.set(id, {
        flow,
        month,
        base: flow === "EXPORT" ? "KCC" : "PV",
        loads: new Map(),
      });
    const { loads } = groups.get(id),
      key = identity(courier);
    const load = loads.get(key) || { key, courier, grams: 0 };
    load.grams += Math.round(Number(kg) * 1000);
    loads.set(key, load);
  }
  return [...groups.values()]
    .map(({ flow, month, base, loads }) => {
      const baseline = loads.get(base);
      const ranking = [...loads.values()].sort(
        (a, b) => b.grams - a.grams || a.courier.localeCompare(b.courier),
      );
      let rank = 0;
      const entries = ranking.map((entry, i) => {
        if (i === 0 || entry.grams !== ranking[i - 1].grams) rank = i + 1;
        const delta = baseline ? entry.grams - baseline.grams : null;
        return {
          ...entry,
          rank,
          delta,
          percentage: baseline?.grams ? (100 * delta) / baseline.grams : null,
        };
      });
      return {
        flow,
        month,
        base,
        baseline,
        entries,
        ahead: baseline ? entries.filter((e) => e.delta > 0).length : null,
      };
    })
    .sort(
      (a, b) => b.month.localeCompare(a.month) || a.flow.localeCompare(b.flow),
    );
}

export function comparisonRows({ entries, baseline, base, ahead }, showAll) {
  if (showAll || !baseline) return entries;
  const others = entries.filter((row) => row.key !== base);
  return ahead ? others.filter((row) => row.delta > 0) : others.slice(0, 5);
}

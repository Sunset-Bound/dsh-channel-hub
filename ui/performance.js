export function createPerformanceView(react, S) {
  function PerformanceView({ t, refreshId }) {
    const h = react.createElement;
    const [rows, setRows] = react.useState(null);
    const [error, setError] = react.useState(false);
    const [filter, setFilter] = react.useState("");
    const [sort, setSort] = react.useState("recent");
    const [history, setHistory] = react.useState(false);
    react.useEffect(() => {
      if (history) return;
      const controller = new AbortController();
      let pending = false;
      const load = async () => {
        if (document.hidden || pending) return;
        pending = true;
        try {
          const response = await fetch("/plugins/dsh-connect/performance", {
            cache: "no-store",
            credentials: "same-origin",
            signal: controller.signal,
          });
          if (!response.ok) throw Error();
          const doc = await response.json();
          if (!Array.isArray(doc.rows)) throw Error();
          if (!controller.signal.aborted) {
            setRows(doc.rows);
            setError(false);
          }
        } catch {
          if (!controller.signal.aborted) setError(true);
        } finally {
          pending = false;
        }
      };
      void load();
      const id = setInterval(load, 3000);
      document.addEventListener("visibilitychange", load);
      return () => {
        clearInterval(id);
        controller.abort();
        document.removeEventListener("visibilitychange", load);
      };
    }, [refreshId, history]);
    // An explicit local snapshot is kept separate from live routing statistics.
    const snapshotKey = "dsh-channel-hub.performance.v1";
    const [saved, setSaved] = react.useState(() => {
      try {
        const s = JSON.parse(localStorage.getItem(snapshotKey));
        return Number.isFinite(s?.at) &&
          Array.isArray(s.rows) &&
          s.rows.every((x) => x && typeof x.model === "string" && typeof x.provider === "string")
          ? s
          : null;
      } catch {
        return null;
      }
    });
    const [storageError, setStorageError] = react.useState(false);
    const save = (value) => {
      try {
        if (value) localStorage.setItem(snapshotKey, JSON.stringify(value));
        else localStorage.removeItem(snapshotKey);
        setSaved(value);
        setHistory(false);
        setStorageError(false);
      } catch {
        setStorageError(true);
      }
    };
    const reference = react.useMemo(
      () => new Map((saved?.rows ?? []).map((row) => [row.provider + "|" + row.model, row])),
      [saved],
    );
    function comparison(r) {
      const old = reference.get(r.provider + "|" + r.model);
      if (history || !old || !Number.isFinite(old.ttft50) || !Number.isFinite(r.ttft50)) return null;
      const change = Math.round((r.ttft50 - old.ttft50) * 10) / 10;
      return cell(t("perfCompare"), (change > 0 ? "+" : "") + num(change, " ms"));
    }
    const data = history && saved ? saved.rows : (rows ?? []);
    const matches = data.filter((r) =>
      (r.provider + " " + r.model).toLowerCase().includes(filter.trim().toLowerCase()),
    );
    if (sort !== "recent")
      matches.sort((a, b) =>
        sort === "ttft" ? (a.ttft50 ?? Infinity) - (b.ttft50 ?? Infinity) : (b.tps ?? -1) - (a.tps ?? -1),
      );
    const num = (n, unit = "") => (n == null ? "—" : n.toLocaleString() + unit);
    const cell = (label, value) =>
      h(
        "div",
        { key: label, style: { minWidth: 0 } },
        h("div", { style: { ...S.muted, fontSize: 11 } }, label),
        h(
          "strong",
          { style: { fontVariantNumeric: "tabular-nums", fontSize: 14, overflowWrap: "anywhere" } },
          value,
        ),
      );
    const grid = {
      display: "grid",
      gap: "10px 8px",
      gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))",
      marginTop: 10,
    };
    return h(
      "section",
      { "aria-label": t("perfTitle"), style: { display: "grid", gap: 10 } },
      h("div", { style: { ...S.muted, fontSize: 12, lineHeight: 1.5 } }, t("perfHint")),
      h(
        "div",
        { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
        !history &&
          h(
            "button",
            {
              type: "button",
              style: S.chip,
              disabled: !rows?.length,
              onClick: () => save({ at: Date.now(), rows }),
            },
            t(saved ? "perfReplace" : "perfSave"),
          ),
        saved &&
          h(
            "button",
            { type: "button", style: S.chip, onClick: () => setHistory(!history) },
            t(history ? "perfLive" : "perfSaved") + " · " + new Date(saved.at).toLocaleString(),
          ),
        saved && h("button", { type: "button", style: S.chip, onClick: () => save(null) }, t("perfDelete")),
        storageError && h("span", { role: "alert" }, t("perfStorageError")),
      ),
      history && saved && h("strong", null, t("perfSaved") + " · " + new Date(saved.at).toLocaleString()),
      h(
        "div",
        { style: { display: "flex", gap: 8 } },
        h("input", {
          type: "search",
          value: filter,
          placeholder: t("perfFilter"),
          "aria-label": t("perfFilter"),
          onChange: (e) => setFilter(e.target.value),
          style: { ...S.chip, flex: 1, minWidth: 0, textAlign: "left", cursor: "text" },
        }),
        h(
          "select",
          {
            style: { ...S.chip, cursor: "pointer" },
            "aria-label": t("perfSort"),
            value: sort,
            onChange: (e) => setSort(e.target.value),
          },
          ...["recent", "ttft", "tps"].map((k) => h("option", { key: k, value: k }, t("perf_" + k))),
        ),
      ),
      error ? h("div", { role: "alert" }, t("loadFailed")) : null,
      !matches.length && !error
        ? h(
            "div",
            { style: { ...S.muted, padding: "20px 0" } },
            t(!rows ? "loading" : filter ? "perfNoMatch" : "perfEmpty"),
          )
        : null,
      ...matches.map((r) =>
        h(
          "article",
          {
            key: r.provider + "|" + r.model,
            style: { border: "1px solid rgba(130,140,150,.32)", borderRadius: 12, padding: 12 },
          },
          h(
            "div",
            { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" } },
            h("strong", { style: { overflowWrap: "anywhere", flex: 1 } }, r.model),
            h(
              "span",
              {
                style: {
                  fontSize: 12,
                  color: r.health === "healthy" ? "#16976a" : r.health === "new" ? "inherit" : "#be761b",
                },
              },
              t("perf_" + r.health),
            ),
          ),
          h(
            "div",
            { style: { ...S.muted, fontSize: 12 } },
            r.provider + " · " + r.mode + " · " + t("perfActive") + " " + r.active,
          ),
          h(
            "div",
            { style: grid },
            cell("TTFT P50 / P95", num(r.ttft50) + " / " + num(r.ttft95, " ms")),
            cell(t("perfText"), num(r.text50, " ms")),
            cell(t("perfCps"), num(r.cps) + (r.textSamples ? " (n=" + r.textSamples + ")" : "")),
            r.maxMode !== undefined && cell(t("perfWindow"), r.maxMode ? "Max" : "Normal"),
            cell("Tokens/s · P50", num(r.tps) + (r.speedSamples ? " (n=" + r.speedSamples + ")" : "")),
            cell("TPM · 60s", num(r.tpm)),
            cell(
              t("perfSuccess"),
              r.requests
                ? Math.round((100 * r.successes) / r.requests) + "% (" + r.successes + "/" + r.requests + ")"
                : "—",
            ),
            cell(t("perfDuration"), num(r.duration50) + " / " + num(r.duration95, " ms")),
            cell(t("perfCache"), num(r.cachePercent, "%")),
            cell(t("perfTokens"), num(r.input) + " / " + num(r.output)),
            cell(t("perfLast"), r.last ?? "—"),
            comparison(r),
          ),
          h(
            "details",
            { style: { marginTop: 10 } },
            h("summary", { style: { ...S.muted, cursor: "pointer" } }, t("perfPhases")),
            h(
              "div",
              { style: grid },
              cell(t("perfPrep"), num(r.prepare50, " ms")),
              cell(t("perfWait"), num(r.wait50, " ms")),
              cell(t("perfGap"), num(r.gap95, " ms")),
              cell(t("perfTail"), num(r.tail50, " ms")),
            ),
          ),
        ),
      ),
    );
  }

  return PerformanceView;
}

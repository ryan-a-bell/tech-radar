import React, { useState, useMemo, useEffect } from "react";

/* ============================================================
   TECHNOLOGY RADAR DASHBOARD
   Reads the runner's data/radar.json. Two views:
     · Atlas — radar plate + scannable card list (default)
     · Index — topic-first sortable table
   Both include the "Discovered" ring (the runner's inbox).

   READ-ONLY by default. When served by edit_server.py (which sets
   `window.RADAR_EDIT = true`), the detail panels grow a ring editor that
   writes changes straight to disk via /api/promote. The deployed GitHub
   Pages build never sets the flag and has no backend, so it can't be
   edited — one file powers both the public view and local curation.
   ============================================================ */

// True only when edit_server.py injects the flag; the static site leaves it
// unset, so every edit affordance below stays hidden in the public build.
const EDIT_MODE = typeof window !== "undefined" && window.RADAR_EDIT === true;
// Where edits land: the hosted service (service/) sets window.RADAR_SERVICE;
// edit_server.py does not, so local editing keeps saying "to disk".
const SAVE_TARGET = typeof window !== "undefined" && window.RADAR_SERVICE
  ? "to the team workspace" : "to disk";

const QUADRANTS = ["Techniques", "Tools", "Platforms", "Languages"];
// Rings run center→out: Adopted (most confidence) to Archived (retired).
// Discovered is the runner's inbox; Archived is the dated graveyard.
const RINGS = ["Adopted", "Trial", "Assess", "Discovered", "Archived"];

// Curated topic vocabulary — mirrors radar_core.TOPICS. A controlled set a
// human assigns, distinct from the free-form per-item `tags` from scrapers.
const TOPICS = ["AI", "ML", "Agents", "Skills", "Prompts", "Trading", "Quant", "RAG", "Sales", "Music", "CNC", "3D Printing", "Lego"];

const RING_INK = {
  Adopted: "var(--ring-adopted)", Trial: "var(--ring-trial)", Assess: "var(--ring-assess)",
  Discovered: "var(--ring-discovered)", Archived: "var(--ring-archived)",
};

/* Fallback sample — used if radar.json can't be fetched. */
const SAMPLE = {
  generated: "2026-05-23",
  items: [
    { id: "github:oven-sh/bun", name: "Bun", description: "All-in-one JavaScript runtime and toolkit with a built-in bundler, test runner, and Node-compatible package manager.", quadrant: "Platforms", ring: "Trial", source: "GitHub", url: "#", stars: 78900, momentum: 72, tags: ["runtime"], first_seen: "2026-05-21", last_seen: "2026-05-23", discovered_by: "scraper", stars_history: { "2026-05-15": 76800, "2026-05-17": 77300, "2026-05-19": 77900, "2026-05-21": 78400, "2026-05-23": 78900 } },
    { id: "github:astral-sh/uv", name: "uv", description: "Extremely fast Python package and project manager, written in Rust.", quadrant: "Tools", ring: "Adopted", source: "GitHub", url: "#", stars: 39800, momentum: 76, tags: ["python"], topics: [], first_seen: "2026-05-14", last_seen: "2026-05-23", discovered_by: "manual", stars_history: { "2026-05-15": 38200, "2026-05-17": 38600, "2026-05-19": 39100, "2026-05-21": 39500, "2026-05-23": 39800 } },
    { id: "github:modelcontextprotocol/servers", name: "MCP Servers", description: "Reference implementations for the Model Context Protocol, connecting LLMs to tools and data.", quadrant: "Techniques", ring: "Trial", source: "GitHub", url: "#", stars: 28700, momentum: 91, tags: ["llm"], topics: ["AI", "Agents"], first_seen: "2026-05-22", last_seen: "2026-05-23", discovered_by: "llm", stars_history: { "2026-05-15": 22100, "2026-05-17": 23800, "2026-05-19": 25400, "2026-05-21": 27000, "2026-05-23": 28700 } },
    { id: "github:zed-industries/zed", name: "Zed", description: "High-performance, multiplayer code editor written in Rust with an agentic editing mode.", quadrant: "Tools", ring: "Assess", source: "GitHub", url: "#", stars: 51200, momentum: 64, tags: ["editor"], first_seen: "2026-05-15", last_seen: "2026-05-23" },
    { id: "github:tursodatabase/libsql", name: "libSQL", description: "Open-source fork of SQLite with edge-replicated embedded replicas.", quadrant: "Platforms", ring: "Discovered", source: "GitHub", url: "#", stars: 12800, momentum: 58, tags: ["database"], first_seen: "2026-05-23", last_seen: "2026-05-23" },
    { id: "github:gleam-lang/gleam", name: "Gleam", description: "Type-safe, friendly language for building scalable systems on the Erlang VM.", quadrant: "Languages", ring: "Discovered", source: "GitHub", url: "#", stars: 18100, momentum: 44, tags: ["functional"], first_seen: "2026-05-23", last_seen: "2026-05-23" },
    { id: "hn:valkey-multithread", name: "Valkey", description: "Community-driven Redis fork under the Linux Foundation; multi-threaded core.", quadrant: "Platforms", ring: "Discovered", source: "HackerNews", url: "#", stars: 21500, momentum: 67, tags: ["cache"], first_seen: "2026-05-22", last_seen: "2026-05-23" },
    { id: "github:tauri-apps/tauri", name: "Tauri", description: "Build small, fast desktop and mobile apps with a web frontend and Rust backend.", quadrant: "Platforms", ring: "Trial", source: "GitHub", url: "#", stars: 89200, momentum: 61, tags: ["desktop"], first_seen: "2026-05-11", last_seen: "2026-05-23" },
    { id: "arxiv:dspy-2026", name: "DSPy", description: "Framework for programming, rather than prompting, language model pipelines.", quadrant: "Techniques", ring: "Discovered", source: "arXiv", url: "#", stars: 19200, momentum: 81, tags: ["llm"], topics: ["AI", "Prompts", "RAG"], first_seen: "2026-05-23", last_seen: "2026-05-23", discovered_by: "llm" },
    { id: "github:bigskysoftware/htmx", name: "htmx", description: "Access modern browser features directly from HTML, no build step required.", quadrant: "Tools", ring: "Adopted", source: "GitHub", url: "#", stars: 41000, momentum: 49, tags: ["frontend"], topics: [], first_seen: "2026-05-10", last_seen: "2026-05-23" },
    { id: "github:modular/mojo", name: "Mojo", description: "Python-superset language designed for AI hardware, compiling through MLIR.", quadrant: "Languages", ring: "Discovered", source: "GitHub", url: "#", stars: 23400, momentum: 87, tags: ["ai"], first_seen: "2026-05-23", last_seen: "2026-05-23" },
    { id: "yt:webgpu-deep-dive", name: "WebGPU", description: "Modern GPU compute and graphics API for the browser, now baseline across engines.", quadrant: "Techniques", ring: "Assess", source: "YouTube", url: "#", stars: 9400, momentum: 53, tags: ["graphics"], first_seen: "2026-05-08", last_seen: "2026-05-23" },
  ],
};

function daysAgo(iso) {
  const d = new Date(iso + "T00:00:00");
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}

/* ===================== FUZZY SEARCH =====================
   Lightweight subsequence match, no dependencies: query characters must
   appear in order in the target text, but don't need to be contiguous or
   exact. An exact substring scores highest; denser, earlier runs of
   matched characters score higher than sparse ones. */
function fuzzyScore(query, text) {
  if (!query) return 0;
  const q = query.toLowerCase(), t = (text || "").toLowerCase();
  if (t.includes(q)) return 100 + q.length;
  let qi = 0, score = 0, streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) { score += 1 + streak * 2; streak++; qi++; }
    else streak = 0;
  }
  return qi === q.length ? score : -1;
}

// Best weighted match across an item's searchable fields, or -1 if the query
// doesn't match any of them. 0 (no query) means "everything matches".
function itemScore(query, d) {
  if (!query) return 0;
  const fields = [
    [d.name, 3], [(d.topics || []).join(" "), 2.2], [(d.tags || []).join(" "), 1.5],
    [d.quadrant, 1.2], [d.description, 1],
  ];
  let best = -1;
  for (const [text, weight] of fields) {
    const s = fuzzyScore(query, text || "");
    if (s >= 0) best = Math.max(best, s * weight);
  }
  return best;
}

// Splits text around the first literal substring match of query, so a
// result can show *why* it matched. Falls back to plain text otherwise.
function highlightMatch(text, query) {
  if (!query || !text) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return [
    text.slice(0, idx),
    <mark key="hl" style={{ background: "var(--mark)", color: "#1a1a1a", padding: "0 1px" }}>{text.slice(idx, idx + query.length)}</mark>,
    text.slice(idx + query.length),
  ];
}

// Frequency table for the curated TOPICS vocabulary, over a full item list.
function topicCounts(items) {
  const counts = {};
  TOPICS.forEach((t) => { counts[t] = 0; });
  items.forEach((d) => (d.topics || []).forEach((t) => { counts[t] = (counts[t] || 0) + 1; }));
  return counts;
}

// Sentinel for the "no curated topic" filter bucket. A large share of items
// carry no topics at all, so they'd be invisible to every topic filter — this
// makes the untriaged pool selectable like any other topic.
const NO_TOPIC = " none";
function hasNoTopics(d) { return !(d.topics && d.topics.length); }
// Muted ink so the bucket reads as "absence of topic", not a real topic.
const NO_TOPIC_INK = "var(--faint)";

/* ===================== PROVENANCE =====================
   How a technology entered the radar. Older items predate the field, so
   anything missing is treated as a scraper find (that's where they came from). */
const PROVENANCE = {
  scraper: { label: "AUTO",   tip: "found by an automated scraper", color: "var(--muted)" },
  llm:     { label: "AI",     tip: "found by the LLM discovery routine", color: "#7c5cd6" },
  manual:  { label: "MANUAL", tip: "added by hand", color: "var(--ring-adopted)" },
};
const SRC_ORDER = Object.keys(PROVENANCE); // ["scraper", "llm", "manual"]
function provKeyOf(d) { return PROVENANCE[d.discovered_by] ? d.discovered_by : "scraper"; }
function provOf(d) { return PROVENANCE[provKeyOf(d)]; }

// Discovered-ring source breakdown — how many items in `items` came from each
// provenance. Used for the "AWAITING REVIEW" stat breakdown and the SOURCE
// filter pill counts (over different item lists, hence a shared helper).
function countBySource(items) {
  const counts = {};
  SRC_ORDER.forEach((k) => { counts[k] = 0; });
  items.forEach((d) => { counts[provKeyOf(d)]++; });
  return counts;
}

/* Stacked bar + clickable legend showing how a set of items splits across
   provenance. Used under the "AWAITING REVIEW" stat — clicking a legend chip
   is equivalent to picking that SOURCE filter pill. */
function ProvBar({ counts, active, onPick }) {
  const total = SRC_ORDER.reduce((n, k) => n + counts[k], 0) || 1;
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: "flex", width: 170, height: 6, border: "1px solid var(--frame)", overflow: "hidden" }}>
        {SRC_ORDER.map((k) => (
          <span key={k} style={{ display: "block", height: "100%",
            width: `${(counts[k] / total) * 100}%`, background: PROVENANCE[k].color }} />
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 5, flexWrap: "wrap" }}>
        {SRC_ORDER.map((k) => {
          const on = active === k;
          const dim = active !== "All" && !on;
          return (
            <span key={k} onClick={() => onPick(on ? "All" : k)} style={{
              display: "flex", alignItems: "center", gap: 4, cursor: "pointer",
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 0.5,
              color: "var(--muted)", opacity: dim ? 0.4 : 1,
            }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: PROVENANCE[k].color }} />
              {PROVENANCE[k].label} <b style={{ color: "var(--ink)" }}>{counts[k]}</b>
            </span>
          );
        })}
      </div>
    </div>
  );
}

// Annulus-sector path for the Discovered ring's 12 tiles (4 quadrants x 3
// sources). Matches the placement math in Atlas's `placed` useMemo: angle 0
// points right, increasing angle sweeps counter-clockwise on screen (same
// convention as the dot placement below).
function sectorPath(cx, cy, r1, r2, aStart, aEnd) {
  const p = (r, a) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  const [ox1, oy1] = p(r2, aStart);
  const [ox2, oy2] = p(r2, aEnd);
  const [ix2, iy2] = p(r1, aEnd);
  const [ix1, iy1] = p(r1, aStart);
  return `M ${ox1} ${oy1} A ${r2} ${r2} 0 0 0 ${ox2} ${oy2} L ${ix2} ${iy2} A ${r1} ${r1} 0 0 1 ${ix1} ${iy1} Z`;
}

function ProvBadge({ item }) {
  const p = provOf(item);
  return (
    <span title={p.tip} style={{
      fontFamily: "'IBM Plex Mono', monospace", fontSize: 8.5, letterSpacing: 1,
      color: "var(--on-fill)", background: p.color, padding: "1px 5px", borderRadius: 2,
      verticalAlign: "middle",
    }}>{p.label}</span>
  );
}

/* ===================== SPARKLINE =====================
   Tiny star-history trend line. Only GitHub items carry stars_history, so
   this renders nothing (returns null) for everything else or when there
   aren't at least two data points to draw a line between. */
function Sparkline({ history, color, w = 54, h = 16 }) {
  const keys = history ? Object.keys(history).sort() : [];
  if (keys.length < 2) return null;
  const vals = keys.map((k) => history[k]);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const step = w / (vals.length - 1);
  const pts = vals.map((v, i) =>
    `${(i * step).toFixed(1)},${(h - ((v - min) / span) * (h - 2) - 1).toFixed(1)}`
  ).join(" ");
  const up = vals[vals.length - 1] >= vals[0];
  const stroke = color || (up ? RING_INK.Adopted : "#b13a3a");
  return (
    <svg width={w} height={h} style={{ display: "block", overflow: "visible" }}
      aria-label="star history">
      <polyline points={pts} fill="none" stroke={stroke}
        strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={(w).toFixed(1)} cy={(h - ((vals[vals.length - 1] - min) / span) * (h - 2) - 1).toFixed(1)}
        r="1.6" fill={stroke} />
    </svg>
  );
}

function useRadarData(refreshKey = 0) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    let alive = true;
    // cache-bust on refresh so an edit write-through doesn't read stale JSON
    fetch("data/radar.json?v=" + refreshKey)
      .then((r) => { if (!r.ok) throw new Error("no file"); return r.json(); })
      .then((j) => { if (alive) { setData(j); setStatus("live"); } })
      .catch(() => { if (alive) { setData(SAMPLE); setStatus("sample"); } });
    return () => { alive = false; };
  }, [refreshKey]);
  return { data, status };
}

/* Shared filter pill — used across the Atlas and Index filter rows. */
function Pill({ label, active, onClick, color }) {
  return (
    <button onClick={onClick} style={{
      border: "1.5px solid " + (active ? (color || "var(--frame)") : "var(--rule)"),
      background: active ? (color || "var(--ink)") : "transparent",
      color: active ? "var(--on-fill)" : "var(--muted)",
      fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, letterSpacing: 1,
      padding: "5px 11px", borderRadius: 20, cursor: "pointer",
      marginRight: 6, marginBottom: 6,
    }}>{label}</button>
  );
}

/* Curated topic chips, rendered wherever an item's detail shows. Renders
   nothing when the item carries no topics. */
function TopicChips({ topics, onTopicClick }) {
  if (!topics || !topics.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
      {topics.map((t) => (
        <span key={t}
          onClick={onTopicClick ? () => onTopicClick(t) : undefined}
          style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1,
            color: "var(--ink)", background: "var(--chip)",
            border: "1px solid var(--rule)", padding: "3px 8px", borderRadius: 20,
            cursor: onTopicClick ? "pointer" : "default",
          }}>{t.toUpperCase()}</span>
      ))}
    </div>
  );
}

/* ===================== RING EDITOR =====================
   Segmented ring picker shown in the Atlas and Index detail modals,
   but only when EDIT_MODE is on (edit_server.py running). Clicking a ring fires
   onSetRing immediately — no staging, no commands. The App handler POSTs to
   /api/promote and re-fetches radar.json on success. In the static public build
   EDIT_MODE is false, so this never renders. */
function RingEditor({ item, onSetRing, saveStatus }) {
  const saving = saveStatus?.activeid === item.id && saveStatus?.status === "saving";
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
        color: "var(--muted)", letterSpacing: 1.5, marginBottom: 6,
      }}>MOVE TO RING</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {RINGS.map((r) => {
          const on = item.ring === r;
          return (
            <button key={r} onClick={() => !saving && onSetRing(item.id, r)}
              disabled={saving}
              style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, letterSpacing: 0.5,
                padding: "6px 12px", cursor: saving ? "wait" : "pointer", borderRadius: 4,
                border: "1.5px solid " + RING_INK[r],
                background: on ? RING_INK[r] : "transparent",
                color: on ? "var(--on-fill)" : RING_INK[r], fontWeight: on ? 700 : 400,
                opacity: saving ? 0.6 : 1,
              }}>{r}</button>
          );
        })}
      </div>
      <div style={{
        marginTop: 7, fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10, color: "var(--faint)", lineHeight: 1.5,
      }}>
        Click a ring to save immediately {SAVE_TARGET}.
      </div>
    </div>
  );
}

/* ===================== NOTES (artifact storage) =====================
   Notes live in the dashboard's per-user storage, NOT in radar.json.
   This keeps the file pipeline read-only for the dashboard and lets
   each viewer keep their own annotations. */
const _slug = (id) => id.replace(/[^a-zA-Z0-9]+/g, "_");

async function loadNote(id) {
  try {
    const r = await window.storage.get("note:" + _slug(id));
    return r?.value || "";
  } catch { return ""; }
}

async function saveNote(id, text) {
  const key = "note:" + _slug(id);
  try {
    if (text && text.trim()) {
      await window.storage.set(key, text);
    } else {
      await window.storage.delete(key);
    }
    return true;
  } catch (e) { console.error("note save failed", e); return false; }
}

/* Small stat block for the summary strip. */
function Stat({ label, value, color }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 800, color: color || "var(--ink)",
        fontFamily: "Georgia, serif", lineHeight: 1 }}>
        {value}
      </div>
      <div style={{ marginTop: 3 }}>{label}</div>
    </div>
  );
}

/* ===================== ATLAS — radar + list combined =====================
   The default view. Same editorial language as Index.
   Layout:
     - radar plate sticks to the left (spatial context)
     - sortable card list scrolls on the right (scannable detail)
     - click anything -> modal with full detail + ring editor + notes
   Hovering either side highlights the matching item on the other. */
function Atlas({ data, status, onSetRing, saveStatus }) {
  const [active, setActive] = useState(null);      // selected -> modal
  const [hoverId, setHoverId] = useState(null);    // cross-highlight
  const [ringFilter, setRingFilter] = useState("All");
  const [quadFilter, setQuadFilter] = useState("All");
  const [srcFilter, setSrcFilter] = useState("All"); // "All" | "scraper" | "llm" | "manual"
  const [topicFilters, setTopicFilters] = useState(() => new Set());
  const [recentOnly, setRecentOnly] = useState(false);
  const [showDiscovered, setShowDiscovered] = useState(true);
  const [sortBy, setSortBy] = useState("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [note, setNote] = useState("");
  const [noteStatus, setNoteStatus] = useState(""); // "" | "dirty" | "saved"

  const toggleTopic = (t) => setTopicFilters((prev) => {
    const next = new Set(prev);
    next.has(t) ? next.delete(t) : next.add(t);
    return next;
  });

  // typing a query auto-switches to relevance sort, but only away from the
  // default (doesn't clobber a sort the user picked on purpose)
  const onSearchChange = (v) => {
    setSearchQuery(v);
    if (v.trim() && sortBy === "default") setSortBy("relevance");
  };

  // curated-topic frequency, over the full dataset so counts don't lie
  const topicFreq = useMemo(() => topicCounts(data.items), [data]);
  const noTopicCount = useMemo(() => data.items.filter(hasNoTopics).length, [data]);
  // source (discovered_by) frequency — same "count over the full dataset,
  // not the filtered set" rule as topics, so pill counts don't lie either.
  const srcFreq = useMemo(() => countBySource(data.items), [data]);
  const discByProv = useMemo(
    () => countBySource(data.items.filter((d) => d.ring === "Discovered")), [data]);

  // shared filter applied to both halves. Topics are OR-matched; the NO_TOPIC
  // bucket matches items that carry no curated topics at all.
  const filtered = useMemo(() => data.items.filter((d) => {
    if (!showDiscovered && d.ring === "Discovered") return false;
    if (ringFilter !== "All" && d.ring !== ringFilter) return false;
    if (quadFilter !== "All" && d.quadrant !== quadFilter) return false;
    if (srcFilter !== "All" && provKeyOf(d) !== srcFilter) return false;
    if (topicFilters.size) {
      const match = (d.topics || []).some((t) => topicFilters.has(t))
        || (topicFilters.has(NO_TOPIC) && hasNoTopics(d));
      if (!match) return false;
    }
    if (recentOnly && daysAgo(d.first_seen) > 7) return false;
    return true;
  }), [data, ringFilter, quadFilter, srcFilter, topicFilters, recentOnly, showDiscovered]);

  // fuzzy-score against the search box; a query drops non-matches entirely
  const query = searchQuery.trim();
  const scored = useMemo(() => {
    const withScores = filtered.map((d) => ({ d, score: itemScore(query, d) }));
    return query ? withScores.filter((x) => x.score >= 0) : withScores;
  }, [filtered, query]);

  // sort options for the list (radar is unaffected — spatial already)
  const sorted = useMemo(() => {
    const arr = [...scored];
    const ringIdx = { Adopted: 0, Trial: 1, Assess: 2, Discovered: 3, Archived: 4 };
    switch (sortBy) {
      case "relevance":
        return arr.sort((a, b) => query ? b.score - a.score : b.d.momentum - a.d.momentum).map((x) => x.d);
      case "momentum":
        return arr.sort((a, b) => b.d.momentum - a.d.momentum).map((x) => x.d);
      case "newest":
        return arr.sort((a, b) => (b.d.first_seen || "").localeCompare(a.d.first_seen || "")).map((x) => x.d);
      case "name":
        return arr.sort((a, b) => a.d.name.localeCompare(b.d.name)).map((x) => x.d);
      case "topic":
        return arr.sort((a, b) => {
          const ta = (a.d.topics || [])[0] || "￿", tb = (b.d.topics || [])[0] || "￿";
          return ta.localeCompare(tb) || b.d.momentum - a.d.momentum;
        }).map((x) => x.d);
      case "ring":
        return arr.sort((a, b) => {
          const r = ringIdx[a.d.ring] - ringIdx[b.d.ring];
          return r !== 0 ? r : b.d.momentum - a.d.momentum;
        }).map((x) => x.d);
      default: /* "default" = Discovered first, then momentum */
        return arr.sort((a, b) => {
          const ra = a.d.ring === "Discovered" ? 1 : 0;
          const rb = b.d.ring === "Discovered" ? 1 : 0;
          if (ra !== rb) return rb - ra;
          return b.d.momentum - a.d.momentum;
        }).map((x) => x.d);
    }
  }, [scored, sortBy, query]);

  const activeLive = active
    ? (data.items.find((x) => x.id === active.id) || active)
    : null;

  // notes load + modal lifecycle
  useEffect(() => {
    let alive = true;
    if (!active) { setNote(""); setNoteStatus(""); return; }
    loadNote(active.id).then((t) => { if (alive) { setNote(t); setNoteStatus(""); } });
    return () => { alive = false; };
  }, [active?.id]);

  // close modal on Escape
  useEffect(() => {
    if (!active) return;
    const onKey = (e) => { if (e.key === "Escape") setActive(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const onSave = async () => {
    if (!active) return;
    const ok = await saveNote(active.id, note);
    setNoteStatus(ok ? "saved" : "error");
    if (ok) setTimeout(() => setNoteStatus(""), 2000);
  };

  // radar geometry
  const size = 520, cx = size / 2, cy = size / 2;
  const ringRadii = { Adopted: 58, Trial: 106, Assess: 154, Discovered: 202, Archived: 248 };
  const ringInner = { Adopted: 12, Trial: 58, Assess: 106, Discovered: 154, Archived: 202 };

  const placed = useMemo(() => scored.map(({ d }) => {
    const qIdx = QUADRANTS.indexOf(d.quadrant);
    const inner = ringInner[d.ring] ?? 202;
    const outer = ringRadii[d.ring] ?? 248;
    let h = 0;
    for (let i = 0; i < d.id.length; i++) h = (h * 31 + d.id.charCodeAt(i)) % 100000;
    const frac = h / 100000;
    // Discovered items are further confined to their quadrant's 1/3 source
    // sub-wedge (scraped | AI | manual, in that order) — a 30deg slice
    // instead of the full 90deg quadrant every other ring gets.
    const isDisc = d.ring === "Discovered";
    const srcIdx = isDisc ? SRC_ORDER.indexOf(provKeyOf(d)) : 0;
    const wedgeSpan = isDisc ? Math.PI / 6 : Math.PI / 2;
    const wedgeBase = (qIdx * Math.PI) / 2 + (isDisc ? srcIdx * (Math.PI / 6) : 0);
    const pad = isDisc ? 0.07 : 0.2;
    const ang = wedgeBase + pad + frac * (wedgeSpan - 2 * pad);
    const rad = inner + 16 + ((h % 1000) / 1000) * Math.max(8, outer - inner - 30);
    return { ...d, x: cx + Math.cos(ang) * rad, y: cy - Math.sin(ang) * rad };
  }), [scored]);

  // summary stats — full dataset, not filtered (don't lie about totals)
  const total = data.items.length;
  const discCount = data.items.filter((d) => d.ring === "Discovered").length;
  const newCount = data.items.filter((d) => daysAgo(d.first_seen) <= 7).length;

  return (
    <div style={{
      fontFamily: "Georgia, 'Times New Roman', serif",
      background: "var(--page)", color: "var(--ink)", minHeight: "100%", padding: "30px 34px",
    }}>
      {/* masthead */}
      <div style={{ borderBottom: "3px solid var(--ink)", paddingBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <h1 style={{ margin: 0, fontSize: 44, fontWeight: 800, letterSpacing: -1, lineHeight: 1 }}>
            The Atlas
          </h1>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
            color: "var(--muted)", letterSpacing: 1, textAlign: "right",
          }}>
            TECHNOLOGY RADAR<br />
            {status === "live" ? "LIVE FEED" : "SAMPLE DATA"} — {data.generated}
          </span>
        </div>
      </div>

      {/* edit mode hint */}
      {EDIT_MODE && (
        <div style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
          color: "var(--muted)", letterSpacing: 0.5, margin: "10px 0 0",
        }}>
          Click any card to open the detail panel and move it between rings.
          Changes save {SAVE_TARGET} immediately.
        </div>
      )}

      {/* fuzzy search */}
      <div style={{ margin: "14px 0 4px" }}>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search — try a typo, a partial word, or a topic…"
          style={{
            width: "100%", boxSizing: "border-box", fontFamily: "Georgia, serif", fontSize: 15,
            padding: "10px 14px", border: "1.5px solid var(--frame)", background: "var(--surface-1)",
            color: "var(--ink)",
          }}
        />
        <div style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, color: "var(--faint)",
          letterSpacing: 0.5, marginTop: 4,
        }}>
          Fuzzy match across name, description and topics — finds partial or misspelled terms too.
        </div>
      </div>

      {/* summary strip */}
      <div style={{
        display: "flex", gap: 28, margin: "12px 0 16px",
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--muted)",
        letterSpacing: 1,
      }}>
        <Stat label="SIGNALS" value={total} />
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: RING_INK.Discovered,
            fontFamily: "Georgia, serif", lineHeight: 1 }}>{discCount}</div>
          <div style={{ marginTop: 3 }}>AWAITING REVIEW</div>
          <ProvBar counts={discByProv} active={srcFilter} onPick={setSrcFilter} />
        </div>
        <Stat label="NEW THIS WEEK" value={newCount} color={RING_INK.Trial} />
        <Stat label="SHOWN" value={sorted.length} />
      </div>

      {/* filters + sort */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 4 }}>
          <Pill label="ALL RINGS" active={ringFilter === "All"} onClick={() => setRingFilter("All")} />
          {RINGS.map((r) => (
            <Pill key={r} label={r.toUpperCase()} active={ringFilter === r}
              onClick={() => setRingFilter(r)} color={RING_INK[r]} />
          ))}
        </div>
        <div style={{ marginBottom: 4 }}>
          <Pill label="ALL QUADRANTS" active={quadFilter === "All"} onClick={() => setQuadFilter("All")} />
          {QUADRANTS.map((q) => (
            <Pill key={q} label={q.toUpperCase()} active={quadFilter === q}
              onClick={() => setQuadFilter(q)} />
          ))}
        </div>
        <div style={{ marginBottom: 4 }}>
          <Pill label={`ALL TOPICS${topicFilters.size ? ` (${topicFilters.size} selected)` : ""}`}
            active={topicFilters.size === 0} onClick={() => setTopicFilters(new Set())} />
          {TOPICS.map((t) => (
            <Pill key={t} label={`${t.toUpperCase()} · ${topicFreq[t] || 0}`} active={topicFilters.has(t)}
              onClick={() => toggleTopic(t)} />
          ))}
          <Pill label={`NO TOPIC · ${noTopicCount}`} active={topicFilters.has(NO_TOPIC)}
            onClick={() => toggleTopic(NO_TOPIC)} color={NO_TOPIC_INK} />
        </div>
        <div style={{ marginBottom: 4 }}>
          <Pill label="ALL SOURCES" active={srcFilter === "All"} onClick={() => setSrcFilter("All")} />
          {SRC_ORDER.map((k) => (
            <Pill key={k} label={`${PROVENANCE[k].label} · ${srcFreq[k]}`} active={srcFilter === k}
              onClick={() => setSrcFilter(srcFilter === k ? "All" : k)} color={PROVENANCE[k].color} />
          ))}
        </div>
        <div style={{ marginBottom: 4 }}>
          <Pill label={recentOnly ? "✓ NEW THIS WEEK" : "NEW THIS WEEK ONLY"}
            active={recentOnly} onClick={() => setRecentOnly(!recentOnly)} color={RING_INK.Trial} />
          <Pill label={showDiscovered ? "✓ DISCOVERED VISIBLE" : "DISCOVERED HIDDEN"}
            active={showDiscovered} onClick={() => setShowDiscovered(!showDiscovered)}
            color={RING_INK.Discovered} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
            color: "var(--muted)", letterSpacing: 1.5,
          }}>SORT</span>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
            background: "var(--surface-1)", border: "1.5px solid var(--frame)", color: "var(--ink)",
            padding: "5px 28px 5px 10px", cursor: "pointer",
            appearance: "none", borderRadius: 0,
          }}>
            <option value="default">Discovered first, then momentum</option>
            <option value="relevance">Search relevance</option>
            <option value="momentum">Momentum (high → low)</option>
            <option value="newest">Recently discovered</option>
            <option value="name">Name (A → Z)</option>
            <option value="topic">Topic (A → Z)</option>
            <option value="ring">By ring</option>
          </select>
        </div>
      </div>

      {/* main split — radar (sticky-ish, left) and list (scroll, right) */}
      <div style={{ display: "flex", gap: 22, alignItems: "flex-start", flexWrap: "wrap" }}>
        {/* radar plate */}
        <div style={{
          background: "var(--surface-1)", border: "1px solid var(--frame)",
          boxShadow: "5px 5px 0 var(--frame)", padding: 12,
          flex: "0 0 auto", position: "sticky", top: 12, alignSelf: "flex-start",
        }}>
          <svg width={size} height={size} style={{ display: "block" }}>
            {RINGS.map((r) => (
              <g key={r}>
                <circle cx={cx} cy={cy} r={ringRadii[r]} fill="none"
                  stroke={r === "Discovered" ? RING_INK.Discovered : "var(--ink)"}
                  strokeOpacity={r === "Discovered" ? 0.45 : 0.18}
                  strokeWidth="1"
                  strokeDasharray={r === "Discovered" ? "3 4" : "0"} />
                <text x={cx} y={cy - ringRadii[r] + 12} textAnchor="middle"
                  fill={RING_INK[r]}
                  style={{ fontFamily: "'IBM Plex Mono', monospace",
                           fontSize: 9.5, letterSpacing: 1.5, cursor: "pointer" }}
                  onClick={() => setRingFilter(ringFilter === r ? "All" : r)}>
                  {r.toUpperCase()}
                </text>
              </g>
            ))}
            <line x1={cx} y1={cy - 252} x2={cx} y2={cy + 252} stroke="var(--ink)" strokeOpacity="0.18" />
            <line x1={cx - 252} y1={cy} x2={cx + 252} y2={cy} stroke="var(--ink)" strokeOpacity="0.18" />
            {QUADRANTS.map((q, i) => {
              const pos = [
                { x: cx + 130, y: cy - 240 }, { x: cx - 130, y: cy - 240 },
                { x: cx - 130, y: cy + 248 }, { x: cx + 130, y: cy + 248 },
              ][i];
              const on = quadFilter === q;
              return (
                <text key={q} x={pos.x} y={pos.y} textAnchor="middle"
                  fill={on ? "var(--ink)" : "var(--muted)"}
                  style={{
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 12, letterSpacing: 2, fontWeight: on ? 800 : 600,
                    cursor: "pointer",
                  }}
                  onClick={() => setQuadFilter(on ? "All" : q)}>
                  {q.toUpperCase()}
                </text>
              );
            })}
            {/* Discovered band, split into 12 tiles: 4 quadrants x 3 sources
                (scraped | AI | manual, same order as the legend). Only the
                Discovered annulus subdivides — every other ring stays one
                quadrant wedge. */}
            {QUADRANTS.map((q, qi) => SRC_ORDER.map((src, si) => {
              const a0 = (qi * Math.PI) / 2 + (si * Math.PI) / 6;
              const a1 = a0 + Math.PI / 6;
              const mid = (a0 + a1) / 2, midR = (ringInner.Discovered + ringRadii.Discovered) / 2;
              const dim = srcFilter !== "All" && srcFilter !== src;
              return (
                <g key={q + src}>
                  <path d={sectorPath(cx, cy, ringInner.Discovered, ringRadii.Discovered, a0, a1)}
                    fill={PROVENANCE[src].color} fillOpacity={dim ? 0.02 : 0.09}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSrcFilter(srcFilter === src ? "All" : src)} />
                  {si > 0 && (
                    <line
                      x1={cx + Math.cos(a0) * ringInner.Discovered} y1={cy - Math.sin(a0) * ringInner.Discovered}
                      x2={cx + Math.cos(a0) * ringRadii.Discovered} y2={cy - Math.sin(a0) * ringRadii.Discovered}
                      stroke="var(--ink)" strokeOpacity="0.2" strokeWidth="1" />
                  )}
                  <text x={cx + Math.cos(mid) * midR} y={cy - Math.sin(mid) * midR + 3} textAnchor="middle"
                    fill={PROVENANCE[src].color} fillOpacity={dim ? 0.3 : 1}
                    style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 7.5,
                             letterSpacing: 0.5, fontWeight: 700, pointerEvents: "none" }}>
                    {PROVENANCE[src].label}
                  </text>
                </g>
              );
            }))}
            {placed.map((d) => {
              const isHover = hoverId === d.id;
              const isNew = daysAgo(d.first_seen) <= 7;
              const dotColor = d.ring === "Discovered" ? PROVENANCE[provKeyOf(d)].color : RING_INK[d.ring];
              return (
                <g key={d.id} style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoverId(d.id)}
                  onMouseLeave={() => setHoverId(null)}
                  onClick={() => setActive(d)}>
                  {(d.ring === "Discovered" || isNew || isHover) && (
                    <circle cx={d.x} cy={d.y} r={isHover ? 14 : 9} fill="none"
                      stroke={RING_INK[d.ring]} strokeWidth={isHover ? 1.5 : 1}
                      opacity={isHover ? 0.7 : 0.35} />
                  )}
                  <circle cx={d.x} cy={d.y} r={isHover ? 7 : 5}
                    fill={dotColor}
                    stroke={isHover ? "var(--ink)" : "var(--surface-1)"}
                    strokeWidth={isHover ? 2 : 1.5} />
                </g>
              );
            })}
          </svg>
          <div style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "var(--faint)",
            letterSpacing: 0.3, marginTop: 8, maxWidth: size, lineHeight: 1.5,
          }}>
            The Discovered band is split into 12 tiles — 4 quadrants x scraped/AI/manual,
            same order as the SOURCE legend above. Click a tile, a SOURCE pill, or a legend
            chip to filter by how an item was found.
          </div>
        </div>

        {/* card list */}
        <div style={{ flex: "1 1 460px", minWidth: 320 }}>
          {sorted.length === 0 ? (
            <div style={{
              fontFamily: "Georgia, serif", fontSize: 14, fontStyle: "italic",
              color: "var(--muted)", padding: 20,
            }}>No signals match the current filters.</div>
          ) : (
            <div style={{
              display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
              gap: 14,
            }}>
              {sorted.map((d, i) => {
                const isNew = daysAgo(d.first_seen) <= 7;
                const isDisc = d.ring === "Discovered";
                const isHover = hoverId === d.id;
                return (
                  <article key={d.id}
                    onMouseEnter={() => setHoverId(d.id)}
                    onMouseLeave={() => setHoverId(null)}
                    onClick={() => setActive(d)}
                    style={{
                      background: isDisc ? "var(--card-disc)" : "var(--surface-1)",
                      border: "1px solid var(--frame)",
                      boxShadow: isHover
                        ? "7px 7px 0 " + (isDisc ? RING_INK.Discovered : "var(--frame)")
                        : "4px 4px 0 " + (isDisc ? RING_INK.Discovered : "var(--frame)"),
                      padding: "14px 14px 12px", position: "relative",
                      cursor: "pointer", transition: "box-shadow .12s",
                    }}>
                    <div style={{
                      position: "absolute", top: -1, right: -1,
                      background: RING_INK[d.ring], color: "var(--on-fill)",
                      fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, letterSpacing: 1.5,
                      padding: "3px 8px",
                    }}>{d.ring.toUpperCase()}</div>
                    <div style={{
                      fontFamily: "'IBM Plex Mono', monospace", fontSize: 9,
                      color: "var(--muted)", letterSpacing: 1.5, marginBottom: 5,
                    }}>
                      № {String(i + 1).padStart(2, "0")} — {d.quadrant.toUpperCase()}
                      {isNew && <span style={{ color: RING_INK.Trial }}> · NEW</span>}
                      {" "}<ProvBadge item={d} />
                    </div>
                    <h2 style={{
                      margin: "0 0 6px", fontSize: 18, fontWeight: 800,
                      letterSpacing: -0.4, lineHeight: 1.15,
                    }}>{highlightMatch(d.name, query)}</h2>
                    <p style={{ margin: "0 0 10px", fontSize: 12.5, lineHeight: 1.5,
                      color: "var(--ink-2)", display: "-webkit-box",
                      WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden",
                    }}>{highlightMatch(d.description, query)}</p>
                    <TopicChips topics={d.topics} onTopicClick={toggleTopic} />
                    <div style={{
                      borderTop: "1px solid var(--rule)", paddingTop: 7,
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                      fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "var(--muted)",
                    }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                        {d.source}{d.company ? " · " + d.company : ""}
                        <Sparkline history={d.stars_history} w={40} h={14} />
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        m{d.momentum}
                        <span style={{ display: "inline-block", width: 32, height: 4, background: "var(--track)" }}>
                          <span style={{
                            display: "block", height: "100%", width: d.momentum + "%",
                            background: RING_INK[d.ring],
                          }} />
                        </span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* modal — detail + ring editor + notes */}
      {activeLive && (
        <div onClick={() => setActive(null)} style={{
          position: "fixed", inset: 0, background: "var(--scrim)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 20, zIndex: 50,
        }}>
          <article onClick={(e) => e.stopPropagation()} style={{
            background: activeLive.ring === "Discovered" ? "var(--card-disc)" : "var(--surface-1)",
            border: "1px solid var(--frame)",
            boxShadow: "8px 8px 0 " + (activeLive.ring === "Discovered" ? RING_INK.Discovered : "var(--frame)"),
            padding: "20px 22px", position: "relative",
            width: "100%", maxWidth: 540, maxHeight: "90vh", overflowY: "auto",
            fontFamily: "Georgia, serif",
          }}>
            <button onClick={() => setActive(null)} aria-label="Close" style={{
              position: "absolute", top: 8, right: 8,
              background: "transparent", border: "none", cursor: "pointer",
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 18, color: "var(--muted)",
              padding: "2px 8px", lineHeight: 1,
            }}>×</button>

            <div style={{
              position: "absolute", top: -1, left: 22,
              background: RING_INK[activeLive.ring], color: "var(--on-fill)",
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.5,
              padding: "4px 9px",
            }}>{activeLive.ring.toUpperCase()}</div>

            <div style={{ height: 18 }} />

            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
              color: "var(--muted)", letterSpacing: 1.5, marginBottom: 6,
            }}>
              {activeLive.quadrant.toUpperCase()} · {activeLive.source.toUpperCase()}
              {activeLive.company ? " · " + activeLive.company.toUpperCase() : ""}
              {daysAgo(activeLive.first_seen) <= 7 && <span style={{ color: RING_INK.Trial }}> · NEW</span>}
              {" "}<ProvBadge item={activeLive} />
            </div>

            <h2 style={{
              margin: "0 0 8px", fontSize: 26, fontWeight: 800,
              letterSpacing: -0.5, lineHeight: 1.1,
            }}>{highlightMatch(activeLive.name, query)}</h2>

            <p style={{ margin: "0 0 14px", fontSize: 14.5, lineHeight: 1.55, color: "var(--ink-2)" }}>
              {highlightMatch(activeLive.description, query)}
            </p>

            {activeLive.url && activeLive.url !== "#" && (
              <a href={activeLive.url} target="_blank" rel="noreferrer" style={{
                display: "inline-block", fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 10.5, color: "var(--ink)", letterSpacing: 1,
                borderBottom: "1px solid var(--frame)", textDecoration: "none",
                marginBottom: 12,
              }}>OPEN SOURCE ↗</a>
            )}

            <TopicChips topics={activeLive.topics} onTopicClick={toggleTopic} />

            {activeLive.ring === "Archived" && activeLive.archived_at && (
              <div style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
                color: RING_INK.Archived, letterSpacing: 1, marginBottom: 12,
              }}>ARCHIVED {activeLive.archived_at} · {daysAgo(activeLive.archived_at)}d ago</div>
            )}

            <div style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              borderTop: "1px solid var(--rule)", borderBottom: "1px solid var(--rule)",
              padding: "8px 0", marginBottom: 14,
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--muted)",
            }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                first seen {activeLive.first_seen}
                {activeLive.stars ? <span>★{(activeLive.stars / 1000).toFixed(1)}k</span> : null}
                <Sparkline history={activeLive.stars_history} />
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                m{activeLive.momentum}
                <span style={{ display: "inline-block", width: 56, height: 5, background: "var(--track)" }}>
                  <span style={{
                    display: "block", height: "100%", width: activeLive.momentum + "%",
                    background: RING_INK[activeLive.ring],
                  }} />
                </span>
              </span>
            </div>

            {/* ring editor — saves immediately to disk (edit mode only) */}
            {EDIT_MODE && (
              <RingEditor item={activeLive} onSetRing={onSetRing} saveStatus={saveStatus} />
            )}

            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
              color: "var(--muted)", letterSpacing: 1.5, marginBottom: 5,
            }}>NOTES</div>
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value); setNoteStatus("dirty"); }}
              placeholder="why is this on the radar? what to try? what to watch?"
              style={{
                width: "100%", boxSizing: "border-box", minHeight: 110,
                fontFamily: "Georgia, serif", fontSize: 13.5, lineHeight: 1.5,
                color: "var(--ink)", background: "var(--input-bg)",
                border: "1px solid var(--input-border)", padding: "9px 11px", resize: "vertical",
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between",
              alignItems: "center", marginTop: 7 }}>
              <span style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
                color: noteStatus === "saved" ? RING_INK.Adopted
                     : noteStatus === "dirty" ? "var(--star)" : "var(--muted)",
                letterSpacing: 1,
              }}>
                {noteStatus === "saved" ? "✓ SAVED"
                  : noteStatus === "dirty" ? "● UNSAVED"
                  : "STORED PER USER"}
              </span>
              <button onClick={onSave} style={{
                background: "var(--ink)", color: "var(--on-fill)", border: "none",
                padding: "6px 14px", cursor: "pointer",
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, letterSpacing: 1.5,
              }}>SAVE NOTE</button>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

/* ===================== INDEX — topic-first sortable table =====================
   The second view, same cream/serif/mono paper language as Atlas, but built
   for scanning many signals at once rather than
   browsing cards: a sortable table (click any column, including Topics) with
   a topic-frequency sidebar standing in for the radar plate. Row click opens
   the same kind of detail modal as Atlas — ring editor and notes included. */
function Index({ data, status, onSetRing, saveStatus }) {
  const [active, setActive] = useState(null);
  const [ringFilter, setRingFilter] = useState("All");
  const [quadFilter, setQuadFilter] = useState("All");
  const [topicFilters, setTopicFilters] = useState(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [sortKey, setSortKey] = useState("momentum");
  const [sortDir, setSortDir] = useState(-1);
  const [note, setNote] = useState("");
  const [noteStatus, setNoteStatus] = useState("");

  const toggleTopic = (t) => setTopicFilters((prev) => {
    const next = new Set(prev);
    next.has(t) ? next.delete(t) : next.add(t);
    return next;
  });

  const topicFreq = useMemo(() => topicCounts(data.items), [data]);
  const maxTopicFreq = Math.max(1, ...Object.values(topicFreq));
  const noTopicCount = useMemo(() => data.items.filter(hasNoTopics).length, [data]);

  const filtered = useMemo(() => data.items.filter((d) => {
    if (ringFilter !== "All" && d.ring !== ringFilter) return false;
    if (quadFilter !== "All" && d.quadrant !== quadFilter) return false;
    if (topicFilters.size) {
      const match = (d.topics || []).some((t) => topicFilters.has(t))
        || (topicFilters.has(NO_TOPIC) && hasNoTopics(d));
      if (!match) return false;
    }
    return true;
  }), [data, ringFilter, quadFilter, topicFilters]);

  const query = searchQuery.trim();
  const scored = useMemo(() => {
    const withScores = filtered.map((d) => ({ d, score: itemScore(query, d) }));
    return query ? withScores.filter((x) => x.score >= 0) : withScores;
  }, [filtered, query]);

  const sorted = useMemo(() => {
    const arr = [...scored];
    const ringIdx = { Adopted: 0, Trial: 1, Assess: 2, Discovered: 3, Archived: 4 };
    arr.sort((a, b) => {
      if (query && sortKey === "relevance") return (b.score - a.score) * -sortDir;
      switch (sortKey) {
        case "name": return a.d.name.localeCompare(b.d.name) * sortDir;
        case "quadrant": return a.d.quadrant.localeCompare(b.d.quadrant) * sortDir;
        case "ring": return (ringIdx[a.d.ring] - ringIdx[b.d.ring]) * sortDir;
        case "topic": {
          const ta = (a.d.topics || [])[0] || "￿", tb = (b.d.topics || [])[0] || "￿";
          return ta.localeCompare(tb) * sortDir;
        }
        case "stars": return ((a.d.stars || 0) - (b.d.stars || 0)) * sortDir;
        case "first_seen": return (a.d.first_seen || "").localeCompare(b.d.first_seen || "") * sortDir;
        default: return ((a.d.momentum || 0) - (b.d.momentum || 0)) * sortDir;
      }
    });
    return arr.map((x) => x.d);
  }, [scored, sortKey, sortDir, query]);

  const onSort = (key) => {
    if (sortKey === key) { setSortDir((d) => -d); return; }
    setSortKey(key);
    setSortDir(key === "name" || key === "topic" || key === "quadrant" ? 1 : -1);
  };

  const onSearchChange = (v) => {
    setSearchQuery(v);
    if (v.trim()) setSortKey("relevance");
  };

  const activeLive = active ? (data.items.find((x) => x.id === active.id) || active) : null;

  useEffect(() => {
    let alive = true;
    if (!active) { setNote(""); setNoteStatus(""); return; }
    loadNote(active.id).then((t) => { if (alive) { setNote(t); setNoteStatus(""); } });
    return () => { alive = false; };
  }, [active?.id]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e) => { if (e.key === "Escape") setActive(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const onSave = async () => {
    if (!active) return;
    const ok = await saveNote(active.id, note);
    setNoteStatus(ok ? "saved" : "error");
    if (ok) setTimeout(() => setNoteStatus(""), 2000);
  };

  const total = data.items.length;
  const discCount = data.items.filter((d) => d.ring === "Discovered").length;
  const newCount = data.items.filter((d) => daysAgo(d.first_seen) <= 7).length;

  const COLUMNS = [
    { key: "name", label: "NAME" },
    { key: "ring", label: "RING" },
    { key: "quadrant", label: "QUADRANT" },
    { key: "topic", label: "TOPICS" },
    { key: "momentum", label: "MOMENTUM" },
    { key: "stars", label: "STARS" },
    { key: "first_seen", label: "FIRST SEEN" },
  ];

  return (
    <div style={{
      fontFamily: "Georgia, 'Times New Roman', serif",
      background: "var(--page)", color: "var(--ink)", minHeight: "100%", padding: "30px 34px",
    }}>
      {/* masthead */}
      <div style={{ borderBottom: "3px solid var(--ink)", paddingBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <h1 style={{ margin: 0, fontSize: 44, fontWeight: 800, letterSpacing: -1, lineHeight: 1 }}>
            The Index
          </h1>
          <span style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
            color: "var(--muted)", letterSpacing: 1, textAlign: "right",
          }}>
            TOPIC INDEX · SORTABLE VIEW<br />
            {status === "live" ? "LIVE FEED" : "SAMPLE DATA"} — {data.generated}
          </span>
        </div>
      </div>

      {/* fuzzy search */}
      <div style={{ margin: "14px 0 4px" }}>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search — try a typo, a partial word, or a topic…"
          style={{
            width: "100%", boxSizing: "border-box", fontFamily: "Georgia, serif", fontSize: 15,
            padding: "10px 14px", border: "1.5px solid var(--frame)", background: "var(--surface-1)",
            color: "var(--ink)",
          }}
        />
        <div style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, color: "var(--faint)",
          letterSpacing: 0.5, marginTop: 4,
        }}>
          Fuzzy match across name, description and topics — finds partial or misspelled terms too.
        </div>
      </div>

      {/* summary strip */}
      <div style={{
        display: "flex", gap: 28, margin: "12px 0 16px",
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--muted)",
        letterSpacing: 1,
      }}>
        <Stat label="SIGNALS" value={total} />
        <Stat label="AWAITING REVIEW" value={discCount} color={RING_INK.Discovered} />
        <Stat label="NEW THIS WEEK" value={newCount} color={RING_INK.Trial} />
        <Stat label="SHOWN" value={sorted.length} />
      </div>

      {/* sidebar + table */}
      <div style={{ display: "flex", gap: 22, alignItems: "flex-start", flexWrap: "wrap" }}>
        {/* sidebar — ring/quadrant facets + topic frequency list, doubles as filters */}
        <div style={{
          background: "var(--surface-1)", border: "1px solid var(--frame)",
          boxShadow: "5px 5px 0 var(--frame)", padding: "16px 16px 18px",
          flex: "0 0 240px", position: "sticky", top: 12, alignSelf: "flex-start",
        }}>
          <div style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
            color: "var(--muted)", letterSpacing: 1.5, marginBottom: 6,
          }}>RING</div>
          <div style={{ marginBottom: 10 }}>
            <Pill label="ALL" active={ringFilter === "All"} onClick={() => setRingFilter("All")} />
            {RINGS.map((r) => (
              <Pill key={r} label={r.toUpperCase()} active={ringFilter === r}
                onClick={() => setRingFilter(ringFilter === r ? "All" : r)} color={RING_INK[r]} />
            ))}
          </div>

          <div style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
            color: "var(--muted)", letterSpacing: 1.5, marginBottom: 6,
          }}>QUADRANT</div>
          <div style={{ marginBottom: 14 }}>
            <Pill label="ALL" active={quadFilter === "All"} onClick={() => setQuadFilter("All")} />
            {QUADRANTS.map((q) => (
              <Pill key={q} label={q.toUpperCase()} active={quadFilter === q}
                onClick={() => setQuadFilter(quadFilter === q ? "All" : q)} />
            ))}
          </div>

          <div style={{
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
            color: "var(--muted)", letterSpacing: 1.5, marginBottom: 8,
            display: "flex", justifyContent: "space-between", alignItems: "baseline",
          }}>
            <span>TOPICS {topicFilters.size ? `· ${topicFilters.size} SELECTED` : ""}</span>
            {topicFilters.size > 0 && (
              <span onClick={() => setTopicFilters(new Set())} style={{ cursor: "pointer", textDecoration: "underline", opacity: 0.7 }}>
                clear
              </span>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            {TOPICS.map((t) => {
              const on = topicFilters.has(t);
              const count = topicFreq[t] || 0;
              return (
                <div key={t} onClick={() => toggleTopic(t)} style={{
                  display: "flex", alignItems: "center", gap: 8, cursor: "pointer",
                  padding: "4px 6px", borderRadius: 3,
                  background: on ? "var(--chip)" : "transparent",
                  border: "1px solid " + (on ? "var(--frame)" : "transparent"),
                  fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
                }}>
                  <span style={{ flex: "1 1 auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t}</span>
                  <span style={{ flex: "0 0 46px", height: 5, background: "var(--track)", display: "inline-block" }}>
                    <span style={{ display: "block", height: "100%", width: `${Math.min(100, (count / maxTopicFreq) * 100)}%`, background: on ? "var(--ink)" : "var(--faint)" }} />
                  </span>
                  <span style={{ flex: "0 0 auto", color: "var(--faint)", fontSize: 9.5 }}>{count}</span>
                </div>
              );
            })}
            {/* untriaged pool — items with no curated topic, otherwise invisible
                to every topic filter. Bar is clamped since it dwarfs the rest. */}
            <div style={{ borderTop: "1px solid var(--rule)", margin: "5px 6px 0" }} />
            {(() => {
              const on = topicFilters.has(NO_TOPIC);
              return (
                <div onClick={() => toggleTopic(NO_TOPIC)} style={{
                  display: "flex", alignItems: "center", gap: 8, cursor: "pointer",
                  padding: "4px 6px", borderRadius: 3,
                  background: on ? "var(--chip)" : "transparent",
                  border: "1px solid " + (on ? "var(--frame)" : "transparent"),
                  fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
                  fontStyle: "italic", color: NO_TOPIC_INK,
                }}>
                  <span style={{ flex: "1 1 auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>no topic</span>
                  <span style={{ flex: "0 0 46px", height: 5, background: "var(--track)", display: "inline-block" }}>
                    <span style={{ display: "block", height: "100%", width: `${Math.min(100, (noTopicCount / maxTopicFreq) * 100)}%`, background: NO_TOPIC_INK }} />
                  </span>
                  <span style={{ flex: "0 0 auto", color: "var(--faint)", fontSize: 9.5 }}>{noTopicCount}</span>
                </div>
              );
            })()}
          </div>
        </div>

        {/* sortable table */}
        <div style={{
          flex: "1 1 520px", minWidth: 320, background: "var(--surface-1)",
          border: "1px solid var(--frame)", boxShadow: "5px 5px 0 var(--frame)",
          padding: 4, overflowX: "auto",
        }}>
          {sorted.length === 0 ? (
            <div style={{ fontFamily: "Georgia, serif", fontSize: 14, fontStyle: "italic", color: "var(--muted)", padding: 20 }}>
              No signals match the current filters.
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "'IBM Plex Mono', monospace", fontSize: 11.5 }}>
              <thead>
                <tr>
                  {COLUMNS.map((c) => (
                    <th key={c.key} onClick={() => onSort(c.key)} style={{
                      textAlign: "left", fontSize: 9.5, letterSpacing: 1, color: sortKey === c.key ? "var(--ink)" : "var(--muted)",
                      fontWeight: sortKey === c.key ? 800 : 600, padding: "8px 10px",
                      borderBottom: "1.5px solid var(--frame)", cursor: "pointer", whiteSpace: "nowrap",
                    }}>
                      {c.label}{sortKey === c.key ? (sortDir === 1 ? " ▲" : " ▼") : ""}
                    </th>
                  ))}
                  <th style={{ textAlign: "left", fontSize: 9.5, letterSpacing: 1, color: "var(--muted)", padding: "8px 10px", borderBottom: "1.5px solid var(--frame)" }}>
                    DESCRIPTION
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((d) => (
                  <tr key={d.id} onClick={() => setActive(d)} style={{ cursor: "pointer", borderBottom: "1px solid var(--track)" }}
                    onMouseEnter={(e) => e.currentTarget.style.background = "var(--row-hover)"}
                    onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}>
                    <td style={{ padding: "8px 10px", fontFamily: "Georgia, serif", fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>
                      {highlightMatch(d.name, query)}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <span style={{
                        fontSize: 9, letterSpacing: 1, color: "var(--on-fill)", background: RING_INK[d.ring],
                        padding: "2px 7px", borderRadius: 3,
                      }}>{d.ring.toUpperCase()}</span>
                    </td>
                    <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{d.quadrant}</td>
                    <td style={{ padding: "8px 10px" }}>
                      {(d.topics || []).length
                        ? d.topics.map((t) => (
                          <span key={t} onClick={(e) => { e.stopPropagation(); toggleTopic(t); }} style={{
                            fontSize: 9.5, color: "var(--ink)", background: "var(--chip)", border: "1px solid var(--rule)",
                            padding: "2px 7px", borderRadius: 20, marginRight: 3, display: "inline-block", cursor: "pointer",
                          }}>{t.toUpperCase()}</span>
                        ))
                        : <span style={{ color: "var(--faint)" }}>—</span>}
                    </td>
                    <td style={{ padding: "8px 10px", color: "var(--muted)" }}>
                      {d.momentum}
                      <span style={{ display: "inline-block", width: 32, height: 4, background: "var(--track)", marginLeft: 6, verticalAlign: "middle" }}>
                        <span style={{ display: "block", height: "100%", width: d.momentum + "%", background: RING_INK[d.ring] }} />
                      </span>
                    </td>
                    <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{d.stars ? (d.stars / 1000).toFixed(1) + "k" : "—"}</td>
                    <td style={{ padding: "8px 10px", color: "var(--muted)" }}>{d.first_seen || "—"}</td>
                    <td style={{
                      padding: "8px 10px", color: "var(--ink-2)", fontFamily: "Georgia, serif", fontSize: 12.5,
                      maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    }}>{highlightMatch(d.description, query)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* modal — same detail/ring-editor/notes idiom as Atlas */}
      {activeLive && (
        <div onClick={() => setActive(null)} style={{
          position: "fixed", inset: 0, background: "var(--scrim)",
          display: "flex", alignItems: "center", justifyContent: "center",
          padding: 20, zIndex: 50,
        }}>
          <article onClick={(e) => e.stopPropagation()} style={{
            background: activeLive.ring === "Discovered" ? "var(--card-disc)" : "var(--surface-1)",
            border: "1px solid var(--frame)",
            boxShadow: "8px 8px 0 " + (activeLive.ring === "Discovered" ? RING_INK.Discovered : "var(--frame)"),
            padding: "20px 22px", position: "relative",
            width: "100%", maxWidth: 540, maxHeight: "90vh", overflowY: "auto",
            fontFamily: "Georgia, serif",
          }}>
            <button onClick={() => setActive(null)} aria-label="Close" style={{
              position: "absolute", top: 8, right: 8,
              background: "transparent", border: "none", cursor: "pointer",
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 18, color: "var(--muted)",
              padding: "2px 8px", lineHeight: 1,
            }}>×</button>

            <div style={{
              position: "absolute", top: -1, left: 22,
              background: RING_INK[activeLive.ring], color: "var(--on-fill)",
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.5,
              padding: "4px 9px",
            }}>{activeLive.ring.toUpperCase()}</div>

            <div style={{ height: 18 }} />

            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
              color: "var(--muted)", letterSpacing: 1.5, marginBottom: 6,
            }}>
              {activeLive.quadrant.toUpperCase()} · {activeLive.source.toUpperCase()}
              {activeLive.company ? " · " + activeLive.company.toUpperCase() : ""}
              {daysAgo(activeLive.first_seen) <= 7 && <span style={{ color: RING_INK.Trial }}> · NEW</span>}
              {" "}<ProvBadge item={activeLive} />
            </div>

            <h2 style={{
              margin: "0 0 8px", fontSize: 26, fontWeight: 800,
              letterSpacing: -0.5, lineHeight: 1.1,
            }}>{highlightMatch(activeLive.name, query)}</h2>

            <p style={{ margin: "0 0 14px", fontSize: 14.5, lineHeight: 1.55, color: "var(--ink-2)" }}>
              {highlightMatch(activeLive.description, query)}
            </p>

            {activeLive.url && activeLive.url !== "#" && (
              <a href={activeLive.url} target="_blank" rel="noreferrer" style={{
                display: "inline-block", fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 10.5, color: "var(--ink)", letterSpacing: 1,
                borderBottom: "1px solid var(--frame)", textDecoration: "none",
                marginBottom: 12,
              }}>OPEN SOURCE ↗</a>
            )}

            <TopicChips topics={activeLive.topics} onTopicClick={toggleTopic} />

            {activeLive.ring === "Archived" && activeLive.archived_at && (
              <div style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
                color: RING_INK.Archived, letterSpacing: 1, marginBottom: 12,
              }}>ARCHIVED {activeLive.archived_at} · {daysAgo(activeLive.archived_at)}d ago</div>
            )}

            <div style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              borderTop: "1px solid var(--rule)", borderBottom: "1px solid var(--rule)",
              padding: "8px 0", marginBottom: 14,
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--muted)",
            }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                first seen {activeLive.first_seen}
                {activeLive.stars ? <span>★{(activeLive.stars / 1000).toFixed(1)}k</span> : null}
                <Sparkline history={activeLive.stars_history} />
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 5 }}>
                m{activeLive.momentum}
                <span style={{ display: "inline-block", width: 56, height: 5, background: "var(--track)" }}>
                  <span style={{
                    display: "block", height: "100%", width: activeLive.momentum + "%",
                    background: RING_INK[activeLive.ring],
                  }} />
                </span>
              </span>
            </div>

            {EDIT_MODE && (
              <RingEditor item={activeLive} onSetRing={onSetRing} saveStatus={saveStatus} />
            )}

            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
              color: "var(--muted)", letterSpacing: 1.5, marginBottom: 5,
            }}>NOTES</div>
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value); setNoteStatus("dirty"); }}
              placeholder="why is this on the radar? what to try? what to watch?"
              style={{
                width: "100%", boxSizing: "border-box", minHeight: 110,
                fontFamily: "Georgia, serif", fontSize: 13.5, lineHeight: 1.5,
                color: "var(--ink)", background: "var(--input-bg)",
                border: "1px solid var(--input-border)", padding: "9px 11px", resize: "vertical",
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between",
              alignItems: "center", marginTop: 7 }}>
              <span style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
                color: noteStatus === "saved" ? RING_INK.Adopted
                     : noteStatus === "dirty" ? "var(--star)" : "var(--muted)",
                letterSpacing: 1,
              }}>
                {noteStatus === "saved" ? "✓ SAVED"
                  : noteStatus === "dirty" ? "● UNSAVED"
                  : "STORED PER USER"}
              </span>
              <button onClick={onSave} style={{
                background: "var(--ink)", color: "var(--on-fill)", border: "none",
                padding: "6px 14px", cursor: "pointer",
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, letterSpacing: 1.5,
              }}>SAVE NOTE</button>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}

/* ===================== SHELL ===================== */
export default function App() {
  // initial view honours a #index / #atlas hash so the Reading List page's
  // INDEX tab can deep-link straight to the Index view (and vice versa)
  const [view, setView] = useState(
    () => (typeof window !== "undefined" && window.location.hash.replace("#", "") === "index") ? "index" : "atlas"
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const { data, status } = useRadarData(refreshKey);

  // keep the URL hash in sync so the current view survives a cross-page hop
  const selectView = (id) => {
    setView(id);
    if (typeof history !== "undefined" && history.replaceState) {
      history.replaceState(null, "", "#" + id);
    }
  };

  // {status: "idle"|"saving"|"saved"|"error", activeid: "", name: ""}
  const [saveStatus, setSaveStatus] = useState({ status: "idle", activeid: "", name: "" });

  // Write-through ring change. Only ever invoked from edit-mode affordances,
  // and only reaches a live endpoint when edit_server.py is serving the page.
  const onSetRing = async (id, ring) => {
    setSaveStatus({ status: "saving", activeid: id, name: "" });
    try {
      const r = await fetch("api/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ring }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "save failed");
      setSaveStatus({ status: "saved", activeid: id, name: j.name });
      setRefreshKey((k) => k + 1);
      setTimeout(() => setSaveStatus({ status: "idle", activeid: "", name: "" }), 2000);
    } catch (e) {
      setSaveStatus({ status: "error", activeid: id, name: e.message });
    }
  };

  if (!data) {
    return (
      <div style={{
        minHeight: "100vh", background: "var(--page)", color: "var(--muted)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "monospace", fontSize: 13,
      }}>loading radar…</div>
    );
  }

  return (
    <div style={{
      minHeight: "100vh", background: "#000",
    }}>
      {/* ---- primary bucket nav — shared across every page ---- */}
      <div style={{
        display: "flex", gap: 0, background: "#1a1a1a", padding: "10px 14px",
        fontFamily: "'IBM Plex Mono', ui-monospace, monospace", alignItems: "center",
        flexWrap: "wrap",
      }}>
        <span style={{ color: "#fff", fontWeight: 600, letterSpacing: 3, fontSize: 13,
          marginRight: 16, paddingRight: 16, borderRight: "1px solid #333" }}>TECH RADAR</span>
        <span style={{ background: "#fff", color: "#000", border: "1px solid #fff",
          padding: "6px 14px", marginRight: 8, fontSize: 11, letterSpacing: 1 }}>TECHNOLOGY</span>
        <a href="learning.html" style={{ background: "transparent", color: "#999",
          border: "1px solid #444", textDecoration: "none", padding: "6px 14px",
          marginRight: 8, fontSize: 11, letterSpacing: 1 }}>LEARNING</a>
        <a href="projects.html" style={{ background: "transparent", color: "#999",
          border: "1px solid #444", textDecoration: "none", padding: "6px 14px",
          marginRight: 8, fontSize: 11, letterSpacing: 1 }}>PROJECTS</a>
        <a href="people.html" style={{ background: "transparent", color: "#999",
          border: "1px solid #444", textDecoration: "none", padding: "6px 14px",
          marginRight: 8, fontSize: 11, letterSpacing: 1 }}>PEOPLE</a>
        <a href="discover.html" style={{ background: "transparent", color: "#999",
          border: "1px solid #444", textDecoration: "none", padding: "6px 14px",
          marginRight: 8, fontSize: 11, letterSpacing: 1 }}>DISCOVER</a>
        {EDIT_MODE && (
          <span style={{
            fontSize: 10.5, letterSpacing: 1, padding: "4px 9px", borderRadius: 3,
            background: "#1d6fb8", color: "#fff", marginRight: 6,
          }}>EDIT MODE</span>
        )}
        {EDIT_MODE && saveStatus.status !== "idle" && (
          <span style={{
            fontSize: 10.5, letterSpacing: 1, padding: "4px 9px", borderRadius: 3,
            color: "#1a1a1a",
            background: saveStatus.status === "saving" ? "#fbbf24"
                      : saveStatus.status === "saved"  ? "#4ade80"
                      : "#f87171",
          }}>
            {saveStatus.status === "saving" ? "SAVING..."
             : saveStatus.status === "saved"  ? `✓ ${saveStatus.name}`
             : `✗ ${saveStatus.name}`}
          </span>
        )}
        <span style={{
          marginLeft: "auto", fontSize: 10, letterSpacing: 1,
          color: status === "live" ? "#4ade80" : "#fbbf24",
        }}>
          {status === "live" ? "● radar.json loaded" : "● sample data (radar.json not found)"}
        </span>
        <ThemeToggle />
      </div>

      {/* ---- Technology subnav: Radar / Table (in-page) + Similarity (page) ---- */}
      <div style={{
        display: "flex", gap: 0, background: "#141413", padding: "8px 14px",
        fontFamily: "'IBM Plex Mono', ui-monospace, monospace", alignItems: "center",
        flexWrap: "wrap", borderTop: "1px solid #000",
      }}>
        <span style={{ color: "#777", fontSize: 11, letterSpacing: 1, marginRight: 14 }}>VIEW:</span>
        {[
          { id: "atlas", label: "RADAR" },
          { id: "index", label: "TABLE" },
        ].map((m) => (
          <button key={m.id} onClick={() => selectView(m.id)} style={{
            background: view === m.id ? "#d8d6cc" : "transparent",
            color: view === m.id ? "#000" : "#999",
            border: "1px solid " + (view === m.id ? "#d8d6cc" : "#3a3a3a"),
            padding: "5px 13px", marginRight: 8, fontSize: 11, letterSpacing: 1,
            cursor: "pointer", fontFamily: "inherit",
          }}>{m.label}</button>
        ))}
        <a href="similarity.html" style={{ background: "transparent", color: "#999",
          border: "1px solid #3a3a3a", textDecoration: "none", padding: "5px 13px",
          fontSize: 11, letterSpacing: 1 }}>SIMILARITY</a>
      </div>

      {view === "atlas"
        ? <Atlas data={data} status={status} onSetRing={onSetRing} saveStatus={saveStatus} />
        : <Index data={data} status={status} onSetRing={onSetRing} saveStatus={saveStatus} />}
    </div>
  );
}

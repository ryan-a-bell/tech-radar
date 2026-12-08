import React, { useState, useMemo, useEffect } from "react";

/* ============================================================
   LEARNING LIBRARY — CONTENT RADAR
   Atlas-style companion to the tech radar dashboard: a radar plot
   (snapshot of everything at once) pinned beside a scrollable, readable
   card list — same idea as dashboard.jsx's Atlas view, adapted so a
   glance replaces "quadrant" with "topic" and "ring" with consumption
   status (Discovered → Queued → Reading → Read, with Shelved as the
   deliberate "not for now, maybe later" set-aside).

   Holds mixed learning content — books, articles, videos, certifications,
   and recurring conferences (which carry a list of year-over-year
   `editions`) — in one list, each item carrying a `type`. Reuses the
   same curated TOPICS
   vocabulary as radar_core.TOPICS / dashboard.jsx, so an item and a
   technology can share a topic tag (e.g. both tagged "RAG" or "Quant").

   Reads data/learning.json: { generated, items: [...] }. Falls back to
   the SAMPLE list below if the file can't be fetched (e.g. opening
   learning.html directly from disk).
   ============================================================ */

const TOPICS = ["AI", "ML", "Agents", "Skills", "Prompts", "Trading", "Quant", "RAG", "Data Feeds", "Sales", "3D Printing", "Lego"];

// Status radius order mirrors the tech radar: the most "resolved" state
// sits innermost (Read ~ Adopted), the inbox sits outermost (Discovered),
// and Shelved sits furthest out of all — a deliberate "not now" set-aside,
// same role Archived plays on the tech radar's own RING_ORDER. Queued sits
// between Discovered and Reading: found it AND decided to read it, just
// hasn't started — distinct from Shelved, which is "not for now."
const STATUS_ORDER = ["Read", "Reading", "Queued", "Discovered", "Shelved"];
const STATUS_COLOR = { Discovered: "var(--ring-discovered)", Queued: "var(--st-queued)", Reading: "var(--ring-trial)", Read: "var(--ring-adopted)", Shelved: "var(--st-shelved)" };
const STATUS_BG = { Discovered: "var(--bg-discovered)", Queued: "var(--bg-queued)", Reading: "var(--bg-reading)", Read: "var(--bg-read)", Shelved: "var(--bg-shelved)" };
const STATUS_LABEL = { Discovered: "Discovered", Queued: "Queued", Reading: "In Progress", Read: "Done", Shelved: "Shelved" };

// Content types. A small glyph + label brands each card so books,
// articles and videos are distinguishable at a glance without color
// (color is reserved for status, as on the tech radar).
const TYPES = ["book", "article", "video", "certification", "conference"];
const TYPE_LABEL = { book: "Book", article: "Article", video: "Video", certification: "Certification", conference: "Conference" };
const TYPE_ICON = { book: "▣", article: "❡", video: "▶", certification: "⬡", conference: "◈" };

// Per-edition status of a conference occurrence — its own small vocabulary,
// distinct from the consumption STATUS_COLOR above. Announced = dates known;
// then the personal states an attendee moves through.
const EDITION_STATUS_COLOR = { Announced: "var(--muted)", Interested: "var(--st-queued)", Registered: "var(--ring-trial)", Attended: "var(--ring-adopted)", Skipped: "var(--st-skipped)" };

/* Fallback sample — used if data/learning.json can't be fetched. */
const SAMPLE = {
  generated: "2026-07-03",
  items: [
    { id: "ddia", type: "book", title: "Designing Data-Intensive Applications", author: "Martin Kleppmann", year: 2017, status: "Read", topics: ["Data Feeds", "Skills"], pages: 616, rating: 5, finished: "2026-03-02", blurb: "The reference for how reliable, scalable systems actually store and move data — replication, partitioning, and the tradeoffs behind every database pitch deck." },
    { id: "afml", type: "book", title: "Advances in Financial Machine Learning", author: "Marcos López de Prado", year: 2018, status: "Reading", topics: ["Quant", "ML", "Trading"], pages: 400, pages_read: 210, started: "2026-06-01", blurb: "Why most backtests lie, and a rebuild of the ML pipeline for finance from labeling to cross-validation." },
    { id: "team-topologies", type: "book", title: "Team Topologies", author: "Matthew Skelton & Manuel Pais", year: 2019, status: "Queued", topics: ["Skills"], pages: 245, added: "2026-06-15", queued: "2026-07-25", blurb: "Recommended by three separate engineers this quarter — finally queuing it." },
    { id: "ssml-trading", type: "book", title: "Statistically Sound Machine Learning for Automated Trading of Financial Instruments", author: "David Aronson & Timothy Masters", year: 2013, status: "Shelved", topics: ["Trading", "Quant", "ML"], pages: 244, added: "2026-07-17", shelved: "2026-07-28", shelved_note: "Skimmed the first two chapters — solid on avoiding overfit, but heavier stats-textbook density than useful right now. Revisit once actively building a walk-forward validation pipeline.", blurb: "Building predictive-model trading systems with the TSSB platform, with a hard focus on avoiding overfit and validating that an edge is real rather than data-mined noise." },
    { id: "attention", type: "article", title: "Attention Is All You Need", author: "Vaswani et al.", source: "arXiv", url: "https://arxiv.org/abs/1706.03762", year: 2017, status: "Read", topics: ["ML", "AI"], minutes: 40, rating: 5, finished: "2025-08-11", blurb: "The transformer paper. Worth reading in the original once — every later 'attention' explainer is a gloss on this." },
    { id: "karpathy-gpt", type: "video", title: "Let's build GPT: from scratch, in code, spelled out", author: "Andrej Karpathy", source: "YouTube", url: "https://www.youtube.com/watch?v=kCc8FmEb1nY", year: 2023, status: "Reading", topics: ["ML", "AI"], duration: "1h 56m", started: "2026-07-10", blurb: "Hands-on build of a GPT from the ground up — the clearest walk from bigram model to a working transformer you can find." },
  ],
};

function daysAgo(iso) {
  const d = new Date(iso + "T00:00:00");
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}

/* The date an item was last "touched" by its current status — used for
   the default sort and the "recently touched" sort option. */
function touchedDate(b) { return b.finished || b.started || b.shelved || b.queued || b.added || "0000-00-00"; }

/* The edition of a recurring conference to surface: the soonest upcoming one
   (year >= now), else the most recent past one. Null if none. Mirrors
   learning_core.next_edition so the page and CLI agree. */
function nextEdition(b) {
  const eds = b.editions || [];
  if (!eds.length) return null;
  const year = new Date().getFullYear();
  const upcoming = eds.filter((e) => (e.year || 0) >= year)
                      .sort((a, c) => (a.year || 0) - (c.year || 0));
  if (upcoming.length) return upcoming[0];
  return [...eds].sort((a, c) => (c.year || 0) - (a.year || 0))[0];
}

/* One-line summary of an edition: dates (or year) · location. */
function editionLabel(e) {
  if (!e) return "";
  const when = e.dates || (e.year ? String(e.year) : "");
  return [when, e.location].filter(Boolean).join(" · ");
}

/* Human "length" label per content type — pages for books, read-time for
   articles, runtime for videos, exam price for certifications, and the next
   occurrence for a recurring conference. Returns "" if none. */
function lengthLabel(b) {
  if (b.type === "book") return b.pages ? b.pages + "p" : "";
  if (b.type === "article") return b.minutes ? b.minutes + " min read" : "";
  if (b.type === "video") return b.duration || "";
  if (b.type === "certification") return b.price || "";
  if (b.type === "conference") return editionLabel(nextEdition(b));
  return "";
}

/* Byline under the title: creator, then source (publication / channel for
   articles and videos, exam code for certifications), then year. Books
   just show author · year; a conference shows organizer · recurrence. */
function byline(b) {
  const parts = [b.author];
  if (b.source && b.type !== "book") parts.push(b.source);
  if (b.type === "conference" && b.recurrence) parts.push(b.recurrence);
  if (b.year) parts.push(b.year);
  return parts.filter(Boolean).join(" · ");
}

/* Deterministic pseudo-random hash from a string, used to jitter an item's
   position within its radar sector/ring band (same trick dashboard.jsx
   uses to spread blips without overlapping). */
function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100000;
  return h;
}

/* ===================== FUZZY SEARCH =====================
   Same lightweight subsequence match as dashboard.jsx's Atlas search:
   query characters must appear in order in the target, but need not be
   contiguous or exact. An exact substring scores highest; denser, earlier
   runs score higher than sparse ones. */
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
// matches none of them. 0 (no query) means "everything matches".
function itemScore(query, b) {
  if (!query) return 0;
  const fields = [
    [b.title, 3], [(b.topics || []).join(" "), 2.2], [b.author, 1.5],
    [b.source, 1.2], [b.blurb, 1],
  ];
  let best = -1;
  for (const [text, weight] of fields) {
    const s = fuzzyScore(query, text || "");
    if (s >= 0) best = Math.max(best, s * weight);
  }
  return best;
}

function useLearningData() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    let alive = true;
    fetch("data/learning.json")
      .then((r) => { if (!r.ok) throw new Error("no file"); return r.json(); })
      .then((j) => { if (alive) { setData(j); setStatus("live"); } })
      .catch(() => { if (alive) { setData(SAMPLE); setStatus("sample"); } });
    return () => { alive = false; };
  }, []);
  return { data, status };
}

/* Shared filter pill — same idiom as dashboard.jsx's Pill. */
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

function TopicChips({ topics }) {
  if (!topics || !topics.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
      {topics.map((t) => (
        <span key={t} style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 8.5, letterSpacing: 1,
          color: "var(--ink)", background: "var(--chip)",
          border: "1px solid var(--rule)", padding: "2px 7px", borderRadius: 20,
        }}>{t.toUpperCase()}</span>
      ))}
    </div>
  );
}

/* Small type tag (glyph + label) — brands a card/modal as book/article/video
   without leaning on color, which stays reserved for reading status. */
function TypeTag({ type }) {
  return (
    <span style={{
      fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, letterSpacing: 1.2,
      color: "var(--ink)", background: "var(--chip)", border: "1px solid var(--rule)",
      padding: "2px 7px", borderRadius: 3, textTransform: "uppercase",
      whiteSpace: "nowrap",
    }}>{TYPE_ICON[type] || "▣"} {TYPE_LABEL[type] || type}</span>
  );
}

function Stat({ label, value, color }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 800, color: color || "var(--ink)",
        fontFamily: "Georgia, serif", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
      <div style={{ marginTop: 3 }}>{label}</div>
    </div>
  );
}

function Stars({ rating }) {
  if (!rating) return null;
  return <span style={{ color: "var(--star)", letterSpacing: 1 }}>{"★".repeat(rating)}{"☆".repeat(5 - rating)}</span>;
}

function ProgressBar({ pct, color, width = 44 }) {
  return (
    <span style={{
      display: "inline-block", width, height: 5, background: "var(--track)",
      borderRadius: 3, overflow: "hidden", verticalAlign: "middle", marginLeft: 5,
    }}>
      <span style={{ display: "block", height: "100%", width: pct + "%", background: color }} />
    </span>
  );
}

/* External link chip — opens an article/video (or a book's page) in a new
   tab. stopPropagation so clicking it doesn't also open the detail modal. */
function OpenLink({ url, small }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      style={{
        fontFamily: "'IBM Plex Mono', monospace", fontSize: small ? 9.5 : 10.5,
        letterSpacing: 1, color: "var(--link)", textDecoration: "none",
        borderBottom: "1px solid rgba(29,111,184,0.4)", whiteSpace: "nowrap",
      }}>OPEN ↗</a>
  );
}

function CardFoot({ b }) {
  const len = lengthLabel(b);
  if (b.type === "conference") {
    const ed = nextEdition(b);
    const past = ed && ed.year && ed.year < new Date().getFullYear();
    const left = ed ? `${past ? "latest" : "next"}: ${editionLabel(ed)}`
                    : `${(b.editions || []).length} editions`;
    return (<><span>{left}</span><span>{b.url ? <OpenLink url={b.url} small /> : null}</span></>);
  }
  if (b.status === "Reading") {
    if (b.type === "book" && b.pages_read && b.pages) {
      const pct = Math.round((b.pages_read / b.pages) * 100);
      return (<><span>started {b.started}</span><span>{b.pages_read}/{b.pages}p<ProgressBar pct={pct} color={STATUS_COLOR.Reading} /></span></>);
    }
    return (<><span>started {b.started}</span><span>{b.url ? <OpenLink url={b.url} small /> : len}</span></>);
  }
  if (b.status === "Read") {
    return (<><span>finished {b.finished}</span>{b.rating ? <Stars rating={b.rating} /> : (b.url ? <OpenLink url={b.url} small /> : <span>{len}</span>)}</>);
  }
  if (b.status === "Queued") {
    return (<><span>{b.queued ? `queued ${b.queued} · ${daysAgo(b.queued)}d ago` : "queued to read"}</span><span>{b.url ? <OpenLink url={b.url} small /> : len}</span></>);
  }
  if (b.status === "Shelved") {
    return (<><span>{b.shelved ? `shelved ${b.shelved}` : "shelved"}</span><span>{b.url ? <OpenLink url={b.url} small /> : len}</span></>);
  }
  return (<><span>{b.added ? `added ${b.added} · ${daysAgo(b.added)}d ago` : len}</span><span>{b.url ? <OpenLink url={b.url} small /> : len}</span></>);
}

/* ===================== RADAR PLOT =====================
   Rings encode consumption status, most-resolved sits closest to center —
   the same logic as the tech radar's Adopted→Archived ordering:
     Read (done) → Reading (active) → Queued (decided to read, not started)
     → Discovered (inbox, undecided) → Shelved (decided NOT for now).
   Shelved sits furthest out — a deliberate set-aside, not a "less far
   along" state, mirroring Archived's spot at the end of the tech radar's
   own RING_ORDER. Sectors encode topic, one per entry in TOPICS, instead
   of the tech radar's 4 quadrants. */
function RadarPlot({ items, statusFilter, setStatusFilter, topicFilter, setTopicFilter, hoverId, setHoverId, onSelect }) {
  // Extra horizontal/vertical margin (beyond the label radius) so topic
  // labels near 0°/180°/90°/270° have room for their full text instead of
  // clipping against the SVG edge — works for any topic count, odd or even.
  const width = 720, height = 640, cx = 360, cy = 310;
  const ringR = { Read: 60, Reading: 112, Queued: 164, Discovered: 216, Shelved: 268 };
  const ringInner = { Read: 12, Reading: 60, Queued: 112, Discovered: 164, Shelved: 216 };
  const labelR = 284;
  const sectorSpan = (Math.PI * 2) / TOPICS.length;

  const placed = useMemo(() => items.map((b) => {
    const topicIdx = Math.max(0, TOPICS.indexOf((b.topics || [])[0]));
    const inner = ringInner[b.status] ?? 164;
    const outer = ringR[b.status] ?? 216;
    const h = hashStr(b.id);
    const pad = sectorSpan * 0.16;
    const frac = (h % 1000) / 1000;
    const ang = topicIdx * sectorSpan + pad + frac * (sectorSpan - pad * 2);
    const radFrac = ((h >> 3) % 1000) / 1000;
    const rad = inner + 14 + radFrac * Math.max(8, outer - inner - 24);
    return { ...b, x: cx + Math.cos(ang) * rad, y: cy - Math.sin(ang) * rad };
  }), [items]);

  return (
    <svg width={width} height={height} style={{ display: "block" }}>
      {STATUS_ORDER.map((key) => (
        <g key={key}>
          <circle cx={cx} cy={cy} r={ringR[key]} fill="none"
            stroke={key === "Shelved" ? STATUS_COLOR.Shelved : "var(--ink)"}
            strokeOpacity={key === "Shelved" ? 0.45 : 0.18}
            strokeWidth="1"
            strokeDasharray={key === "Shelved" ? "3 4" : "0"} />
          <text x={cx} y={cy - ringR[key] + 12} textAnchor="middle"
            fill={STATUS_COLOR[key]}
            style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.5, cursor: "pointer" }}
            onClick={() => setStatusFilter(statusFilter === key ? "All" : key)}>
            {STATUS_LABEL[key].toUpperCase()}
          </text>
        </g>
      ))}
      {/* sector spokes — one per topic boundary, radiating from center. Not
          paired into diameters, so this works whether TOPICS has an odd or
          even number of entries (it's grown before, e.g. "Data Feeds"). */}
      {TOPICS.map((_, i) => {
        const ang = i * sectorSpan;
        return (
          <line key={i}
            x1={cx} y1={cy}
            x2={cx + Math.cos(ang) * 272} y2={cy - Math.sin(ang) * 272}
            stroke="var(--ink)" strokeOpacity="0.14" />
        );
      })}
      {TOPICS.map((t, i) => {
        const mid = i * sectorSpan + sectorSpan / 2;
        const x = cx + Math.cos(mid) * labelR;
        const y = cy - Math.sin(mid) * labelR;
        const cosv = Math.cos(mid);
        const anchor = cosv > 0.35 ? "start" : cosv < -0.35 ? "end" : "middle";
        const on = topicFilter === t;
        return (
          <text key={t} x={x} y={y + 3} textAnchor={anchor}
            fill={on ? "var(--ink)" : "var(--muted)"}
            style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1,
              fontWeight: on ? 800 : 600, cursor: "pointer",
            }}
            onClick={() => setTopicFilter(topicFilter === t ? "All" : t)}>
            {t.toUpperCase()}
          </text>
        );
      })}
      {placed.map((b) => {
        const isHover = hoverId === b.id;
        const color = STATUS_COLOR[b.status];
        return (
          <g key={b.id} style={{ cursor: "pointer" }}
            onMouseEnter={() => setHoverId(b.id)} onMouseLeave={() => setHoverId(null)}
            onClick={() => onSelect(b)}>
            {(b.status === "Discovered" || isHover) && (
              <circle cx={b.x} cy={b.y} r={isHover ? 13 : 9} fill="none"
                stroke={color} strokeWidth={isHover ? 1.5 : 1} opacity={isHover ? 0.7 : 0.35} />
            )}
            <circle cx={b.x} cy={b.y} r={isHover ? 7 : 5} fill={color}
              stroke={isHover ? "var(--ink)" : "var(--surface-1)"} strokeWidth={isHover ? 2 : 1.5}
              opacity={!isHover && b.status === "Shelved" ? 0.55 : 1} />
          </g>
        );
      })}
    </svg>
  );
}

function ItemCard({ b, hoverId, setHoverId, onSelect }) {
  const isHover = hoverId === b.id;
  return (
    <article
      onMouseEnter={() => setHoverId(b.id)} onMouseLeave={() => setHoverId(null)}
      onClick={() => onSelect(b)}
      style={{
        background: "var(--surface-1)", border: "1px solid var(--frame)",
        boxShadow: isHover ? `7px 7px 0 ${STATUS_COLOR[b.status]}` : `4px 4px 0 ${STATUS_COLOR[b.status]}`,
        padding: "14px 14px 12px", position: "relative", cursor: "pointer",
        transition: "box-shadow .12s, transform .12s",
        transform: isHover ? "translate(-2px, -2px)" : "none",
      }}>
      <div style={{
        position: "absolute", top: -1, right: -1,
        background: STATUS_COLOR[b.status], color: "var(--on-fill)",
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, letterSpacing: 1.5,
        padding: "3px 8px", textTransform: "uppercase",
      }}>{STATUS_LABEL[b.status]}</div>
      <div style={{ marginBottom: 6 }}><TypeTag type={b.type} /></div>
      <div style={{
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 9, color: "var(--muted)",
        letterSpacing: 1.2, marginBottom: 5, textTransform: "uppercase", paddingRight: 70,
      }}>{byline(b)}</div>
      <h3 style={{ margin: "0 0 6px", fontSize: 17, fontWeight: 800, letterSpacing: -0.3, lineHeight: 1.2 }}>
        {b.title}
      </h3>
      <p style={{
        margin: "0 0 10px", fontSize: 12.5, lineHeight: 1.5, color: "var(--ink-2)",
        display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden",
      }}>{b.blurb}</p>
      {b.status === "Shelved" && b.shelved_note && (
        <p style={{
          margin: "0 0 10px", fontSize: 11.5, lineHeight: 1.5, fontStyle: "italic",
          color: STATUS_COLOR.Shelved, borderLeft: `2px solid ${STATUS_COLOR.Shelved}`, paddingLeft: 8,
        }}>{b.shelved_note}</p>
      )}
      <TopicChips topics={b.topics} />
      <div style={{
        borderTop: "1px solid var(--rule)", paddingTop: 8,
        display: "flex", justifyContent: "space-between", alignItems: "center",
        fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, color: "var(--muted)",
      }}><CardFoot b={b} /></div>
    </article>
  );
}

function DetailModal({ item, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!item) return null;
  const b = item;
  const len = lengthLabel(b);
  return (
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, background: "var(--scrim)",
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: 20, zIndex: 50,
    }}>
      <article onClick={(e) => e.stopPropagation()} style={{
        background: "var(--surface-1)", border: "1px solid var(--frame)",
        boxShadow: `8px 8px 0 ${STATUS_COLOR[b.status]}`,
        padding: "22px 24px", position: "relative",
        width: "100%", maxWidth: 520, maxHeight: "86vh", overflowY: "auto",
        fontFamily: "Georgia, serif",
      }}>
        <button onClick={onClose} aria-label="Close" style={{
          position: "absolute", top: 8, right: 10,
          background: "transparent", border: "none", cursor: "pointer",
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 20, color: "var(--muted)",
          padding: "4px 8px", lineHeight: 1,
        }}>×</button>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
          <span style={{
            display: "inline-block", color: "var(--on-fill)", background: STATUS_COLOR[b.status],
            fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.5,
            padding: "4px 9px", textTransform: "uppercase",
          }}>{STATUS_LABEL[b.status]}</span>
          <TypeTag type={b.type} />
        </div>
        <h2 style={{ margin: "0 0 4px", fontSize: 26, letterSpacing: -0.5, lineHeight: 1.1 }}>{b.title}</h2>
        <div style={{ fontSize: 12.5, color: "var(--muted)", fontStyle: "italic", marginBottom: 12 }}>
          {byline(b)}
        </div>
        <p style={{ fontSize: 14.5, lineHeight: 1.6, color: "var(--ink-2)", margin: "0 0 14px" }}>{b.blurb}</p>
        {b.status === "Shelved" && b.shelved_note && (
          <p style={{
            fontSize: 13, lineHeight: 1.6, fontStyle: "italic", color: STATUS_COLOR.Shelved,
            borderLeft: `2px solid ${STATUS_COLOR.Shelved}`, paddingLeft: 10, margin: "0 0 14px",
          }}>{b.shelved_note}</p>
        )}
        {b.type === "conference" && (b.editions || []).length > 0 && (
          <div style={{ margin: "0 0 14px" }}>
            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5,
              letterSpacing: 1.5, color: "var(--muted)", textTransform: "uppercase",
              marginBottom: 6,
            }}>Editions</div>
            {b.editions.map((e) => (
              <div key={e.year} style={{
                display: "flex", gap: 8, alignItems: "baseline",
                padding: "6px 0", borderBottom: "1px solid var(--track)",
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--ink-2)",
              }}>
                <span style={{ fontWeight: 700, minWidth: 34 }}>{e.year}</span>
                <span style={{
                  color: "var(--on-fill)", background: EDITION_STATUS_COLOR[e.status] || "var(--muted)",
                  fontSize: 8.5, letterSpacing: 1, padding: "2px 6px",
                  textTransform: "uppercase", alignSelf: "center",
                }}>{e.status || "—"}</span>
                <span style={{ flex: 1 }}>
                  {[e.dates, e.location].filter(Boolean).join(" · ") || "dates TBD"}
                  {e.cfp && (
                    <span style={{ display: "block", color: "var(--warn)", fontSize: 10 }}>
                      CFP: {e.cfp}
                    </span>
                  )}
                </span>
                {e.url && <OpenLink url={e.url} small />}
              </div>
            ))}
          </div>
        )}
        {b.url && (
          <div style={{ margin: "0 0 14px" }}><OpenLink url={b.url} /></div>
        )}
        <TopicChips topics={b.topics} />
        <div style={{
          display: "flex", justifyContent: "space-between", borderTop: "1px solid var(--rule)",
          paddingTop: 10, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--muted)",
        }}>
          {b.status === "Reading" && (
            b.type === "book" && b.pages_read && b.pages
              ? <span>started {b.started} · {b.pages_read}/{b.pages} pages ({Math.round((b.pages_read / b.pages) * 100)}%)</span>
              : <span>started {b.started}{len ? ` · ${len}` : ""}</span>
          )}
          {b.status === "Read" && (
            <><span>finished {b.finished}{len ? ` · ${len}` : ""}</span><Stars rating={b.rating} /></>
          )}
          {b.status === "Queued" && (
            <span>{b.queued ? `queued ${b.queued}` : "queued to read"}{len ? ` · ${len}` : ""}</span>
          )}
          {b.status === "Discovered" && (
            <span>{b.added ? `added ${b.added}` : "discovered"}{len ? ` · ${len}` : ""}</span>
          )}
          {b.status === "Shelved" && (
            <span>{b.shelved ? `shelved ${b.shelved}` : "shelved"}{len ? ` · ${len}` : ""}</span>
          )}
        </div>
      </article>
    </div>
  );
}

/* ===================== SHELL ===================== */
/* A flat schedule table of every tracked conference and its year-over-year
   editions, with links — a reference lens that complements the atlas/card
   view. Fuzzy-filter by name/organizer/topic/description, and toggle the sort:
   "by time" is a flat chronological run of every edition; "by name" groups a
   conference's editions together (newest first) under one row-spanning name.
   Shows an empty-state note when no conferences are tracked. */
function ConferenceTable({ items }) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("time");   // "time" (chronological) | "name"

  const confs = useMemo(
    () => items.filter((b) => b.type === "conference"), [items]);

  // one searchable blob per conference — name, organizer, recurrence, blurb,
  // topics, and every edition's year/dates/location — for the fuzzy filter.
  const visible = useMemo(() => {
    const q = query.trim();
    if (!q) return confs;
    return confs.filter((c) => {
      const hay = [c.title, c.author, c.recurrence, c.blurb,
        (c.topics || []).join(" "),
        (c.editions || []).map((e) => `${e.year} ${e.dates || ""} ${e.location || ""}`).join(" "),
      ].join(" ");
      return fuzzyScore(q, hay) >= 0;
    });
  }, [confs, query]);

  if (!confs.length) {
    return (
      <div style={{ fontFamily: "Georgia, serif", fontSize: 14, fontStyle: "italic", color: "var(--muted)", padding: 20 }}>
        No conferences tracked yet.
      </div>
    );
  }

  // sortable key for an edition: leading ISO date if present, else the year
  // (end-of-year so a date-TBD edition sorts after dated ones of the same year).
  const dateKey = (e) => {
    if (!e) return "9999-99-99";
    const m = (e.dates || "").match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : (e.year ? `${e.year}-99-99` : "9999-99-99");
  };
  const nameSorted = [...visible].sort((a, c) => (a.title || "").localeCompare(c.title || ""));
  const timeRows = visible
    .flatMap((c) => ((c.editions && c.editions.length) ? c.editions : [null]).map((e) => ({ c, e })))
    .sort((x, y) => dateKey(x.e).localeCompare(dateKey(y.e)));

  const edCount = confs.reduce((n, c) => n + (c.editions || []).length, 0);

  const th = {
    textAlign: "left", padding: "7px 10px", whiteSpace: "nowrap",
    fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.2,
    color: "var(--muted)", textTransform: "uppercase", borderBottom: "2px solid var(--ink)",
  };
  const td = {
    padding: "7px 10px", verticalAlign: "top", borderBottom: "1px solid var(--track)",
    fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--ink-2)",
  };
  const link = { color: "var(--link)", textDecoration: "none" };
  const ext = (url, label) => (
    <a href={url} target="_blank" rel="noopener noreferrer" style={link}>{label}</a>
  );
  const nameCell = (c, rowSpan) => (
    <td style={{ ...td, fontWeight: 700, minWidth: 190 }} rowSpan={rowSpan}>
      {c.url ? ext(c.url, <>{c.title} ↗</>) : c.title}
    </td>
  );
  const orgCell = (c, rowSpan) => (
    <td style={{ ...td, color: "var(--muted)" }} rowSpan={rowSpan}>
      {c.author || "—"}
      {c.recurrence && <div style={{ color: "var(--faint)", fontSize: 9.5, marginTop: 2 }}>{c.recurrence}</div>}
    </td>
  );
  const editionCells = (c, e) => (e ? (
    <>
      <td style={{ ...td, fontWeight: 700 }}>
        {e.url ? ext(e.url, <>{e.year} ↗</>) : (c.url ? ext(c.url, e.year) : e.year)}
      </td>
      <td style={td}>{e.dates || "TBD"}</td>
      <td style={td}>
        {e.location || "—"}
        {e.cfp && <div style={{ color: "var(--warn)", fontSize: 9.5, marginTop: 2 }}>CFP: {e.cfp}</div>}
      </td>
      <td style={td}>
        <span style={{
          color: "var(--on-fill)", background: EDITION_STATUS_COLOR[e.status] || "var(--muted)",
          fontSize: 8.5, letterSpacing: 0.8, padding: "2px 6px", textTransform: "uppercase",
          whiteSpace: "nowrap", display: "inline-block",
        }}>{e.status || "—"}</span>
      </td>
    </>
  ) : (
    <td style={{ ...td, color: "var(--faint)", fontStyle: "italic" }} colSpan={4}>
      no editions recorded yet
    </td>
  ));

  const sortBtn = (m, label) => (
    <button onClick={() => setMode(m)} style={{
      fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, letterSpacing: 1,
      padding: "5px 10px", cursor: "pointer",
      border: "1.5px solid " + (mode === m ? "var(--frame)" : "var(--rule)"),
      background: mode === m ? "var(--ink)" : "transparent", color: mode === m ? "var(--on-fill)" : "var(--muted)",
    }}>{label}</button>
  );

  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "baseline",
        borderBottom: "3px solid var(--ink)", paddingBottom: 6,
      }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: -0.5 }}>
          ◈ Conference Schedule
        </h2>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--muted)", letterSpacing: 1 }}>
          {visible.length === confs.length ? `${confs.length} tracked` : `${visible.length}/${confs.length} match`} · {edCount} editions
        </span>
      </div>

      {/* fuzzy filter + sort toggle */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "10px 0" }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter conferences — name, organizer, topic, description…"
          style={{
            flex: "1 1 260px", minWidth: 200, fontFamily: "Georgia, serif", fontSize: 13,
            padding: "7px 11px", border: "1.5px solid var(--frame)", background: "var(--surface-1)", color: "var(--ink)",
          }} />
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: "var(--muted)", letterSpacing: 1.5 }}>SORT</span>
          {sortBtn("time", "By time")}
          {sortBtn("name", "By name")}
        </div>
      </div>

      <div style={{ overflowX: "auto", border: "1px solid var(--frame)", background: "var(--surface-1)" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 660 }}>
          <thead>
            <tr>
              <th style={th}>Conference</th>
              <th style={th}>Organizer</th>
              <th style={th}>Year</th>
              <th style={th}>Dates</th>
              <th style={th}>Location</th>
              <th style={th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td style={{ ...td, color: "var(--faint)", fontStyle: "italic" }} colSpan={6}>
                No conferences match “{query}”.
              </td></tr>
            )}
            {mode === "time"
              ? timeRows.map(({ c, e }, i) => (
                  <tr key={c.id + "-" + (e ? e.year : "none") + "-" + i}>
                    {nameCell(c, 1)}
                    {orgCell(c, 1)}
                    {editionCells(c, e)}
                  </tr>
                ))
              : nameSorted.map((c) => {
                  const eds = (c.editions && c.editions.length) ? c.editions : [null];
                  return eds.map((e, i) => (
                    <tr key={c.id + "-" + (e ? e.year : "none")}>
                      {i === 0 && nameCell(c, eds.length)}
                      {i === 0 && orgCell(c, eds.length)}
                      {editionCells(c, e)}
                    </tr>
                  ));
                })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function LearningApp() {
  const { data, status } = useLearningData();
  const [statusFilter, setStatusFilter] = useState("All");
  const [topicFilter, setTopicFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [sortBy, setSortBy] = useState("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [hoverId, setHoverId] = useState(null);
  const [active, setActive] = useState(null);
  // in-page subtab: the radar + card library, or the conference schedule table.
  // Honours a #conferences hash so the view survives a reload / deep link.
  const [view, setView] = useState(
    () => (typeof window !== "undefined" && window.location.hash.replace("#", "") === "conferences") ? "conferences" : "radar"
  );
  const selectView = (id) => {
    setView(id);
    if (typeof history !== "undefined" && history.replaceState) {
      history.replaceState(null, "", "#" + id);
    }
  };

  // typing a query auto-switches to relevance sort, but only away from the
  // default (doesn't clobber a sort the user picked on purpose)
  const onSearchChange = (v) => {
    setSearchQuery(v);
    if (v.trim() && sortBy === "default") setSortBy("relevance");
  };

  // tolerate both the new {items} shape and any stale {books} file
  const allItems = useMemo(() => (data ? (data.items || data.books || []) : []), [data]);

  const filtered = useMemo(() => {
    return allItems.filter((b) =>
      (statusFilter === "All" || b.status === statusFilter) &&
      (topicFilter === "All" || (b.topics || []).includes(topicFilter)) &&
      (typeFilter === "All" || b.type === typeFilter)
    );
  }, [allItems, statusFilter, topicFilter, typeFilter]);

  // fuzzy-score against the search box; a query drops non-matches entirely
  const query = searchQuery.trim();
  const scored = useMemo(() => {
    const withScores = filtered.map((b) => ({ b, score: itemScore(query, b) }));
    return query ? withScores.filter((x) => x.score >= 0) : withScores;
  }, [filtered, query]);

  // item list after search, used for both the radar plot and the card list
  const searched = useMemo(() => scored.map((x) => x.b), [scored]);

  const sorted = useMemo(() => {
    const arr = [...scored];
    // default sort buckets: active/inbox items first (Discovered, Queued,
    // Reading), then Read, then Shelved last — parked out of the way, still
    // reachable via filter or the "By status" sort.
    const rank = { Discovered: 0, Queued: 0, Reading: 0, Read: 1, Shelved: 2 };
    const statusIdx = { Discovered: 0, Queued: 1, Reading: 2, Read: 3, Shelved: 4 };
    switch (sortBy) {
      case "relevance":
        return arr.sort((a, b) => query ? b.score - a.score : touchedDate(b.b).localeCompare(touchedDate(a.b))).map((x) => x.b);
      case "title": return arr.sort((a, b) => a.b.title.localeCompare(b.b.title)).map((x) => x.b);
      case "status": return arr.sort((a, b) => statusIdx[a.b.status] - statusIdx[b.b.status] || a.b.title.localeCompare(b.b.title)).map((x) => x.b);
      case "recent": return arr.sort((a, b) => touchedDate(b.b).localeCompare(touchedDate(a.b))).map((x) => x.b);
      default:
        return arr.sort((a, b) => {
          const ra = rank[a.b.status], rb = rank[b.b.status];
          return ra !== rb ? ra - rb : touchedDate(b.b).localeCompare(touchedDate(a.b));
        }).map((x) => x.b);
    }
  }, [scored, sortBy, query]);

  if (!data) {
    return (
      <div style={{
        minHeight: "100vh", background: "var(--page)", color: "var(--muted)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "monospace", fontSize: 13,
      }}>loading learning library…</div>
    );
  }

  const counts = { Discovered: 0, Queued: 0, Reading: 0, Read: 0, Shelved: 0 };
  allItems.forEach((b) => { if (counts[b.status] !== undefined) counts[b.status]++; });
  const typeCounts = { book: 0, article: 0, video: 0, certification: 0, conference: 0 };
  allItems.forEach((b) => { if (typeCounts[b.type] !== undefined) typeCounts[b.type]++; });

  return (
    <div style={{ minHeight: "100vh", background: "#000" }}>
      {/* primary bucket nav — shared across every page; LEARNING active here */}
      <div style={{
        display: "flex", gap: 0, background: "#1a1a1a", padding: "10px 14px",
        fontFamily: "'IBM Plex Mono', ui-monospace, monospace", alignItems: "center",
        flexWrap: "wrap",
      }}>
        <span style={{ color: "#fff", fontWeight: 600, letterSpacing: 3, fontSize: 13,
          marginRight: 16, paddingRight: 16, borderRight: "1px solid #333" }}>TECH RADAR</span>
        <a href="index.html#atlas" style={{
          background: "transparent", color: "#999", border: "1px solid #444",
          textDecoration: "none", padding: "6px 14px", marginRight: 8,
          fontSize: 11, letterSpacing: 1,
        }}>TECHNOLOGY</a>
        <span style={{
          background: "#fff", color: "#000", border: "1px solid #fff",
          padding: "6px 14px", marginRight: 8, fontSize: 11, letterSpacing: 1,
        }}>LEARNING</span>
        <a href="projects.html" style={{
          background: "transparent", color: "#999", border: "1px solid #444",
          textDecoration: "none", padding: "6px 14px", marginRight: 8,
          fontSize: 11, letterSpacing: 1,
        }}>PROJECTS</a>
        <a href="people.html" style={{
          background: "transparent", color: "#999", border: "1px solid #444",
          textDecoration: "none", padding: "6px 14px", marginRight: 8,
          fontSize: 11, letterSpacing: 1,
        }}>PEOPLE</a>
        <a href="discover.html" style={{
          background: "transparent", color: "#999", border: "1px solid #444",
          textDecoration: "none", padding: "6px 14px", marginRight: 8,
          fontSize: 11, letterSpacing: 1,
        }}>DISCOVER</a>
        <span style={{
          marginLeft: "auto", fontSize: 10, letterSpacing: 1,
          color: status === "live" ? "#4ade80" : "#fbbf24",
        }}>
          {status === "live" ? "● learning.json loaded" : "● sample data (learning.json not found)"}
        </span>
        <ThemeToggle />
      </div>

      {/* ---- Learning subnav: Radar (library) / Conferences (schedule table) ---- */}
      <div style={{
        display: "flex", gap: 0, background: "#141413", padding: "8px 14px",
        fontFamily: "'IBM Plex Mono', ui-monospace, monospace", alignItems: "center",
        flexWrap: "wrap", borderTop: "1px solid #000",
      }}>
        <span style={{ color: "#777", fontSize: 11, letterSpacing: 1, marginRight: 14 }}>VIEW:</span>
        {[
          { id: "radar", label: "RADAR" },
          { id: "conferences", label: "CONFERENCES" },
        ].map((m) => (
          <button key={m.id} onClick={() => selectView(m.id)} style={{
            background: view === m.id ? "#d8d6cc" : "transparent",
            color: view === m.id ? "#000" : "#999",
            border: "1px solid " + (view === m.id ? "#d8d6cc" : "#3a3a3a"),
            padding: "5px 13px", marginRight: 8, fontSize: 11, letterSpacing: 1,
            cursor: "pointer", fontFamily: "inherit",
          }}>{m.label}</button>
        ))}
      </div>

      <div style={{
        fontFamily: "Georgia, 'Times New Roman', serif",
        background: "var(--page)", color: "var(--ink)", minHeight: "100%", padding: "30px 34px 60px",
      }}>
        {/* masthead */}
        <div style={{ borderBottom: "3px solid var(--ink)", paddingBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 44, fontWeight: 800, letterSpacing: -1, lineHeight: 1 }}>
              The Learning Library
            </h1>
            <span style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
              color: "var(--muted)", letterSpacing: 1, textAlign: "right",
            }}>
              BOOKS · ARTICLES · VIDEOS · CERTIFICATIONS · CONFERENCES — ATLAS VIEW<br />
              {data.generated}
            </span>
          </div>
        </div>

        {view === "conferences" ? (
          <div style={{ marginTop: 18 }}>
            <ConferenceTable items={allItems} />
          </div>
        ) : (<>
        {/* fuzzy search */}
        <div style={{ margin: "14px 0 4px" }}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search — try a typo, a partial word, a topic, an author, or a source…"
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
            Fuzzy match across title, author, source, blurb and topics — finds partial or misspelled terms too.
          </div>
        </div>

        {/* summary stat strip */}
        <div style={{
          display: "flex", gap: 28, margin: "12px 0 16px",
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: "var(--muted)", letterSpacing: 1,
          flexWrap: "wrap",
        }}>
          <Stat label="TOTAL ITEMS" value={allItems.length} />
          <Stat label="BOOKS" value={typeCounts.book} />
          <Stat label="ARTICLES" value={typeCounts.article} />
          <Stat label="VIDEOS" value={typeCounts.video} />
          <Stat label="CERTIFICATIONS" value={typeCounts.certification} />
          <Stat label="CONFERENCES" value={typeCounts.conference} />
          <Stat label="DISCOVERED" value={counts.Discovered} color={STATUS_COLOR.Discovered} />
          <Stat label="QUEUED" value={counts.Queued} color={STATUS_COLOR.Queued} />
          <Stat label="IN PROGRESS" value={counts.Reading} color={STATUS_COLOR.Reading} />
          <Stat label="DONE" value={counts.Read} color={STATUS_COLOR.Read} />
          <Stat label="SHELVED" value={counts.Shelved} color={STATUS_COLOR.Shelved} />
          <Stat label="SHOWN" value={sorted.length} />
        </div>

        {/* filters + sort */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 4 }}>
            <Pill label="ALL TYPES" active={typeFilter === "All"} onClick={() => setTypeFilter("All")} />
            {TYPES.map((t) => (
              <Pill key={t} label={TYPE_LABEL[t].toUpperCase()} active={typeFilter === t}
                onClick={() => setTypeFilter(typeFilter === t ? "All" : t)} />
            ))}
          </div>
          <div style={{ marginBottom: 4 }}>
            <Pill label="ALL STATUS" active={statusFilter === "All"} onClick={() => setStatusFilter("All")} />
            {STATUS_ORDER.map((key) => (
              <Pill key={key} label={STATUS_LABEL[key].toUpperCase()} active={statusFilter === key}
                onClick={() => setStatusFilter(statusFilter === key ? "All" : key)} color={STATUS_COLOR[key]} />
            ))}
          </div>
          <div style={{ marginBottom: 4 }}>
            <Pill label="ALL TOPICS" active={topicFilter === "All"} onClick={() => setTopicFilter("All")} />
            {TOPICS.map((t) => (
              <Pill key={t} label={t.toUpperCase()} active={topicFilter === t}
                onClick={() => setTopicFilter(topicFilter === t ? "All" : t)} />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, color: "var(--muted)", letterSpacing: 1.5 }}>SORT</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 11,
              background: "var(--surface-1)", border: "1.5px solid var(--frame)", color: "var(--ink)",
              padding: "5px 28px 5px 10px", cursor: "pointer", appearance: "none", borderRadius: 0,
            }}>
              <option value="default">Active first (discovered, queued, reading), then recent</option>
              <option value="relevance">Search relevance</option>
              <option value="status">By status</option>
              <option value="title">Title (A → Z)</option>
              <option value="recent">Most recently touched</option>
            </select>
          </div>
        </div>

        {/* main split — radar (sticky, snapshot of everything) + scrollable list */}
        <div style={{ display: "flex", gap: 22, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{
            background: "var(--surface-1)", border: "1px solid var(--frame)",
            boxShadow: "5px 5px 0 var(--frame)", padding: 12,
            flex: "0 0 auto", position: "sticky", top: 12, alignSelf: "flex-start",
          }}>
            <RadarPlot items={searched} statusFilter={statusFilter} setStatusFilter={setStatusFilter}
              topicFilter={topicFilter} setTopicFilter={setTopicFilter}
              hoverId={hoverId} setHoverId={setHoverId} onSelect={setActive} />
            <div style={{
              fontSize: 10, color: "var(--muted)", letterSpacing: 0.5, textAlign: "center",
              marginTop: 8, maxWidth: 470, fontFamily: "'IBM Plex Mono', monospace",
            }}>click a ring or topic label to filter · hover a dot to spotlight its card</div>
          </div>

          <div style={{ flex: "1 1 460px", minWidth: 300 }}>
            {sorted.length === 0 ? (
              <div style={{ fontFamily: "Georgia, serif", fontSize: 14, fontStyle: "italic", color: "var(--muted)", padding: 20 }}>
                No items match the current filters.
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 14 }}>
                {sorted.map((b) => (
                  <ItemCard key={b.id} b={b} hoverId={hoverId} setHoverId={setHoverId} onSelect={setActive} />
                ))}
              </div>
            )}
          </div>
        </div>

        <footer style={{
          marginTop: 32, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10,
          color: "var(--muted)", letterSpacing: 0.5, textAlign: "center",
        }}>click any item — dot or card — to open its full entry</footer>
        </>)}
      </div>

      <DetailModal item={active} onClose={() => setActive(null)} />
    </div>
  );
}

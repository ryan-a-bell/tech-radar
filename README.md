# Tech Radar

A self-hosted technology radar that automatically discovers emerging technologies from GitHub Trending, Reddit, and RSS feeds, then lets you curate them through a CLI and view the results as an interactive static dashboard.

Alongside the radar sit a handful of companion pages that share its data and
topic vocabulary: a **Learning Library** (books, articles, videos,
certifications, conferences), **Projects**, **People**, a **Tool Similarity**
explorer, and a **Discover** page that matches a free-text idea against all of
them at once.

---

## How it works

```
GitHub Trending ──┐
Reddit            ├──► runner.py ──► content/tech/ ──► data/radar.json ──► dashboard
RSS Feeds         ┘                       ▲
                                    radar.py (human curation)
```

1. **Discovery** — `runner.py` runs all scrapers, deduplicates across sources using canonical GitHub URLs, and writes one Markdown file (YAML frontmatter + a free-text description body) per technology into `content/tech/`.
2. **Curation** — `radar.py` lets you triage the inbox (`Discovered` ring), promote items to `Assess`, `Trial`, or `Adopted`, archive dead tech, assign topics, and fix metadata. Every change rebuilds `data/radar.json` automatically.
3. **Deploy** — `build_site.py` assembles a self-contained `site/` folder. A GitHub Action (`.github/workflows/deploy.yml`) runs discovery daily and publishes `site/` to GitHub Pages automatically; you can also serve it locally or host it anywhere static.

---

## Prerequisites

- Python 3.8+ (no third-party packages — stdlib only)
- A modern browser (for the dashboard)
- No Node.js, no npm, no build step

---

## Quick start

```bash
# 1. Run discovery (writes to content/tech/, builds data/radar.json)
python runner.py

# 2. See what was found
python radar.py list --ring Discovered

# 3. Promote something you like
python radar.py promote "Bun" Trial

# 4. Build the static site
python build_site.py

# 5. Preview in browser
cd site && python -m http.server 8000
# open http://localhost:8000
```

---

## Scripts

### `runner.py` — Discovery

```bash
python runner.py              # run all scrapers, then build radar.json
python runner.py --build      # only rebuild radar.json from existing items (no scraping)
python runner.py --dry-run    # discover and print, write nothing
```

The runner never touches items a human has already classified. Re-discovered technologies get their `last_seen` refreshed and their star count updated, but their ring and other curated fields are left alone.

### `radar.py` — Curation

```bash
python radar.py list                          # all items, grouped by ring
python radar.py list --ring Discovered        # the review inbox

python radar.py show <id-or-name>             # full JSON for one item
python radar.py find <text>                   # search name + description

python radar.py list --topic Agents           # items tagged with a topic
python radar.py list --ring Archived --older-than 90   # stale archives
python radar.py promote <id-or-name> Trial    # move to a ring
python radar.py demote <id-or-name>           # send back to Discovered
python radar.py set <id-or-name> quadrant Platforms
python radar.py set <id-or-name> company "Anthropic"
python radar.py set <id-or-name> topics "AI,Agents"   # curated topics
python radar.py set <id-or-name> description "..."    # also: momentum
python radar.py archive <id-or-name>          # move to Archived (dated)

python radar.py add "<Name>" --url <url> --quadrant Tools \
    --description "..." --company "..."       # manual add (discovered_by: manual)
python radar.py stale                         # inbox items not seen in 30+ days
python radar.py stale --days 60 --archive     # …and archive them after confirming
```

Items can be referenced by exact id (`github:oven-sh/bun`), exact name (`Bun`), or a unique partial name (`uv`); an ambiguous partial is rejected with the list of matches.

`add` writes a new file under `content/tech/manual/` (or under the `--source`
label you give) — open the item's real docs or repo and write a genuine
one-to-two-sentence description rather than pasting a tagline.

> **Don't commit the regenerated JSON.** `radar.py` rewrites `data/radar.json`
> after every command as a side effect, but `data/radar.json`,
> `data/learning.json`, `data/projects.json`, and `data/people.json` are build
> artifacts that `build_site.py` regenerates at deploy time. Commit only the
> per-item source files under `content/` (e.g. `git add content/tech/`, or
> `git checkout data/radar.json` before committing). The daily discovery Action
> commits a fresh `radar.json` on its own schedule.

### `build_site.py` — Deploy

```bash
python build_site.py    # produces ./site/ ready for static hosting
```

Rebuilds `radar.json`, `learning.json`, `projects.json`, and `people.json` from
their `content/` sources, then copies every page (`index.html`,
`learning.html`, `similarity.html`, `projects.html`, `people.html`,
`discover.html`) plus their data into `site/`. Optional similarity matrices
(`data/*similarity.json`) and project artifacts are shipped when present.
Strips the `export default` from `dashboard.jsx` / `learning.jsx` so they run
under the CDN/Babel setup without a build step, and copies `config.js` (which
ships as `window.RADAR_EDIT = false`), keeping the deployed dashboard read-only.

### `edit_server.py` — Curate in the browser

```bash
python edit_server.py          # http://localhost:8001/
python edit_server.py 8080     # custom port
```

Serves the **same** `index.html` + `dashboard.jsx` as the public site, but
answers `GET /config.js` with `window.RADAR_EDIT = true`. That single flag
unlocks a ring editor in the detail panels; clicking a ring POSTs to
`/api/promote`, writes the change to `content/tech/*.md`, and rebuilds
`radar.json` immediately — the same effect as `radar.py promote`, just visual.

There is one dashboard, not two. Edit affordances are gated behind the runtime
flag, so the deployed GitHub Pages build can't be edited — the flag is `false`
there and there is no backend to accept a write. Editing exists only on your
machine, only while `edit_server.py` is running.

---

## Tests

A stdlib `unittest` suite covers the pure logic: `radar_core.py`
(canonical-URL dedup, star-trend, topic normalization, id/path mapping),
`learning_core.py` (schema, Markdown parse/serialize, conference editions),
the Calibre sync, and the Projects and People builders. No third-party
packages, nothing touches disk.

```bash
python -m unittest discover -s tests       # run everything
python -m unittest tests.test_radar_core   # one module
```

Modules: `test_radar_core`, `test_learning_core`, `test_calibre_sync`,
`test_projects`, `test_people`.

CI runs these before discovery or deploy, so a regression in the core can't
ship to the published radar.

---

## Data model

### Rings

| Ring | Meaning |
|------|---------|
| `Discovered` | Found by a scraper; not yet reviewed — the inbox |
| `Assess` | Worth a closer look or experiment |
| `Trial` | Actively using on real work |
| `Adopted` | Recommended default |
| `Archived` | Retired / dead / irrelevant — kept (dated via `archived_at`) so it won't re-surface |

Only a human moves items out of `Discovered`. Scrapers never classify.
Archiving stamps `archived_at`, so the graveyard can be filtered by age
(`list --ring Archived --older-than <days>`).

### Quadrants

`Techniques` · `Tools` · `Platforms` · `Languages`

### Topics

A curated, controlled vocabulary assigned per item, separate from the
free-form `tags` scrapers emit. Currently: `AI` · `ML` · `Agents` · `Skills` ·
`Prompts` · `Trading` · `Quant` · `RAG` · `Data Feeds` · `OCR` · `Sales` ·
`STT` · `Tokenomics` · `Music` · `CNC` · `3D Printing` · `Wearables` · `Lego`.
`TOPICS` in `radar_core.py` is the source of truth — extend it there. Filter by topic in the dashboard or with `list --topic <name>`.
The same vocabulary is reused by the Learning Library below, so a book,
article, video, and a technology can share a topic tag.

### Item schema

Each technology is stored as `content/tech/<source>/<slug>.md`: YAML
frontmatter for the fields below, with the `description` as the Markdown body.
`runner.py --build` and every `radar.py` command aggregate them into `data/radar.json`, where an item looks
like:

```json
{
  "id": "github:oven-sh/bun",
  "name": "Bun",
  "description": "Incredibly fast JavaScript runtime",
  "quadrant": "Tools",
  "ring": "Trial",
  "source": "GitHub",
  "discovered_by": "scraper",
  "url": "https://github.com/oven-sh/bun",
  "canonical_url": "github.com/oven-sh/bun",
  "also_seen": [
    { "source": "Reddit", "url": "https://...", "seen": "2026-05-23" }
  ],
  "company": "Oven",
  "stars": 78900,
  "momentum": 72,
  "tags": ["runtime"],
  "topics": ["Skills"],
  "archived_at": null,
  "first_seen": "2026-05-21",
  "last_seen": "2026-05-23",
  "stars_history": { "2026-05-21": 78900, "2026-05-23": 78950 },
  "trend": "up",
  "trend_delta": 50
}
```

`trend` and `trend_delta` are computed by `runner.py` at build time from `stars_history` — they are not stored in the per-item files. `discovered_by` is `scraper` or `manual` (set by `radar.py add`); `tags` are free-form scraper output, `topics` are curated from the `TOPICS` vocabulary; `archived_at` is stamped by `archive`.

---

## Learning Library

A companion page (`web/learning.html` + `web/learning.jsx`) for tracking
learning content — **books, articles, videos, certifications, and
conferences** — alongside the technologies they relate to. Hand-curated in Markdown under
`content/learning/` (one file per item, like `content/people/` and `content/projects/`), which
`build_learning.py` aggregates into `data/learning.json`. Manage it with
`learning.py` (the `learning-manage` skill):

```bash
python learning.py list --status Reading    # what's in progress (also --type, --topic)
python learning.py show <id-or-title>       # full detail for one item
python learning.py find <text>              # search title / author / blurb
python learning.py status <id-or-title> Read
python learning.py rate <id-or-title> 5
python learning.py set <id-or-title> pages_read 120
python learning.py shelve <id-or-title> --note "after the exam"
python learning.py add "<Title>" --type book --author "..." --topics "ML,AI" \
    --blurb "..."                           # also --url --source --year --pages
                                            # --minutes --duration --price --recurrence
python learning.py edition <conference> --year 2027 --dates "2027-06-12..06-17" \
    --location "..." --status Announced --cfp "..."   # record a conference year
```

The CLI writes the `content/learning/*.md` source **and** refreshes
`data/learning.json` in one step, so a CLI edit publishes immediately. Prefer
to hand-edit a `content/learning/<id>.md`? Run `python build_learning.py` to republish.
Read-only in the browser, same as the deployed dashboard. See
`content/learning/README.md` for the file format.

### Syncing books from Calibre

`calibre_sync.py` pulls a [Calibre](https://calibre-ebook.com/) library through
the official `calibredb` CLI and writes/updates one `content/learning/<id>.md` **book**
file per title, then refreshes `data/learning.json` — the same source-of-truth
write the `learning.py` CLI does:

```bash
python calibre_sync.py                     # default local library
python calibre_sync.py --library /path/lib # a specific library folder
python calibre_sync.py --library http://host:8080/#Lib   # a Content Server
python calibre_sync.py --dry-run           # pull + report, write nothing
```

Calibre owns the *facts* (title, author, year, rating, `pages`, blurb,
tags→topics, date added). *Reading state* (`status`, `pages_read`, and the
`started`/`finished`/`queued`/`shelved` date stamps) comes from Calibre custom
columns (`#status`, `#pages_read`, `#started`, `#finished`) when they exist, and
is otherwise **preserved from the existing `content/learning/<id>.md`** — so curated
status and blurbs are never clobbered. New library books are added as
`Discovered`; existing `book` items not found in the library are left untouched
and reported (non-book items — articles, videos, certifications — are never
touched). `notebooks/calibre_sync.ipynb` drives the same flow from Jupyter,
running the Calibre pull asynchronously (it awaits the `calibredb` subprocess)
and decoupled from the build.

### Status

| Status | Meaning |
|--------|---------|
| `Discovered` | On the list, not started |
| `Queued` | Decided to pursue it, hasn't started — tracks `queued` date |
| `Reading` | In progress — books track `pages_read` |
| `Read` | Finished — tracks `rating` (1–5) |
| `Shelved` | Deliberate "not now" set-aside — tracks `shelved` date and optional `shelved_note` |

Status is content-neutral: for an article, video, or certification,
`Reading`/`Read` simply mean "in progress" / "done" (shown in the UI as
*In Progress* / *Done*).

### Item schema

Every item carries a `type` (`book` · `article` · `video` ·
`certification` · `conference`) plus the shared fields below. Type-specific
"length" fields differ: books use `pages`/`pages_read`, articles use `minutes`
(read time), videos use `duration`, certifications use `price` (exam
fee), and conferences carry an `editions` list. Articles, videos,
certifications, and conferences also carry a `url` and a `source`
(publication / channel for articles and videos, exam code for
certifications); certifications use `author` for the issuing organization and
conferences for the organizer.

A **conference** recurs, so its single file tracks the series and one `editions`
entry per year (`year | dates | location | status | cfp | url`) plus a
`recurrence` cadence. Each year is recorded with `python learning.py edition`,
and the `conference-track` skill refreshes those editions from the conferences'
websites. See `content/learning/README.md` for the edition line format and edition
status vocabulary.

```json
{
  "id": "ddia",
  "type": "book",
  "title": "Designing Data-Intensive Applications",
  "author": "Martin Kleppmann",
  "year": 2017,
  "status": "Read",
  "topics": ["Data Feeds", "Skills"],
  "pages": 616,
  "pages_read": null,
  "rating": 5,
  "added": null,
  "started": null,
  "finished": "2026-03-02",
  "blurb": "..."
}
```

```json
{
  "id": "attention-is-all-you-need",
  "type": "article",
  "title": "Attention Is All You Need",
  "author": "Vaswani et al.",
  "source": "arXiv",
  "url": "https://arxiv.org/abs/1706.03762",
  "year": 2017,
  "status": "Read",
  "topics": ["ML", "AI"],
  "minutes": 40,
  "rating": 5,
  "finished": "2025-08-11",
  "blurb": "..."
}
```

```json
{
  "id": "databricks-genai-engineer-associate",
  "type": "certification",
  "title": "Databricks Certified Generative AI Engineer Associate",
  "author": "Databricks",
  "source": null,
  "url": "https://www.databricks.com/learn/certification/genai-engineer-associate",
  "price": "$200",
  "year": null,
  "status": "Queued",
  "topics": ["AI", "RAG", "Skills"],
  "rating": null,
  "added": "2026-08-03",
  "queued": "2026-08-03",
  "blurb": "..."
}
```

```json
{
  "id": "reliability-and-maintainability-symposium",
  "type": "conference",
  "title": "Reliability and Maintainability Symposium",
  "author": "IEEE, ASQ, SAE et al.",
  "source": null,
  "url": "https://rams.org/",
  "recurrence": "annual",
  "year": null,
  "status": "Queued",
  "topics": ["Skills"],
  "editions": [
    { "year": 2027, "dates": null, "location": "St. Petersburg, FL", "status": "Announced", "cfp": "draft papers 2026-07-31", "url": null },
    { "year": 2026, "dates": "2026-01-19..01-22", "location": "Miramar Beach, FL", "status": "Announced", "cfp": null, "url": null }
  ],
  "rating": null,
  "queued": "2026-08-07",
  "blurb": "..."
}
```

`topics` draws from the same `TOPICS` vocabulary as the tech radar (see
above). The page (an "Atlas" view, like the dashboard's) shows a radar plot —
rings for status, sectors for topic — pinned beside a scrollable card list
filterable by type, so a book, an article, and a technology tagged e.g. `RAG`
are easy to spot together.

---

## Projects

A companion page (`web/projects.html`) that maps **personal projects** to the
technology radar — a hybrid of two ideas:

- **Declared stack (what you ARE using)** — each project is one Markdown file in
  `content/projects/`, with a `stack:` list in its front-matter referencing tools by
  radar id (`manual:cursor`) or name (`Cursor`). `build_projects.py` resolves
  these against the radar and writes `data/projects.json`.
- **Recommended tools (what MIGHT be useful)** — cosine similarity between the
  project's prose and every tool's description surfaces tools *not* already in
  the stack. For an `Idea` with no stack, this **is** the suggested tech stack,
  inferred purely from the description.

The page has three views (top-left switch):

- **Projects** — a filterable list (by status and topic, with sort) beside a
  detail panel. The panel has a **Show** toggle:
  - **Recommended tools** — with a **Rank by** switch: **Semantic** (description
    similarity) or **Peers** (tools that *structurally similar projects actually
    use* — collaborative filtering over the neighbours' declared stacks, so it
    catches tools your prose never mentions).
  - **Similar projects** — project→project neighbours, **Rank by** **Semantic**
    (cosine on the descriptions — spots kinship across different topic areas,
    e.g. a trading time-series project and a sensor-telemetry project that share
    the same temporal machinery) or **Topics** (Jaccard overlap of the tags).
- **Map** — a constellation: a force-directed graph over project↔project
  similarity, nodes colored by status and sized by stack, so clusters of related
  projects show at a glance.
- **Tools** — the reverse index: every declared tool and the projects that
  depend on it, so a tool used across several projects reads as load-bearing.

Projects live in their own directory, separate from the scraped technology
JSON under `data/` — hand-written prose, not discovery output. See
`content/projects/README.md` for the full file format.

### Project schema (Markdown front-matter)

```markdown
---
id: options-vol-surface
name: Options Vol-Surface Lab
status: Idea                       # Idea | Active | Paused | Shipped | Archived
topics: [Quant, Trading, Data Feeds]
stack: [manual:financepy, QuantPy] # tools in use — radar id or name
repo: https://github.com/you/vol-surface
---

Prose body — what the project does. This is the text the recommender embeds,
and its first paragraph becomes the card blurb.
```

`topics` draws from the same `TOPICS` vocabulary as the tech radar and Learning
Library, so a project, a book, and a technology can share a topic tag.

### Recommender quality

Both the tool recommendations and the semantic "Similar projects" ranking work
out of the box using **in-browser TF-IDF** — no build step, no dependencies.
Running `build_similarity.py` upgrades them to semantic embeddings: it embeds
projects and tools in one space and writes `data/project_similarity.json` —
project→tool scores *and* a project→project matrix (the same optional quality
path as the Tool Similarity page's `data/similarity.json`). When that file is
present the PROJECTS tab prefers it; otherwise it falls back to TF-IDF.

```bash
python build_projects.py     # content/projects/*.md -> data/projects.json
python build_similarity.py   # optional — semantic project→tool recommendations
python build_site.py         # build_site also refreshes projects.json
```

---

## People

A companion page (`web/people.html`) that maps **people and their skills** onto
the technology radar and the Projects board — the Projects page with the noun
swapped. Each person is one Markdown file in `content/people/`, with a `skills:` list in
its front-matter referencing tools by radar id (`manual:gs-quant`) or name
(`gs-quant`). `build_people.py` resolves these against the radar and writes
`data/people.json`.

The framing is **hybrid**: a person carries both what they can do *today*
(`skills`) and what they want to grow *into* (`interests`). That drives three
cross-links, all computed in the browser with the same TF-IDF recommender the
Projects page uses:

- **Recommend tech** — tools a person should check out. Semantic match of their
  bio + interests against tool descriptions (growth `interests` bias it toward
  new ground), or **Peers** — tools that *people with similar skills* already
  know but they don't yet.
- **Matching projects** — staffing. **Semantic** (bio ↔ project prose) or
  **Skills** (overlap with a project's declared stack). Reads
  `data/projects.json`; degrades gracefully if it's absent.
- **Similar people** — **Semantic** (bio) or **Skills** (skill-set Jaccard) —
  who to ask about X.

The page has three views (top-left switch):

- **People** — a filterable list (by role and topic/interest, with sort) beside
  a detail panel with the **Show** toggle above.
- **Map** — a constellation: a force-directed graph over person↔person skill
  similarity, nodes coloured by role and sized by skill count.
- **Skills** — the reverse index / **bus factor**: every skill and who holds it.
  A skill only one person has is a single point of failure (flagged amber).

A skill entry that resolves against the radar becomes a linked, quadrant-coloured
skill (and feeds the peer ranking, staffing overlap, and bus-factor view);
entries that don't (`Python`, `options pricing`) are kept as free-form skill
tags — expected and normal, not an error.

### Person schema (Markdown front-matter)

```markdown
---
id: ryan-bell
name: Ryan Bell
role: Quant Developer              # free-form job title
topics: [Quant, Trading]           # current focus — from the TOPICS vocabulary
interests: [Agents, ML]            # growth areas — also from TOPICS
skills: [gs-quant, Python, options pricing]   # radar ids/names + free-form
---

Prose bio — what the person works on. This is the text the recommender embeds.
```

`topics` and `interests` draw from the same `TOPICS` vocabulary as the tech
radar, Learning Library, and Projects, so a person, a project, a book, and a
technology can all share a topic tag. See `content/people/README.md` for the full
format.

```bash
python build_people.py       # content/people/*.md -> data/people.json
python build_similarity.py   # optional — semantic person→tool/project/person matrices
python build_site.py         # build_site also refreshes people.json
```

Like the Projects page, all three cross-links work out of the box on in-browser
TF-IDF. Running `build_similarity.py` upgrades them: it embeds people, tools,
and projects in one space and writes `data/people_similarity.json`
(person→tool, person→project, and person→person scores). When that file is
present the PEOPLE tab prefers it — toggle **Semantic src** in the controls to
compare against the TF-IDF fallback — otherwise it falls back automatically.

---

## Tool Similarity

`web/similarity.html` builds a tool↔tool similarity matrix over every
non-archived radar item so you can see which tools compete in the same space.
It offers four views — force-directed graph, heatmap, per-tool nearest
neighbours, and a 2-D (classical MDS) scatter — with the shared terms behind
each link shown as the "why".

Out of the box it uses in-browser TF-IDF (lexical). Running
`build_similarity.py` writes `data/similarity.json`, a semantic-embedding
matrix the page prefers when present, catching competitors that describe
themselves in different words. `build_similarity.py` picks the best backend
installed — `sentence-transformers` → `model2vec` → scikit-learn TF-IDF →
pure-Python TF-IDF — so it always runs, and it also writes the
`project_similarity.json` / `people_similarity.json` companions described above.

```bash
python build_similarity.py   # optional quality upgrade for Similarity, Projects, People
```

---

## Discover (prototype)

`web/discover.html` answers "paste a description of what you're building, find
what's most similar." It vectorises the text into one shared TF-IDF space over
five corpora — **Technology**, **Projects**, **People**, **Learning**, and the
**Risks, issues & opportunities** (RIO) register rows from every project — and
re-ranks live on each keystroke. Three views:

- **Columns** — the top match per category as a hero card.
- **Radar** — your idea at the centre, matches as blips (sector = category,
  distance = match strength), plus an auto-assembled "build kit".
- **Map** — a cross-category knowledge graph of item↔item similarity. Click a
  node to inspect and expand its neighbours, hover an edge for its score and
  shared terms, and filter by radar ring / learning status (the *Everything*
  scope hides the Discovered inbox by default).

The view, the description, and every map setting live in the URL hash, so links
are shareable and back/forward walks an exploration. The page reads the live
`data/*.json` when served next to it and falls back to an inline seed
otherwise.

---

## Claude skills

Three Claude Code skills (in `.claude/commands/`, mirrored for other agents in
`.agents/skills/`) wrap the CLIs. Route by what the item *is*:

| Skill | For | Drives |
|---|---|---|
| `radar-manage` | Technologies — tools, libraries, platforms, languages, techniques; rings, quadrants, triaging the inbox | `radar.py` → `content/tech/**` |
| `learning-manage` | Learning material — books, articles, videos, courses, certifications, conferences; status, ratings, shelving | `learning.py` → `content/learning/**` |
| `conference-track` | Refreshing recurring conferences (INCOSE IS, RAMS, …) with newly announced editions, dates, locations, CFP deadlines | `learning.py edition` + the conferences' websites |

A certification about a platform belongs in the Learning Library; the platform
itself belongs on the radar. `CLAUDE.md` holds the full routing rules and repo
conventions.

---

## Deployment

The normal path is automatic. `.github/workflows/deploy.yml`:

1. runs the unit tests (a failure stops everything),
2. on the daily schedule (06:00 UTC) or a manual dispatch, runs `runner.py` and
   commits any new discoveries in `content/tech/` + `data/` back to `main`,
3. runs `build_site.py` and publishes `site/` to the `gh-pages` branch.

It also redeploys (without scraping) on every push to `main` that touches
`web/`, `content/`, `data/`, `build_*.py`, or the workflow. One-time setup:
repo **Settings → Pages → Deploy from a branch → `gh-pages` / root**.

Other targets:

| Target | Command |
|--------|---------|
| Local preview | `python build_site.py && cd site && python -m http.server 8000` |
| Local editing | `python edit_server.py` (see above) |
| Any static host (e.g. Netlify) | Upload the `site/` folder |

`docs/routine-discovery.md` and `docs/routine-llm-discovery.md` describe
optional Claude Routines: one runs the discovery pipeline on managed cloud
infrastructure, the other uses web browsing to find emerging technologies the
rule-based scrapers miss.

---

## Project layout

```
tech-radar/
├── runner.py           # discovery orchestrator — runs scrapers daily
├── radar.py            # curation CLI — human triage and ring management
├── radar_core.py       # shared library — item schema, dedup, persistence
├── build_site.py       # static site assembler — bundles web/ → site/
├── build_projects.py   # content/projects/*.md → data/projects.json (declared stacks)
├── build_people.py     # content/people/*.md → data/people.json (skills + interests)
├── build_learning.py   # content/learning/*.md → data/learning.json (books/articles/videos/certs)
├── learning.py         # Learning Library CLI — writes content/learning/*.md + rebuilds the JSON
├── learning_core.py    # shared library — item schema, Markdown parse/serialize
├── calibre_sync.py     # Calibre (calibredb) → content/learning/*.md book files
├── build_similarity.py # optional — precompute semantic similarity matrices
├── edit_server.py      # local server — serves web/ with editing turned on
├── migrate_items_to_md.py  # one-time migration: content/tech/**/*.json → *.md (done)
├── requirements.txt    # empty by design — stdlib only (notes the CDN front-end deps)
├── scrapers/           # discovery sources — one module per source
│   ├── base.py         # Scraper base class (the discover() contract)
│   ├── github_trending.py
│   ├── reddit.py
│   └── rss_feeds.py    # registered; discover() is still a stub
├── web/                # the browser frontend (served as-is, no build step)
│   ├── index.html      # HTML shell — loads config.js + dashboard.jsx via CDN
│   ├── config.js       # runtime flag — window.RADAR_EDIT (false in the build)
│   ├── dashboard.jsx   # React dashboard — Atlas + Index views + edit mode
│   ├── learning.html   # HTML shell for the Learning Library — loads learning.jsx via CDN
│   ├── learning.jsx    # React content radar — books/articles/videos, Atlas-style + list
│   ├── similarity.html # Tool Similarity page — self-contained inline JSX
│   ├── projects.html   # Projects page — declared stack + recommended tools
│   ├── people.html     # People page — skills + tech/staffing/peer recommendations
│   ├── discover.html   # Discover (prototype) — idea → matches across all corpora + Map
│   ├── nav-mockup.html             # design mockup — nav restructure (not shipped)
│   ├── people-rolodex-mockup.html  # design mockup — People rolodex (not shipped)
│   └── concept-drawings/   # prototype dashboard concepts (dashboard2/3.jsx)
├── content/            # everything you edit by hand — one Markdown file per item
│   ├── tech/           # the radar: one file (YAML frontmatter) per technology
│   │   ├── github/     #   …grouped by discovery source
│   │   ├── manual/
│   │   └── substack/
│   ├── learning/       # Learning Library — books/articles/videos/certs/conferences
│   ├── people/         # people + their skills
│   └── projects/       # personal projects (+ artifacts/<project-id>/)
├── notebooks/          # calibre_sync.ipynb — async Calibre pull → content/learning/*.md
├── tests/              # stdlib unittest suite — radar_core, learning_core, calibre_sync, projects, people
├── docs/               # Claude Routine guides (routine-*.md) + architecture.html diagram
├── .claude/commands/   # Claude Code skills: radar-manage, learning-manage, conference-track
├── .agents/skills/     # the same skills, packaged for other agent runtimes
├── .github/workflows/  # deploy.yml — tests → daily discovery → build → gh-pages
├── CLAUDE.md           # repo guide for Claude: skill routing + conventions
├── TODO.md             # planned work (e.g. arXiv source)
├── SKILL-manage.md     # legacy standalone curation skill (superseded by .claude/commands/)
├── data/               # generated output only — never hand-edit
│   ├── raw/            # audit trail of raw scrape output (generated, gitignored)
│   ├── radar.json      # aggregated payload for the dashboard (generated)
│   ├── learning.json   # aggregated Learning Library payload (generated from content/learning/)
│   ├── projects.json   # aggregated projects payload (generated from content/projects/)
│   ├── people.json     # aggregated people payload (generated from content/people/)
│   ├── similarity.json # optional tool↔tool semantic matrix (build_similarity.py; tracked)
│   └── project_similarity.json, people_similarity.json  # optional (gitignored)
└── site/               # deployable static site (generated by build_site.py, gitignored)
    ├── index.html, config.js, dashboard.jsx   # config.js: RADAR_EDIT = false → read-only
    ├── learning.html, learning.jsx
    ├── similarity.html, projects.html, people.html, discover.html
    ├── projects/artifacts/                    # copied when present
    └── data/           # radar, learning, projects, people + any *similarity.json
```

---

## Known gaps

| Gap | Status |
|-----|--------|
| `scrapers/rss_feeds.py` | Registered in `runner.py` and conforms to the `Scraper` contract, but `discover()` is still a stub that returns `[]`. Fill it in with `urllib` + `xml.etree` to bring the RSS source online. |
| arXiv source | The `Techniques` quadrant only gets shipped tools, not research. See `TODO.md` for the planned arXiv scraper and the bloat-control decision it requires. |

---

## Suggested weekly workflow

1. `git pull` — pick up the week's automated discoveries (the Action scrapes daily;
   run `python runner.py` yourself only if you want a fresh scrape locally)
2. `python radar.py list --ring Discovered` — see what's new
3. For each interesting item: `show`, then `promote` to the right ring
4. Fix wrong quadrants, missing companies, or topics: `set`
5. Clear the inbox: `python radar.py stale --archive`, and `archive` anything irrelevant
6. Commit the changed `content/tech/` files (not `data/*.json`) and push to
   `main` — the Action rebuilds and redeploys the site

Or do it conversationally with the `radar-manage` skill (see
[Claude skills](#claude-skills)).

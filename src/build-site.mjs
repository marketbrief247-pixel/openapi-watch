import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Build static site/ and docs/ (index.html, rss.xml, feed.json) from recorded diffs, targets, and state.json.
 */
export function buildSite(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const targetsPath = path.join(rootDir, "config", "targets.json");
  const statePath = path.join(rootDir, "data", "state.json");
  const diffsDir = path.join(rootDir, "data", "diffs");
  const siteDir = path.join(rootDir, "site");
  const docsDir = path.join(rootDir, "docs");
  const siteUrl = options.siteUrl || "https://marketbrief247-pixel.github.io/openapi-watch";

  fs.mkdirSync(siteDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  const config = fs.existsSync(targetsPath) ? JSON.parse(fs.readFileSync(targetsPath, "utf8")) : { targets: [] };
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : { targets: {} };
  const targets = config.targets || [];

  const diffFiles = fs.existsSync(diffsDir)
    ? fs
        .readdirSync(diffsDir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .reverse()
        .slice(0, 50)
    : [];

  const diffs = diffFiles.map((file) => JSON.parse(fs.readFileSync(path.join(diffsDir, file), "utf8")));
  const generatedAt = new Date().toISOString();

  let totalEndpoints = 0;
  for (const t of targets) {
    const st = state.targets?.[t.id];
    if (st && typeof st.endpointCount === "number") {
      totalEndpoints += st.endpointCount;
    }
  }

  const targetRows = targets
    .map((t) => {
      const st = state.targets?.[t.id] || {};
      const ver = st.specVersion ? escapeHtml(st.specVersion) : "—";
      const ep = typeof st.endpointCount === "number" ? st.endpointCount.toLocaleString("en-US") : "hash";
      const checked = st.lastCheckedAt ? escapeHtml(String(st.lastCheckedAt).slice(0, 16).replace("T", " ")) + " UTC" : "pending";
      const searchText = escapeHtml(`${t.name} ${t.category || ""} ${t.id}`.toLowerCase());
      return `<tr class="filter-item" data-search="${searchText}"><td><strong>${escapeHtml(t.name)}</strong></td><td>${escapeHtml(t.category || "")}</td><td><code>${ver}</code></td><td>${ep}</td><td>${checked}</td><td><a href="${escapeHtml(t.docs_url)}" rel="noopener noreferrer">Docs</a></td></tr>`;
    })
    .join("\n");

  const diffCards =
    diffs.length === 0
      ? `<div class="empty">No breaking or schema diffs recorded yet. Daily baseline snapshots are active across ${targets.length} APIs (${totalEndpoints.toLocaleString("en-US")} endpoints).</div>`
      : diffs
          .map((d) => {
            const topChanges = (d.breaking || []).concat(d.nonBreaking || []).slice(0, 8);
            const itemsHtml = topChanges
              .map(
                (c) =>
                  `<li><span class="badge ${c.severity === "BREAKING" ? "badge-break" : "badge-info"}">${escapeHtml(c.severity)}</span> <code>${escapeHtml(c.location)}</code> — ${escapeHtml(c.detail)}</li>`
              )
              .join("\n");
            const searchText = escapeHtml(`${d.targetName || d.targetId} ${d.category || ""}`.toLowerCase());
            return `<article class="card filter-item" data-search="${searchText}">
  <header>
    <h3>${escapeHtml(d.targetName || d.targetId)}</h3>
    <time>${escapeHtml(d.detectedAt)}</time>
  </header>
  <p class="counts">Breaking: <strong>${d.breakingCount}</strong> | Non-breaking: <strong>${d.nonBreakingCount}</strong></p>
  <ul>${itemsHtml}</ul>
</article>`;
          })
          .join("\n");

  const metaDescription = `Daily automated OpenAPI & Swagger diff monitor tracking ${targets.length} major developer and SaaS APIs (${totalEndpoints.toLocaleString("en-US")} endpoints) for silent breaking changes.`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>OpenAPI Watch — Silent API Breaking-Change Digest</title>
  <meta name="description" content="${escapeHtml(metaDescription)}">
  <meta property="og:title" content="OpenAPI Watch — Silent API Breaking-Change Digest">
  <meta property="og:description" content="${escapeHtml(metaDescription)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${escapeHtml(siteUrl)}">
  <link rel="alternate" type="application/rss+xml" title="OpenAPI Watch RSS" href="./rss.xml">
  <style>
    :root { --bg: #0b1020; --card: #131a2e; --text: #e8ecf4; --muted: #9aa7c2; --accent: #4ea1ff; --border: #24304d; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    main { max-width: 980px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    h1, h2, h3 { line-height: 1.25; margin-top: 0; }
    h2 { margin-top: 2rem; }
    .sub { color: var(--muted); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.85rem; margin: 1.25rem 0; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 0.9rem 1rem; }
    .kpi .label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 1.45rem; font-weight: 700; margin-top: 0.25rem; }
    .cta { background: linear-gradient(135deg, #172342, #131a2e); border: 1px solid #33508a; border-radius: 10px; padding: 1rem 1.25rem; margin: 1.25rem 0; display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; }
    .cta-btn { display: inline-block; background: var(--accent); color: #071022; font-weight: 700; text-decoration: none; padding: 0.55rem 0.95rem; border-radius: 7px; }
    .search-wrap { margin: 1rem 0 1.25rem; }
    .search-input { width: 100%; padding: 0.65rem 0.9rem; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--text); font-size: 0.95rem; }
    .card, .empty, .table-wrap { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
    .table-wrap { overflow-x: auto; padding: 0.5rem 1rem; }
    table { width: 100%; border-collapse: collapse; min-width: 640px; }
    th, td { text-align: left; padding: 0.65rem 0.5rem; border-bottom: 1px solid var(--border); font-size: 0.92rem; }
    a { color: var(--accent); }
    .badge { display: inline-block; font-size: 0.72rem; font-weight: 700; padding: 0.1rem 0.45rem; border-radius: 4px; }
    .badge-break { background: rgba(255,92,122,0.2); color: #ff8ca1; }
    .badge-info { background: rgba(58,210,159,0.18); color: #6be5bb; }
    code { font-size: 0.84em; color: #c7d5f2; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <main>
    <h1>OpenAPI Watch</h1>
    <p class="sub">Daily automated OpenAPI / Swagger diff monitor catching silent breaking changes before production breaks.</p>
    <p><a href="./rss.xml">RSS Feed</a> · <a href="./feed.json">JSON Feed</a> · <a href="https://github.com/marketbrief247-pixel/openapi-watch" rel="noopener noreferrer">GitHub</a></p>

    <section class="kpi-grid" aria-label="Monitoring summary">
      <div class="kpi"><div class="label">Monitored APIs</div><div class="val">${targets.length}</div></div>
      <div class="kpi"><div class="label">Endpoints Tracked</div><div class="val">${totalEndpoints.toLocaleString("en-US")}</div></div>
      <div class="kpi"><div class="label">Diffs Logged</div><div class="val">${diffs.length}</div></div>
      <div class="kpi"><div class="label">Last Updated</div><div class="val" style="font-size:1rem;">${escapeHtml(generatedAt.slice(0, 16).replace("T", " "))} UTC</div></div>
    </section>

    <section class="cta">
      <div>
        <strong>Need Slack / Discord / Custom OpenAPI Alerts?</strong>
        <div class="sub">Monitor private or vendor-specific OpenAPI URLs with instant breaking-change webhooks.</div>
      </div>
      <a class="cta-btn" href="https://github.com/marketbrief247-pixel/openapi-watch/issues/new?title=Custom+API+Alert+Request" rel="noopener noreferrer">Request Custom Monitor</a>
    </section>

    <div class="search-wrap">
      <input id="filterInput" class="search-input" type="search" placeholder="Filter APIs or diffs (e.g. stripe, github, cloudflare, slack, payments)..." aria-label="Filter APIs or diffs">
    </div>

    <h2>Latest Detected API Diffs</h2>
    ${diffCards}

    <h2>Monitored Public Specs</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th>API</th><th>Category</th><th>Spec Version</th><th>Endpoints</th><th>Last Checked</th><th>Docs</th></tr></thead>
        <tbody>${targetRows}</tbody>
      </table>
    </div>
  </main>
  <script>
    (function () {
      var input = document.getElementById("filterInput");
      if (!input) return;
      input.addEventListener("input", function () {
        var q = input.value.trim().toLowerCase();
        var items = document.querySelectorAll(".filter-item");
        for (var i = 0; i < items.length; i++) {
          var hay = items[i].getAttribute("data-search") || "";
          items[i].classList.toggle("hidden", q !== "" && hay.indexOf(q) === -1);
        }
      });
    })();
  </script>
</body>
</html>
`;

  const rssItems = diffs
    .map((d) => {
      const title = `${d.targetName || d.targetId}: ${d.breakingCount} breaking, ${d.nonBreakingCount} non-breaking change(s)`;
      const desc = (d.breaking || []).concat(d.nonBreaking || []).slice(0, 5).map((c) => `[${c.severity}] ${c.location}: ${c.detail}`).join(" | ");
      return `    <item>
      <title>${escapeHtml(title)}</title>
      <link>${escapeHtml(d.docsUrl || siteUrl)}</link>
      <guid isPermaLink="false">${escapeHtml(`${d.targetId}-${d.detectedAt}`)}</guid>
      <pubDate>${new Date(d.detectedAt).toUTCString()}</pubDate>
      <description>${escapeHtml(desc)}</description>
    </item>`;
    })
    .join("\n");

  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>OpenAPI Watch — Silent Breaking-Change Digest</title>
    <link>${escapeHtml(siteUrl)}</link>
    <description>${escapeHtml(metaDescription)}</description>
    <lastBuildDate>${new Date(generatedAt).toUTCString()}</lastBuildDate>
${rssItems}
  </channel>
</rss>
`;

  const jsonFeed = {
    version: "https://jsonfeed.org/version/1.1",
    title: "OpenAPI Watch — Silent Breaking-Change Digest",
    home_page_url: siteUrl,
    feed_url: `${siteUrl}/feed.json`,
    updated_at: generatedAt,
    items: diffs.map((d) => ({
      id: `${d.targetId}-${d.detectedAt}`,
      title: `${d.targetName || d.targetId}: ${d.breakingCount} breaking, ${d.nonBreakingCount} non-breaking`,
      url: d.docsUrl || siteUrl,
      date_published: d.detectedAt,
      summary: `${d.breakingCount} breaking change(s) detected.`
    }))
  };

  const jsonText = JSON.stringify(jsonFeed, null, 2) + "\n";
  for (const outDir of [siteDir, docsDir]) {
    fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
    fs.writeFileSync(path.join(outDir, "rss.xml"), rss, "utf8");
    fs.writeFileSync(path.join(outDir, "feed.json"), jsonText, "utf8");
  }

  return {
    siteDir,
    docsDir,
    targetCount: targets.length,
    totalEndpoints,
    diffCount: diffs.length,
    files: ["index.html", "rss.xml", "feed.json"]
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildSite();
  console.log(JSON.stringify(out, null, 2));
}

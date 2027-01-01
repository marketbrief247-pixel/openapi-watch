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

function diffAnchorId(diff, idx) {
  return `diff-${String(diff?.targetId || idx).replace(/[^a-zA-Z0-9_-]/g, "")}-${idx}`;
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

  const totalBreaking = diffs.reduce((acc, d) => acc + (d.breakingCount || 0), 0);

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
          .map((d, idx) => {
            const structured = (d.breaking || []).concat(d.nonBreaking || []);
            const ordered = structured.length > 0 ? structured : (d.changes || []);
            const visible = ordered.slice(0, 8);
            const rest = ordered.slice(8);
            const renderItem = (c) =>
              `<li><span class="badge ${c.severity === "BREAKING" ? "badge-break" : "badge-info"}">${escapeHtml(c.severity)}</span> <code>${escapeHtml(c.location)}</code> — ${escapeHtml(c.detail)}</li>`;

            const itemsHtml = visible.map(renderItem).join("\n");
            const restHtml =
              rest.length > 0
                ? `<details class="more-changes"><summary>Show ${rest.length} more change(s)</summary><ul>${rest.map(renderItem).join("\n")}</ul></details>`
                : "";

            const isSilentBreaking =
              (d.breakingCount || 0) > 0 && d.prevVersion && d.nextVersion && d.prevVersion === d.nextVersion;
            const silentBadge = isSilentBreaking
              ? ` <span class="badge badge-silent">SILENT BREAKING (no version bump: ${escapeHtml(d.nextVersion)})</span>`
              : "";
            const anchorId = diffAnchorId(d, idx);
            const searchText = escapeHtml(
              `${d.targetName || d.targetId} ${d.category || ""} ${ordered.map((c) => `${c.kind || ""} ${c.location || ""}`).join(" ")}`.toLowerCase()
            );

            let aiBriefHtml = "";
            if (d.aiAnalysis && (d.aiAnalysis.summaryEn || d.aiAnalysis.summaryJa)) {
              const risk = String(d.aiAnalysis.riskLevel || "MEDIUM").toUpperCase();
              const riskClass =
                risk === "HIGH" ? "badge-risk-high" : risk === "LOW" ? "badge-risk-low" : "badge-risk-medium";
              const stepsList = Array.isArray(d.aiAnalysis.migrationSteps) && d.aiAnalysis.migrationSteps.length > 0
                ? `<ol class="ai-steps">${d.aiAnalysis.migrationSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>`
                : "";
              const jaSummaryHtml = d.aiAnalysis.summaryJa
                ? `<p class="ai-ja">${escapeHtml(d.aiAnalysis.summaryJa)}</p>`
                : "";
              const codeHtml = d.aiAnalysis.codeExample
                ? `<pre><code>${escapeHtml(d.aiAnalysis.codeExample)}</code></pre>`
                : "";
              const detailsHtml =
                jaSummaryHtml || codeHtml
                  ? `<details class="ai-details"><summary>Migration snippet &amp; Japanese summary</summary>${jaSummaryHtml}${codeHtml}</details>`
                  : "";
              aiBriefHtml = `<div class="ai-brief">
  <div class="ai-brief-head"><span class="badge ${riskClass}">AI RISK: ${escapeHtml(risk)}</span> <span class="ai-summary">${escapeHtml(d.aiAnalysis.summaryEn || "")}</span></div>
  ${stepsList}
  ${detailsHtml}
</div>`;
            }

            return `<article id="${anchorId}" class="card filter-item diff-card" data-breaking="${d.breakingCount || 0}" data-search="${searchText}">
  <header>
    <h3><a class="anchor-link" href="#${anchorId}">${escapeHtml(d.targetName || d.targetId)}</a>${silentBadge}</h3>
    <time>${escapeHtml(d.detectedAt)}</time>
  </header>
  <p class="counts">Spec version: <code>${escapeHtml(d.prevVersion || "?")} → ${escapeHtml(d.nextVersion || "?")}</code> · Breaking: <strong>${d.breakingCount}</strong> · Non-breaking: <strong>${d.nonBreakingCount}</strong></p>
  ${aiBriefHtml}
  <ul>${itemsHtml}</ul>
  ${restHtml}
</article>`;
          })
          .join("\n");

  const metaDescription = `Daily automated OpenAPI & Swagger diff monitor tracking ${targets.length} major developer and SaaS APIs (${totalEndpoints.toLocaleString("en-US")} endpoints) for silent breaking changes.`;
  const baseUrl = siteUrl.replace(/\/+$/, "");
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "OpenAPI Watch",
    url: `${baseUrl}/`,
    description: metaDescription
  });

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>OpenAPI Watch — Silent API Breaking-Change Digest</title>
  <meta name="description" content="${escapeHtml(metaDescription)}">
  <link rel="canonical" href="${escapeHtml(baseUrl)}/">
  <meta property="og:title" content="OpenAPI Watch — Silent API Breaking-Change Digest">
  <meta property="og:description" content="${escapeHtml(metaDescription)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${escapeHtml(baseUrl)}/">
  <link rel="alternate" type="application/rss+xml" title="OpenAPI Watch RSS" href="./rss.xml">
  <link rel="alternate" type="application/feed+json" title="OpenAPI Watch JSON Feed" href="./feed.json">
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root { --bg: #0b1020; --card: #131a2e; --text: #e8ecf4; --muted: #9aa7c2; --accent: #4ea1ff; --border: #24304d; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    main { max-width: 1000px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    h1, h2, h3 { line-height: 1.25; margin-top: 0; }
    h2 { margin-top: 2rem; }
    .sub { color: var(--muted); }
    .feed-bar { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
    .copy-btn { background: transparent; border: 1px solid var(--border); color: var(--text); border-radius: 6px; padding: 0.25rem 0.6rem; cursor: pointer; font-size: 0.85rem; }
    .copy-btn:hover { border-color: var(--accent); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.85rem; margin: 1.25rem 0; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 0.9rem 1rem; }
    .kpi .label { font-size: 0.78rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 1.45rem; font-weight: 700; margin-top: 0.25rem; }
    .cta { background: linear-gradient(135deg, #172342, #131a2e); border: 1px solid #33508a; border-radius: 10px; padding: 1rem 1.25rem; margin: 1.25rem 0; display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; justify-content: space-between; }
    .cta-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
    .cta-btn { display: inline-block; background: var(--accent); color: #071022; font-weight: 700; text-decoration: none; padding: 0.55rem 0.95rem; border-radius: 7px; }
    .cta-btn-secondary { display: inline-block; border: 1px solid var(--border); color: var(--text); text-decoration: none; padding: 0.52rem 0.9rem; border-radius: 7px; font-size: 0.9rem; }
    .cta-btn-secondary:hover { border-color: var(--accent); }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 1rem 0 1.25rem; }
    .search-input { flex: 1 1 280px; padding: 0.65rem 0.9rem; border-radius: 8px; border: 1px solid var(--border); background: var(--card); color: var(--text); font-size: 0.95rem; }
    .toggle-label { display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.9rem; color: var(--muted); background: var(--card); border: 1px solid var(--border); padding: 0.55rem 0.85rem; border-radius: 8px; cursor: pointer; }
    .card, .empty, .table-wrap { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
    .table-wrap { overflow-x: auto; padding: 0.5rem 1rem; }
    table { width: 100%; border-collapse: collapse; min-width: 660px; }
    th, td { text-align: left; padding: 0.65rem 0.5rem; border-bottom: 1px solid var(--border); font-size: 0.92rem; }
    a { color: var(--accent); }
    .anchor-link { color: var(--text); text-decoration: none; }
    .anchor-link:hover { text-decoration: underline; }
    .badge { display: inline-block; font-size: 0.72rem; font-weight: 700; padding: 0.1rem 0.45rem; border-radius: 4px; vertical-align: middle; }
    .badge-break { background: rgba(255,92,122,0.2); color: #ff8ca1; }
    .badge-silent { background: rgba(245,158,11,0.2); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45); margin-left: 0.4rem; }
    .badge-info { background: rgba(58,210,159,0.18); color: #6be5bb; }
    .more-changes { margin-top: 0.65rem; }
    .more-changes summary { cursor: pointer; color: var(--accent); font-size: 0.9rem; }
    .ai-brief { background: rgba(78,161,255,0.08); border: 1px solid rgba(78,161,255,0.28); border-radius: 8px; padding: 0.75rem 0.9rem; margin: 0.65rem 0 0.85rem; }
    .ai-brief-head { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: baseline; }
    .ai-summary { font-size: 0.94rem; color: var(--text); }
    .badge-risk-high { background: rgba(255,92,122,0.24); color: #ff8ca1; border: 1px solid rgba(255,92,122,0.45); }
    .badge-risk-medium { background: rgba(245,158,11,0.22); color: #fbbf24; border: 1px solid rgba(245,158,11,0.45); }
    .badge-risk-low { background: rgba(58,210,159,0.2); color: #6be5bb; border: 1px solid rgba(58,210,159,0.4); }
    .ai-steps { margin: 0.5rem 0 0.25rem 1.2rem; padding: 0; font-size: 0.9rem; color: #d5def2; }
    .ai-details { margin-top: 0.45rem; }
    .ai-details summary { cursor: pointer; color: var(--accent); font-size: 0.86rem; }
    .ai-ja { margin: 0.45rem 0; font-size: 0.88rem; color: var(--muted); }
    pre { background: #090e1b; border: 1px solid var(--border); border-radius: 6px; padding: 0.65rem 0.8rem; overflow-x: auto; margin: 0.4rem 0 0; }
    code { font-size: 0.84em; color: #c7d5f2; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <main>
    <h1>OpenAPI Watch</h1>
    <p class="sub">Daily automated OpenAPI / Swagger diff monitor catching silent breaking changes before production breaks.</p>
    <div class="feed-bar">
      <a href="./rss.xml">RSS Feed</a> ·
      <a href="./feed.json">JSON Feed</a> ·
      <a href="https://marketplace.visualstudio.com/items?itemName=marketbrief247-pixel.openapi-watch" rel="noopener noreferrer">VS Code Extension</a> ·
      <a href="https://open-vsx.org/extension/marketbrief247-pixel/openapi-watch" rel="noopener noreferrer">Open VSX (Cursor)</a> ·
      <a href="https://github.com/marketplace/actions/openapi-watch-breaking-change-diff-guard" rel="noopener noreferrer">GitHub Action</a> ·
      <a href="https://github.com/marketbrief247-pixel/openapi-watch" rel="noopener noreferrer">GitHub</a>
      <button id="copyRssBtn" class="copy-btn" type="button">Copy RSS URL</button>
    </div>

    <section class="kpi-grid" aria-label="Monitoring summary">
      <div class="kpi"><div class="label">Monitored APIs</div><div class="val">${targets.length}</div></div>
      <div class="kpi"><div class="label">Endpoints Tracked</div><div class="val">${totalEndpoints.toLocaleString("en-US")}</div></div>
      <div class="kpi"><div class="label">Breaking Catches</div><div class="val">${totalBreaking}</div></div>
      <div class="kpi"><div class="label">Last Updated</div><div class="val" style="font-size:1rem;">${escapeHtml(generatedAt.slice(0, 16).replace("T", " "))} UTC</div></div>
    </section>

    <section class="cta">
      <div>
        <strong>OpenAPI Watch Pro ($19/mo or $99/yr): Custom Specs &amp; Slack/Discord Alerts</strong>
        <div class="sub">Included immediately: up to 10 private/vendor OpenAPI URLs, instant Slack/Discord breaking-change webhooks, full AI migration code patches, and 90-day audit history.</div>
        <ol class="sub" style="margin:8px 0 0 18px;padding:0;">
          <li>Checkout via Polar.sh (cancel anytime, VAT handled automatically).</li>
          <li>Send your private OpenAPI URL(s) + Slack/Discord webhook via <a href="mailto:marketbrief247@gmail.com?subject=OpenAPI%20Watch%20Pro%20Onboarding&amp;body=Polar%20Order%20Email%3A%20%0AOpenAPI%20URL(s)%3A%20%0ASlack%20or%20Discord%20Webhook%20URL%20(kept%20private)%3A%20">private email</a> (never post secret webhooks in public issues).</li>
          <li>Daily AST breaking-change alerts &amp; migration patches go live within 24h.</li>
        </ol>
      </div>
      <div class="cta-actions">
        <a class="cta-btn" href="https://buy.polar.sh/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8?utm_source=github-pages&amp;utm_medium=lp-cta&amp;utm_campaign=openapi-watch" rel="noopener noreferrer">Subscribe to Pro ($19/mo or $99/yr)</a>
        <a class="cta-btn-secondary" href="mailto:marketbrief247@gmail.com?subject=OpenAPI%20Watch%20Pro%20Onboarding&amp;body=Polar%20Order%20Email%3A%20%0AOpenAPI%20URL(s)%3A%20%0ASlack%20or%20Discord%20Webhook%20URL%20(kept%20private)%3A%20">Private Email Setup</a>
        <a class="cta-btn-secondary" href="https://github.com/marketbrief247-pixel/openapi-watch/issues/new?title=Custom+API+Alert+Request" rel="noopener noreferrer">Public Request Form</a>
      </div>
    </section>

    <div class="filter-bar">
      <input id="filterInput" class="search-input" type="search" placeholder="Filter APIs, endpoints, or categories (e.g. cloudflare, stripe, revoke_user, payments)..." aria-label="Filter APIs or diffs">
      <label class="toggle-label"><input id="breakingOnly" type="checkbox"> Breaking diffs only</label>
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
      var breakingToggle = document.getElementById("breakingOnly");
      var copyBtn = document.getElementById("copyRssBtn");
      function applyFilters() {
        var q = input ? input.value.trim().toLowerCase() : "";
        var onlyBreak = Boolean(breakingToggle && breakingToggle.checked);
        var items = document.querySelectorAll(".filter-item");
        for (var i = 0; i < items.length; i++) {
          var hay = items[i].getAttribute("data-search") || "";
          var matchText = q === "" || hay.indexOf(q) !== -1;
          var isDiff = items[i].classList.contains("diff-card");
          var bCount = Number(items[i].getAttribute("data-breaking") || "0");
          var matchBreak = !onlyBreak || !isDiff || bCount > 0;
          items[i].classList.toggle("hidden", !(matchText && matchBreak));
        }
      }
      if (input) input.addEventListener("input", applyFilters);
      if (breakingToggle) breakingToggle.addEventListener("change", applyFilters);
      if (copyBtn && navigator.clipboard) {
        copyBtn.addEventListener("click", function () {
          var rssUrl = new URL("./rss.xml", window.location.href).href;
          navigator.clipboard.writeText(rssUrl).then(function () {
            copyBtn.textContent = "Copied!";
            setTimeout(function () { copyBtn.textContent = "Copy RSS URL"; }, 1800);
          });
        });
      }
    })();
  </script>
</body>
</html>
`;

  const rssItems = diffs
    .map((d, idx) => {
      const permalink = `${baseUrl}/#${diffAnchorId(d, idx)}`;
      const title = `${d.targetName || d.targetId}: ${d.breakingCount} breaking, ${d.nonBreakingCount} non-breaking change(s)`;
      const structuredChanges = (d.breaking || []).concat(d.nonBreaking || []);
      const effectiveChanges = structuredChanges.length > 0 ? structuredChanges : (d.changes || []);
      const changesDesc = effectiveChanges.slice(0, 5).map((c) => `[${c.severity}] ${c.location}: ${c.detail}`).join(" | ");
      const aiPrefix = d.aiAnalysis?.summaryEn
        ? `AI Brief (${d.aiAnalysis.riskLevel || "MEDIUM"}): ${d.aiAnalysis.summaryEn} — `
        : "";
      const docsSuffix = d.docsUrl ? ` (Docs: ${d.docsUrl})` : "";
      const desc = `${aiPrefix}${changesDesc}${docsSuffix}`;
      return `    <item>
      <title>${escapeHtml(title)}</title>
      <link>${escapeHtml(permalink)}</link>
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
    items: diffs.map((d, idx) => ({
      id: `${d.targetId}-${d.detectedAt}`,
      title: `${d.targetName || d.targetId}: ${d.breakingCount} breaking, ${d.nonBreakingCount} non-breaking`,
      url: `${baseUrl}/#${diffAnchorId(d, idx)}`,
      ...(d.docsUrl ? { external_url: d.docsUrl } : {}),
      date_published: d.detectedAt,
      summary: d.aiAnalysis?.summaryEn
        ? `AI Brief (${d.aiAnalysis.riskLevel || "MEDIUM"}): ${d.aiAnalysis.summaryEn} — ${d.breakingCount} breaking change(s) detected.`
        : (d.breakingCount === 0 && d.nonBreakingCount === 0 && Array.isArray(d.changes) && d.changes.length > 0)
          ? `${d.changes.length} spec update(s): ${d.changes[0].detail || d.changes[0].kind}`
          : `${d.breakingCount} breaking change(s) detected.`
    }))
  };

  const robotsTxt = `User-agent: *\nAllow: /\nSitemap: ${baseUrl}/sitemap.xml\n`;
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escapeHtml(baseUrl)}/</loc>
    <lastmod>${generatedAt}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${escapeHtml(baseUrl)}/rss.xml</loc>
    <lastmod>${generatedAt}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${escapeHtml(baseUrl)}/feed.json</loc>
    <lastmod>${generatedAt}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>
</urlset>
`;

  const jsonText = JSON.stringify(jsonFeed, null, 2) + "\n";
  for (const outDir of [siteDir, docsDir]) {
    fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
    fs.writeFileSync(path.join(outDir, "rss.xml"), rss, "utf8");
    fs.writeFileSync(path.join(outDir, "feed.json"), jsonText, "utf8");
    fs.writeFileSync(path.join(outDir, "robots.txt"), robotsTxt, "utf8");
    fs.writeFileSync(path.join(outDir, "sitemap.xml"), sitemapXml, "utf8");
  }
  const extDataDir = path.join(rootDir, "vscode-extension", "data");
  if (fs.existsSync(extDataDir)) {
    fs.writeFileSync(path.join(extDataDir, "feed.json"), jsonText, "utf8");
  }

  return {
    siteDir,
    docsDir,
    targetCount: targets.length,
    totalEndpoints,
    totalBreaking,
    diffCount: diffs.length,
    files: ["index.html", "rss.xml", "feed.json", "robots.txt", "sitemap.xml"]
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildSite();
  console.log(JSON.stringify(out, null, 2));
}

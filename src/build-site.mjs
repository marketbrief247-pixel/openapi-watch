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
 * Build static site/index.html, site/rss.xml, and site/feed.json from recorded diffs and targets.
 */
export function buildSite(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const targetsPath = path.join(rootDir, "config", "targets.json");
  const diffsDir = path.join(rootDir, "data", "diffs");
  const siteDir = path.join(rootDir, "site");
  const docsDir = path.join(rootDir, "docs");
  const siteUrl = options.siteUrl || "https://marketbrief247-pixel.github.io/openapi-watch";

  fs.mkdirSync(siteDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });
  const config = fs.existsSync(targetsPath) ? JSON.parse(fs.readFileSync(targetsPath, "utf8")) : { targets: [] };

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

  const targetRows = (config.targets || [])
    .map(
      (t) =>
        `<tr><td><strong>${escapeHtml(t.name)}</strong></td><td>${escapeHtml(t.category || "")}</td><td><a href="${escapeHtml(t.docs_url)}" rel="noopener noreferrer">Official Docs</a></td></tr>`
    )
    .join("\n");

  const diffCards =
    diffs.length === 0
      ? `<div class="empty">No breaking or schema diffs recorded yet. Daily baseline snapshots are active.</div>`
      : diffs
          .map((d) => {
            const topChanges = (d.breaking || []).concat(d.nonBreaking || []).slice(0, 8);
            const itemsHtml = topChanges
              .map(
                (c) =>
                  `<li><span class="badge ${c.severity === "BREAKING" ? "badge-break" : "badge-info"}">${escapeHtml(c.severity)}</span> <code>${escapeHtml(c.location)}</code> — ${escapeHtml(c.detail)}</li>`
              )
              .join("\n");
            return `<article class="card">
  <header>
    <h3>${escapeHtml(d.targetName || d.targetId)}</h3>
    <time>${escapeHtml(d.detectedAt)}</time>
  </header>
  <p class="counts">Breaking: <strong>${d.breakingCount}</strong> | Non-breaking: <strong>${d.nonBreakingCount}</strong></p>
  <ul>${itemsHtml}</ul>
</article>`;
          })
          .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>OpenAPI Watch — Silent API Breaking-Change Digest</title>
  <link rel="alternate" type="application/rss+xml" title="OpenAPI Watch RSS" href="./rss.xml">
  <style>
    :root { --bg: #0b1020; --card: #131a2e; --text: #e8ecf4; --muted: #9aa7c2; --accent: #4ea1ff; --danger: #ff5c7a; --ok: #3ad29f; border-color: #24304d; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    main { max-width: 920px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    h1, h2, h3 { line-height: 1.25; }
    .sub { color: var(--muted); }
    .card, .empty, table { background: var(--card); border: 1px solid #24304d; border-radius: 10px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.6rem 0.5rem; border-bottom: 1px solid #24304d; }
    a { color: var(--accent); }
    .badge { display: inline-block; font-size: 0.72rem; font-weight: 700; padding: 0.1rem 0.45rem; border-radius: 4px; }
    .badge-break { background: rgba(255,92,122,0.2); color: #ff8ca1; }
    .badge-info { background: rgba(58,210,159,0.18); color: #6be5bb; }
    code { font-size: 0.85em; color: #c7d5f2; }
  </style>
</head>
<body>
  <main>
    <h1>OpenAPI Watch</h1>
    <p class="sub">Daily automated OpenAPI / Swagger diff monitor catching silent breaking changes before production breaks. Updated: ${escapeHtml(generatedAt)}</p>
    <p><a href="./rss.xml">RSS Feed</a> · <a href="./feed.json">JSON Feed</a></p>

    <h2>Latest Detected API Diffs</h2>
    ${diffCards}

    <h2>Monitored Public Specs</h2>
    <table>
      <thead><tr><th>API</th><th>Category</th><th>Docs</th></tr></thead>
      <tbody>${targetRows}</tbody>
    </table>
  </main>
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
    <description>Daily automated OpenAPI diff monitor for major developer and SaaS APIs.</description>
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
    diffCount: diffs.length,
    files: ["index.html", "rss.xml", "feed.json"]
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = buildSite();
  console.log(JSON.stringify(out, null, 2));
}

const PRO_CHECKOUT_URL = "https://buy.polar.sh/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8?utm_source=ide-ext&utm_medium=dashboard&utm_campaign=openapi-watch";
const PRIVATE_ONBOARDING_MAILTO =
  "mailto:marketbrief247@gmail.com?subject=OpenAPI%20Watch%20Pro%20Onboarding&body=Polar%20Order%20Email%3A%20%0AOpenAPI%20URL(s)%3A%20%0ASlack%20or%20Discord%20Webhook%20URL%20(kept%20private)%3A%20";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderDashboardHtml({ lastDiff = null, feedItems = [], feedUpdatedAt = "unknown", feedSource = "bundled" } = {}) {
  const diffSection = lastDiff
    ? (() => {
        const rows = (lastDiff.changes || [])
          .map(
            (c) => `<tr>
              <td><span class="badge ${c.severity === "BREAKING" ? "badge-crit" : "badge-ok"}">${escapeHtml(c.severity)}</span></td>
              <td><code>${escapeHtml(c.kind)}</code></td>
              <td><code>${escapeHtml(c.location)}</code></td>
              <td>${escapeHtml(c.detail)}</td>
            </tr>`
          )
          .join("");
        return `
          <div class="card" style="margin-bottom: 16px;">
            <strong>${escapeHtml(lastDiff.label || "Spec Comparison")}</strong>
            <div class="muted">Version: <code>${escapeHtml(lastDiff.prevVersion)}</code> -> <code>${escapeHtml(lastDiff.nextVersion)}</code> · Breaking: <strong>${lastDiff.breakingCount}</strong> · Non-breaking: ${lastDiff.nonBreakingCount}</div>
          </div>
          <table>
            <thead><tr><th>Severity</th><th>Kind</th><th>Location</th><th>Detail</th></tr></thead>
            <tbody>${rows || `<tr><td colspan="4" class="empty">No structural changes detected between specs.</td></tr>`}</tbody>
          </table>`;
      })()
    : `<div class="card muted">Run <strong>Diff Active Spec vs Git HEAD</strong> or <strong>Compare Two Specs</strong> to inspect breaking API changes locally.</div>`;

  const feedRows = feedItems.map((item) => {
    const isBreaking = /([1-9]\d*)\s+breaking/i.test(String(item.title || ""));
    const searchText = escapeHtml(`${item.title || ""} ${item.summary || ""}`.toLowerCase());
    return `<tr class="feed-row" data-breaking="${isBreaking ? "1" : "0"}" data-search="${searchText}">
      <td><strong>${escapeHtml(item.title || "API Update")}</strong><div class="muted">${escapeHtml((item.date_published || "").slice(0, 10))}</div></td>
      <td>${escapeHtml(item.summary || "")}</td>
      <td><button class="link-btn open-ext" data-url="${escapeHtml(item.url || "https://marketbrief247-pixel.github.io/openapi-watch/")}">Details</button></td>
    </tr>`;
  }).join("");

  const proHeadline =
    lastDiff && lastDiff.breakingCount > 0
      ? `Detected ${lastDiff.breakingCount} Breaking Change(s) — Automate Alerts with Pro ($19/mo or $99/yr)`
      : "OpenAPI Watch Pro ($19/mo or $99/yr)";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OpenAPI Watch Dashboard</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #0f172a);
      --fg: var(--vscode-editor-foreground, #e2e8f0);
      --card: var(--vscode-sideBar-background, #1e293b);
      --border: var(--vscode-panel-border, #334155);
      --accent: var(--vscode-button-background, #2563eb);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --muted: var(--vscode-descriptionForeground, #94a3b8);
    }
    body { font-family: var(--vscode-font-family, sans-serif); background: var(--bg); color: var(--fg); margin: 0; padding: 18px; line-height: 1.5; }
    h1, h2 { margin: 0 0 10px; }
    .header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button { background: var(--accent); color: var(--accent-fg); border: none; padding: 7px 12px; border-radius: 5px; cursor: pointer; font-weight: 600; }
    button.secondary { background: var(--card); color: var(--fg); border: 1px solid var(--border); }
    button.link-btn { background: none; color: #38bdf8; padding: 0; text-decoration: underline; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }
    .cta-box { background: var(--card); border: 1px solid #3b82f6; border-radius: 8px; padding: 14px; margin: 16px 0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { color: var(--muted); font-weight: 600; }
    code { background: rgba(148, 163, 184, 0.16); padding: 2px 5px; border-radius: 4px; }
    .badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; }
    .badge-crit { background: #991b1b; color: #fecaca; }
    .badge-ok { background: #065f46; color: #a7f3d0; }
    .muted { color: var(--muted); font-size: 12px; }
    .empty { color: var(--muted); text-align: center; padding: 14px; }
    .controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 8px; }
    input[type="search"] { width: 100%; max-width: 340px; padding: 7px 10px; background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 5px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>OpenAPI Watch</h1>
      <div class="muted">Feed: ${escapeHtml(feedSource)} · Updated ${escapeHtml(feedUpdatedAt)} · Local specs never leave your machine</div>
    </div>
    <div class="actions">
      <button id="btnDiffHead">Diff Active Spec vs Git HEAD</button>
      <button id="btnDiffTwo" class="secondary">Compare Two Specs</button>
      <button id="btnRefresh" class="secondary">Refresh 22-API Feed</button>
      <button id="btnAction" class="secondary">GitHub Action CI</button>
    </div>
  </div>

  <div class="cta-box">
    <div>
      <strong>${proHeadline}</strong>
      <div class="muted">Monitor custom private/public OpenAPI URLs with Slack/Discord breaking-change alerts &amp; 90-day audit history.</div>
      <div class="muted" style="margin-top:4px;"><strong>2-min private setup after checkout:</strong> 1) Pay on Polar.sh (cancel anytime) · 2) Send OpenAPI URL + webhook via private email (never post webhooks publicly) · 3) Alerts live within 24h.</div>
    </div>
    <div class="actions">
      <button id="btnPro">Upgrade to Pro ($19/mo · $99/yr)</button>
      <button id="btnPrivateOnboard" class="secondary">Private Email Setup</button>
    </div>
  </div>

  <h2>Local Spec Breaking-Change Diff</h2>
  ${diffSection}

  <h2 style="margin-top: 22px;">Live SaaS API Breaking-Change Feed (22 APIs)</h2>
  <div class="controls">
    <input id="feedFilter" type="search" placeholder="Filter by API name (e.g. cloudflare, vercel, jira)..." />
    <label><input id="onlyBreaking" type="checkbox" /> Breaking changes only</label>
  </div>
  <table>
    <thead><tr><th>API &amp; Date</th><th>Summary</th><th>Link</th></tr></thead>
    <tbody>${feedRows || `<tr><td colspan="3" class="empty">No feed items loaded.</td></tr>`}</tbody>
  </table>

  <script>
    const vscode = acquireVsCodeApi();
    document.getElementById("btnDiffHead").addEventListener("click", () => vscode.postMessage({ command: "diffCurrentVsGitHead" }));
    document.getElementById("btnDiffTwo").addEventListener("click", () => vscode.postMessage({ command: "diffTwoSpecs" }));
    document.getElementById("btnRefresh").addEventListener("click", () => vscode.postMessage({ command: "refreshFeed" }));
    document.getElementById("btnAction").addEventListener("click", () => vscode.postMessage({ command: "openExternal", url: "https://github.com/marketbrief247-pixel/openapi-watch#github-action-ci" }));
    document.getElementById("btnPro").addEventListener("click", () => vscode.postMessage({ command: "openExternal", url: "${PRO_CHECKOUT_URL}" }));
    document.getElementById("btnPrivateOnboard").addEventListener("click", () => vscode.postMessage({ command: "openExternal", url: "${PRIVATE_ONBOARDING_MAILTO}" }));
    document.querySelectorAll(".open-ext").forEach((btn) => {
      btn.addEventListener("click", () => vscode.postMessage({ command: "openExternal", url: btn.dataset.url }));
    });
    const filterEl = document.getElementById("feedFilter");
    const breakingEl = document.getElementById("onlyBreaking");
    function applyFilters() {
      const q = filterEl.value.trim().toLowerCase();
      const onlyB = breakingEl.checked;
      document.querySelectorAll(".feed-row").forEach((row) => {
        const matchesQ = !q || (row.dataset.search || "").includes(q);
        const matchesB = !onlyB || row.dataset.breaking === "1";
        row.style.display = matchesQ && matchesB ? "" : "none";
      });
    }
    filterEl.addEventListener("input", applyFilters);
    breakingEl.addEventListener("change", applyFilters);
  </script>
</body>
</html>`;
}

module.exports = {
  PRO_CHECKOUT_URL,
  renderDashboardHtml
};

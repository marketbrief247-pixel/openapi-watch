import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { diffOpenApiSpecs } from "./diff.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);

function extractSpecMeta(rawText) {
  try {
    const parsed = JSON.parse(rawText);
    const specVersion = parsed?.info?.version ? String(parsed.info.version) : "unknown";
    let endpointCount = 0;
    const paths = parsed && typeof parsed.paths === "object" ? parsed.paths : {};
    for (const pathItem of Object.values(paths)) {
      if (!pathItem || typeof pathItem !== "object") continue;
      for (const method of Object.keys(pathItem)) {
        if (HTTP_METHODS.has(method.toLowerCase())) endpointCount += 1;
      }
    }
    return { specVersion, endpointCount, format: "json" };
  } catch {
    return { specVersion: "yaml-raw", endpointCount: null, format: "yaml" };
  }
}

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

/**
 * Poll configured targets politely using ETag / Last-Modified headers,
 * saving new snapshots and computing structural OpenAPI diffs.
 */
export async function pollTargets(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const targetsPath = options.targetsPath || path.join(rootDir, "config", "targets.json");
  const snapshotsDir = path.join(rootDir, "data", "snapshots");
  const diffsDir = path.join(rootDir, "data", "diffs");
  const statePath = path.join(rootDir, "data", "state.json");
  const fetchFn = options.fetchFn || globalThis.fetch;

  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.mkdirSync(diffsDir, { recursive: true });

  const config = readJsonSafe(targetsPath, { poll_policy: { timeout_ms: 20000 }, targets: [] });
  const state = readJsonSafe(statePath, { targets: {} });
  const timeoutMs = config.poll_policy?.timeout_ms || 20000;
  const nowIso = new Date().toISOString();
  const dateSlug = nowIso.slice(0, 10);
  const results = [];

  for (const target of config.targets) {
    const prevState = state.targets[target.id] || {};
    const headers = { "User-Agent": "OpenAPI-Watch/0.1 (+polite-daily-monitor)" };
    if (prevState.etag) headers["If-None-Match"] = prevState.etag;
    if (prevState.lastModified) headers["If-Modified-Since"] = prevState.lastModified;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetchFn(target.spec_url, { headers, signal: controller.signal });
      clearTimeout(timer);

      if (res.status === 304) {
        let extra = {};
        const latestSnapshotPath = path.join(snapshotsDir, `${target.id}.latest.txt`);
        if (prevState.endpointCount === undefined && fs.existsSync(latestSnapshotPath)) {
          extra = extractSpecMeta(fs.readFileSync(latestSnapshotPath, "utf8"));
        }
        state.targets[target.id] = { ...prevState, ...extra, lastCheckedAt: nowIso, lastStatus: 304 };
        results.push({ id: target.id, status: "unchanged_304" });
        continue;
      }

      if (!res.ok) {
        state.targets[target.id] = { ...prevState, lastCheckedAt: nowIso, lastStatus: res.status };
        results.push({ id: target.id, status: "http_error", httpStatus: res.status });
        continue;
      }

      const bodyText = await res.text();
      const contentHash = sha256(bodyText);
      const latestSnapshotPath = path.join(snapshotsDir, `${target.id}.latest.txt`);
      const prevBody = fs.existsSync(latestSnapshotPath) ? fs.readFileSync(latestSnapshotPath, "utf8") : null;

      if (prevState.sha256 === contentHash && prevBody !== null) {
        const extra = prevState.endpointCount === undefined ? extractSpecMeta(bodyText) : {};
        state.targets[target.id] = {
          ...prevState,
          ...extra,
          lastCheckedAt: nowIso,
          lastStatus: res.status,
          etag: res.headers.get("etag") || prevState.etag || null,
          lastModified: res.headers.get("last-modified") || prevState.lastModified || null
        };
        results.push({ id: target.id, status: "unchanged_hash" });
        continue;
      }

      let diffReport = null;
      if (prevBody !== null) {
        try {
          const prevJson = JSON.parse(prevBody);
          const nextJson = JSON.parse(bodyText);
          diffReport = diffOpenApiSpecs(prevJson, nextJson);
        } catch {
          diffReport = {
            prevVersion: "raw",
            nextVersion: "raw",
            breakingCount: 0,
            nonBreakingCount: 0,
            breaking: [],
            nonBreaking: [],
            changes: [{ severity: "INFO", kind: "RAW_CONTENT_CHANGED", location: target.spec_url, detail: "Non-JSON spec content hash changed." }]
          };
        }
      }

      fs.writeFileSync(latestSnapshotPath, bodyText, "utf8");

      if (diffReport && (diffReport.breakingCount > 0 || diffReport.nonBreakingCount > 0 || diffReport.changes.length > 0)) {
        const diffRecord = {
          targetId: target.id,
          targetName: target.name,
          category: target.category,
          docsUrl: target.docs_url,
          detectedAt: nowIso,
          ...diffReport
        };
        const diffFile = path.join(diffsDir, `${dateSlug}_${target.id}_${contentHash.slice(0, 8)}.json`);
        fs.writeFileSync(diffFile, JSON.stringify(diffRecord, null, 2) + "\n", "utf8");
      }

      const meta = extractSpecMeta(bodyText);
      state.targets[target.id] = {
        lastCheckedAt: nowIso,
        lastStatus: res.status,
        sha256: contentHash,
        etag: res.headers.get("etag") || null,
        lastModified: res.headers.get("last-modified") || null,
        ...meta
      };

      results.push({
        id: target.id,
        status: prevBody === null ? "baseline_saved" : "updated",
        breakingCount: diffReport ? diffReport.breakingCount : 0,
        nonBreakingCount: diffReport ? diffReport.nonBreakingCount : 0
      });
    } catch (err) {
      state.targets[target.id] = { ...prevState, lastCheckedAt: nowIso, lastError: err.message };
      results.push({ id: target.id, status: "error", error: err.message });
    }
  }

  state.lastRunAt = nowIso;
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  return { ranAt: nowIso, results };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  pollTargets().then((summary) => {
    console.log(JSON.stringify(summary, null, 2));
  });
}

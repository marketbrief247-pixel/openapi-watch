import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { diffOpenApiSpecs } from "./diff.mjs";

const PRO_CHECKOUT_URL = "https://buy.polar.sh/polar_cl_EFBV7sfR2NgpfTnptbOss4zg38AHsuC1gslO01A4GO8?utm_source=github-action&utm_medium=ci-summary&utm_campaign=openapi-watch";

function parseBool(value, defaultValue) {
  if (value === undefined || value === null || value === "") return defaultValue;
  return String(value).trim().toLowerCase() !== "false";
}

function getInput(env, kebabName, defaultValue) {
  const snake = kebabName.toUpperCase().replace(/-/g, "_");
  const hyphen = kebabName.toUpperCase();
  const raw = env[`INPUT_${hyphen}`] ?? env[`INPUT_${snake}`];
  return raw !== undefined && raw !== "" ? raw : defaultValue;
}

function appendOutput(outputPath, key, value) {
  if (!outputPath) return;
  const text = String(value);
  if (text.includes("\n")) {
    const delimiter = `EOF_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    fs.appendFileSync(outputPath, `${key}<<${delimiter}\n${text}\n${delimiter}\n`, "utf8");
  } else {
    fs.appendFileSync(outputPath, `${key}=${text}\n`, "utf8");
  }
}

function parseOpenApiJson(rawText, label) {
  try {
    return JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Failed to parse JSON OpenAPI/Swagger spec from ${label} (JSON OpenAPI 3.x / Swagger 2.0 spec is required): ${err.message}`
    );
  }
}

/**
 * Load an OpenAPI/Swagger JSON spec from local file, http(s) URL, or git:<ref>:<path>.
 */
export async function loadSpec(specRef, cwd = process.cwd(), fetchImpl = fetch) {
  const refStr = String(specRef || "").trim();
  if (!refStr) {
    throw new Error("Spec reference cannot be empty.");
  }

  if (refStr.startsWith("http://") || refStr.startsWith("https://")) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetchImpl(refStr, {
        headers: { "User-Agent": "openapi-watch-action/1.0" },
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${refStr}`);
      }
      const raw = await res.text();
      return parseOpenApiJson(raw, refStr);
    } finally {
      clearTimeout(timer);
    }
  }

  if (refStr.startsWith("git:")) {
    const rest = refStr.slice(4);
    const sepIdx = rest.indexOf(":");
    if (sepIdx <= 0 || sepIdx === rest.length - 1) {
      throw new Error(`Invalid git spec reference '${refStr}'. Expected git:<ref>:<path>.`);
    }
    const gitRef = rest.slice(0, sepIdx);
    const relPath = rest.slice(sepIdx + 1);
    const raw = execFileSync("git", ["show", `${gitRef}:${relPath}`], {
      cwd,
      encoding: "utf8",
      maxBuffer: 25 * 1024 * 1024
    });
    return parseOpenApiJson(raw, refStr);
  }

  const absPath = path.resolve(cwd, refStr);
  const raw = fs.readFileSync(absPath, "utf8");
  return parseOpenApiJson(raw, absPath);
}

/**
 * Execute the OpenAPI Watch Breaking-Change Diff Guard GitHub Action.
 */
export async function runAction(options = {}) {
  const env = options.env || process.env;
  const cwd = options.cwd || process.cwd();
  const baseSpecRef = options.baseSpec ?? getInput(env, "base-spec", "");
  const headSpecRef = options.headSpec ?? getInput(env, "head-spec", "");
  const failOnBreaking =
    options.failOnBreaking !== undefined
      ? Boolean(options.failOnBreaking)
      : parseBool(getInput(env, "fail-on-breaking", "true"), true);
  const apiName = options.apiName ?? getInput(env, "api-name", "OpenAPI Spec");
  const log = options.log || console.log;

  if (!baseSpecRef || !headSpecRef) {
    throw new Error("Both 'base-spec' and 'head-spec' inputs are required.");
  }

  const [prevSpec, nextSpec] = await Promise.all([
    loadSpec(baseSpecRef, cwd, options.fetchImpl),
    loadSpec(headSpecRef, cwd, options.fetchImpl)
  ]);

  const diff = diffOpenApiSpecs(prevSpec, nextSpec);

  for (const c of diff.breaking) {
    log(`::error title=OpenAPI Breaking Change (${c.kind})::[${apiName}] ${c.location}: ${c.detail}`);
  }
  for (const c of diff.nonBreaking) {
    log(`::notice title=OpenAPI Non-Breaking (${c.kind})::[${apiName}] ${c.location}: ${c.detail}`);
  }

  const summaryPayload = {
    apiName,
    prevVersion: diff.prevVersion,
    nextVersion: diff.nextVersion,
    breakingCount: diff.breakingCount,
    nonBreakingCount: diff.nonBreakingCount,
    changes: diff.changes
  };

  const githubOutput = options.githubOutput ?? env.GITHUB_OUTPUT;
  appendOutput(githubOutput, "breaking_count", diff.breakingCount);
  appendOutput(githubOutput, "non_breaking_count", diff.nonBreakingCount);
  appendOutput(githubOutput, "summary_json", JSON.stringify(summaryPayload));

  const githubSummary = options.githubSummary ?? env.GITHUB_STEP_SUMMARY;
  if (githubSummary) {
    const rows = diff.changes.map(
      (c) => `| ${c.severity} | \`${c.kind}\` | \`${c.location}\` | ${c.detail} |`
    );
    const summaryMd = [
      `## OpenAPI Watch — ${apiName}`,
      `- **Version**: \`${diff.prevVersion}\` -> \`${diff.nextVersion}\``,
      `- **Breaking**: ${diff.breakingCount} · **Non-breaking**: ${diff.nonBreakingCount}`,
      "",
      diff.changes.length > 0
        ? [
            "| Severity | Kind | Location | Detail |",
            "|---|---|---|---|",
            ...rows
          ].join("\n")
        : "No structural changes detected between base and head specs.",
      "",
      "- **Live 22-API SaaS Digest**: https://marketbrief247-pixel.github.io/openapi-watch/",
      `- **OpenAPI Watch Pro ($19/mo or $99/yr — Custom Specs & Slack/Discord Webhooks)**: ${PRO_CHECKOUT_URL}`,
      ""
    ].join("\n");
    fs.appendFileSync(githubSummary, summaryMd, "utf8");
  }

  const exitCode = failOnBreaking && diff.breakingCount > 0 ? 1 : 0;
  return { exitCode, diff, summary: summaryPayload };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAction()
    .then((res) => {
      process.exitCode = res.exitCode;
    })
    .catch((err) => {
      console.error(`::error::OpenAPI Watch failed: ${err.message}`);
      process.exitCode = 1;
    });
}
